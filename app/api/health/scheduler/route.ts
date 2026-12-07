import { NextResponse } from 'next/server';
import { desc, eq, sql } from 'drizzle-orm';
import { db } from '../../../../src/db/index.ts';
import {
  activationState,
  schedulerLeases,
  schedulerState,
  searchRuns,
  sources,
  watchdogIncidents,
} from '../../../../src/db/schema.ts';
import { ensureCorporaSeeded } from '../../../../src/db/seed.ts';
import { getDbNowUtc } from '../../../../src/modules/scheduler/engine.ts';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    await ensureCorporaSeeded();
    const dbNow = await getDbNowUtc();
    const [schedRows, leaseRows, actRows, openIncidents, latestRuns, srcHealth] = await Promise.all([
      db.select().from(schedulerState).limit(1),
      db.select().from(schedulerLeases).where(eq(schedulerLeases.leaseName, 'zadloop_scheduler')).limit(1),
      db.select().from(activationState).limit(1),
      db.select().from(watchdogIncidents).where(eq(watchdogIncidents.status, 'open')),
      db.select().from(searchRuns).orderBy(desc(searchRuns.startedAt)).limit(5),
      db
        .select({
          disposition: sources.disposition,
          health: sources.health,
          count: sql<number>`count(*)::int`,
        })
        .from(sources)
        .groupBy(sources.disposition, sources.health),
    ]);

    const sched = schedRows[0] ?? null;
    const lease = leaseRows[0] ?? null;
    const cadenceSec = sched?.cadenceSeconds ?? 7200;
    const graceSec = 600;

    const leaseAgeSec = lease
      ? Math.max(0, Math.floor((dbNow.getTime() - lease.heartbeatAt.getTime()) / 1000))
      : null;
    const leaseFresh = leaseAgeSec !== null && leaseAgeSec <= 180;

    const lastSuccessAgeSec = sched?.lastSuccessStartedAt
      ? Math.max(0, Math.floor((dbNow.getTime() - sched.lastSuccessStartedAt.getTime()) / 1000))
      : null;
    const staleScheduler =
      Boolean(sched && !sched.paused && lastSuccessAgeSec !== null) &&
      lastSuccessAgeSec! > cadenceSec + graceSec;

    return NextResponse.json({
      dbNowUtc: dbNow.toISOString(),
      activation: actRows[0] ?? null,
      scheduler: sched,
      lease: lease
        ? {
            ownerId: lease.ownerId,
            fencingToken: lease.fencingToken,
            heartbeatAt: lease.heartbeatAt,
            expiresAt: lease.expiresAt,
            ageSeconds: leaseAgeSec,
            fresh: leaseFresh,
          }
        : null,
      staleScheduler,
      lastSuccessAgeSeconds: lastSuccessAgeSec,
      openIncidents,
      latestRuns,
      sourceHealthBreakdown: srcHealth,
    });
  } catch (error) {
    console.error('Scheduler health check failed:', error);
    return NextResponse.json({ error: 'Failed to inspect scheduler health.' }, { status: 500 });
  }
}
