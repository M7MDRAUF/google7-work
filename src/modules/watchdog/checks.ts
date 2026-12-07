import { and, desc, eq } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  notificationOutbox,
  schedulerLeases,
  schedulerState,
  searchRuns,
  watchdogIncidents,
} from '../../db/schema.ts';
import { sha256Text } from '../sources/normalize.ts';
import { getDbNowUtc } from '../scheduler/engine.ts';

/**
 * Independent Watchdog health evaluator (P18-T05 / DEC-DISK-01: no disk-size trigger).
 * Evaluates 4 operational triggers + W-07 zero-new recall anomaly; alerts once per incident.
 */
export async function runWatchdogChecks(): Promise<{
  checkedAt: string;
  openIncidents: number;
}> {
  const dbNow = await getDbNowUtc();
  const schedRows = await db.select().from(schedulerState).limit(1);
  const sched = schedRows[0];
  const leaseRows = await db
    .select()
    .from(schedulerLeases)
    .where(eq(schedulerLeases.leaseName, 'zadloop_scheduler'))
    .limit(1);
  const lease = leaseRows[0];

  const recentRuns = await db
    .select()
    .from(searchRuns)
    .orderBy(desc(searchRuns.startedAt))
    .limit(5);

  const triggers: Array<{ kind: string; triggered: boolean; details: Record<string, unknown> }> = [];

  // 1. No successful run for 6 hours (when not paused & initialized)
  const sixHoursMs = 6 * 3600_000;
  const noSuccess6h =
    Boolean(sched && !sched.paused && sched.lastSuccessStartedAt) &&
    dbNow.getTime() - (sched!.lastSuccessStartedAt?.getTime() ?? dbNow.getTime()) > sixHoursMs;
  triggers.push({
    kind: 'no_success_6h',
    triggered: noSuccess6h,
    details: {
      lastSuccessStartedAt: sched?.lastSuccessStartedAt?.toISOString() ?? null,
      thresholdHours: 6,
    },
  });

  // 2. Scheduler heartbeat older than 10 minutes
  const tenMinMs = 10 * 60_000;
  const heartbeatStale =
    Boolean(lease && !sched?.paused) &&
    dbNow.getTime() - lease!.heartbeatAt.getTime() > tenMinMs;
  triggers.push({
    kind: 'heartbeat_stale_10m',
    triggered: heartbeatStale,
    details: {
      lastHeartbeatAt: lease?.heartbeatAt?.toISOString() ?? null,
      ownerId: lease?.ownerId ?? null,
    },
  });

  // 3. Every source failed in 2 consecutive non-offline runs (DR-11 excludes failed_offline)
  const nonOffline = recentRuns.filter((r) => r.state !== 'failed_offline');
  const twoConsecutiveFailed =
    nonOffline.length >= 2 && nonOffline[0].state === 'failed' && nonOffline[1].state === 'failed';
  triggers.push({
    kind: 'all_sources_failed_2x',
    triggered: twoConsecutiveFailed,
    details: { recentRunIds: nonOffline.slice(0, 2).map((r) => r.id) },
  });

  // 4. W-07 System-wide zero-new recall anomaly (12+ consecutive scheduled runs = 24h+ zero new matches)
  const zeroRecallAnomaly = (sched?.consecutiveZeroNewRuns ?? 0) >= 12;
  triggers.push({
    kind: 'zero_new_recall_alert',
    triggered: zeroRecallAnomaly,
    details: { consecutiveZeroNewRuns: sched?.consecutiveZeroNewRuns ?? 0 },
  });

  for (const t of triggers) {
    const existing = await db
      .select()
      .from(watchdogIncidents)
      .where(and(eq(watchdogIncidents.kind, t.kind), eq(watchdogIncidents.status, 'open')))
      .limit(1);

    if (t.triggered) {
      if (existing[0]) {
        await db
          .update(watchdogIncidents)
          .set({ lastSeenAt: dbNow, detailsJson: t.details })
          .where(eq(watchdogIncidents.id, existing[0].id));
      } else {
        const inc = await db
          .insert(watchdogIncidents)
          .values({
            kind: t.kind,
            status: 'open',
            openedAt: dbNow,
            lastSeenAt: dbNow,
            detailsJson: t.details,
          })
          .returning();

        const key = sha256Text(`watchdog|${inc[0].id}`);
        const outbox = await db
          .insert(notificationOutbox)
          .values({
            incidentId: inc[0].id,
            channel: 'in_app',
            destinationRef: 'owner_inbox',
            idempotencyKey: key,
            state: 'delivered',
            payloadJson: {
              kind: 'watchdog_incident',
              title: `Watchdog Alert: ${t.kind}`,
              summary: `System health incident detected (${t.kind}). Review /health and RESUMPTION_RUNBOOK.md.`,
              items: [],
            },
          })
          .onConflictDoNothing()
          .returning();

        if (outbox[0]) {
          await db
            .update(watchdogIncidents)
            .set({ outboxId: outbox[0].id })
            .where(eq(watchdogIncidents.id, inc[0].id));
        }
      }
    } else if (existing[0]) {
      await db
        .update(watchdogIncidents)
        .set({ status: 'resolved', closedAt: dbNow, lastSeenAt: dbNow })
        .where(eq(watchdogIncidents.id, existing[0].id));
    }
  }

  const openRows = await db
    .select()
    .from(watchdogIncidents)
    .where(eq(watchdogIncidents.status, 'open'));

  return {
    checkedAt: dbNow.toISOString(),
    openIncidents: openRows.length,
  };
}
