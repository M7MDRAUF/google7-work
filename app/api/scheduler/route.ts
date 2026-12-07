import { NextRequest, NextResponse } from 'next/server';
import { desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../../src/db/index.ts';
import {
  retryQueue,
  schedulerLeases,
  schedulerState,
  settingsAudit,
  watchdogIncidents,
} from '../../../src/db/schema.ts';
import { ensureCorporaSeeded } from '../../../src/db/seed.ts';
import { requireAuthenticatedUser } from '../../../src/lib/auth-server.ts';
import { handleRouteError } from '../../../src/lib/api-helpers.ts';
import {
  getDbNowUtc,
  runDowntimeCatchUpDrill,
  runSchedulerTick,
} from '../../../src/modules/scheduler/engine.ts';
import { runWatchdogChecks } from '../../../src/modules/watchdog/checks.ts';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    await requireAuthenticatedUser(req);
    await ensureCorporaSeeded();
    const dbNow = await getDbNowUtc();

    const [schedRows, leaseRows, retries, incidents] = await Promise.all([
      db.select().from(schedulerState).limit(1),
      db.select().from(schedulerLeases).where(eq(schedulerLeases.leaseName, 'zadloop_scheduler')).limit(1),
      db.select().from(retryQueue).orderBy(desc(retryQueue.createdAt)).limit(50),
      db.select().from(watchdogIncidents).orderBy(desc(watchdogIncidents.openedAt)).limit(25),
    ]);

    return NextResponse.json({
      dbNowUtc: dbNow.toISOString(),
      scheduler: schedRows[0] ?? null,
      lease: leaseRows[0] ?? null,
      retryQueue: retries,
      incidents,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

const SchedulerActionSchema = z.object({
  action: z.enum(['tick', 'pause', 'resume', 'drill', 'watchdog']),
  reason: z.string().max(300).optional(),
  gapHours: z.number().int().min(3).max(72).optional(),
});

export async function POST(req: NextRequest) {
  try {
    const user = await requireAuthenticatedUser(req);
    await ensureCorporaSeeded();
    const body = SchedulerActionSchema.parse(await req.json());
    const dbNow = await getDbNowUtc();

    if (body.action === 'pause' || body.action === 'resume') {
      const paused = body.action === 'pause';
      const [updated] = await db
        .update(schedulerState)
        .set({
          paused,
          pauseReason: paused ? body.reason ?? 'Paused by owner from UI' : null,
          updatedAt: dbNow,
        })
        .where(eq(schedulerState.id, 1))
        .returning();

      await db.insert(settingsAudit).values({
        actor: user.email,
        settingKey: 'scheduler.paused',
        oldValue: { paused: !paused },
        newValue: { paused, reason: body.reason ?? null },
        reason: body.reason ?? `Scheduler ${body.action}`,
      });

      return NextResponse.json({ scheduler: updated });
    }

    if (body.action === 'drill') {
      const result = await runDowntimeCatchUpDrill(body.gapHours ?? 5);
      return NextResponse.json({ action: 'drill', ...result });
    }

    if (body.action === 'watchdog') {
      const result = await runWatchdogChecks();
      return NextResponse.json({ action: 'watchdog', ...result });
    }

    const result = await runSchedulerTick(`ui-tick-${user.uid.slice(0, 8)}`);
    return NextResponse.json({ action: 'tick', result });
  } catch (err) {
    return handleRouteError(err);
  }
}
