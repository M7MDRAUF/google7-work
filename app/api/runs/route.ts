import { after, NextRequest, NextResponse } from 'next/server';
import { desc } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../../src/db/index.ts';
import { searchRuns } from '../../../src/db/schema.ts';
import { ensureCorporaSeeded } from '../../../src/db/seed.ts';
import { requireAuthenticatedUser } from '../../../src/lib/auth-server.ts';
import { handleRouteError } from '../../../src/lib/api-helpers.ts';
import {
  prepareDiscoveryRun,
  prepareDowntimeCatchUpDrill,
  reevaluateAllJobs,
  runPreparedDiscovery,
} from '../../../src/modules/scheduler/engine.ts';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    await requireAuthenticatedUser(req);
    await ensureCorporaSeeded();
    const limit = Math.min(100, Math.max(1, Number(req.nextUrl.searchParams.get('limit') || 30)));
    const runs = await db.select().from(searchRuns).orderBy(desc(searchRuns.startedAt)).limit(limit);
    return NextResponse.json({ runs });
  } catch (err) {
    return handleRouteError(err);
  }
}

const TriggerRunSchema = z.object({
  action: z.enum(['manual', 'baseline', 'drill', 'reevaluate']).default('manual'),
  maxSources: z.number().int().min(1).max(60).optional(),
  gapHours: z.number().int().min(3).max(72).optional(),
});

export async function POST(req: NextRequest) {
  try {
    await requireAuthenticatedUser(req);
    await ensureCorporaSeeded();
    const body = TriggerRunSchema.parse(await req.json().catch(() => ({})));

    if (body.action === 'reevaluate') {
      const result = await reevaluateAllJobs();
      return NextResponse.json({ action: 'reevaluate', ...result });
    }

    if (body.action === 'drill') {
      const prepared = await prepareDowntimeCatchUpDrill(body.gapHours ?? 5);
      if (prepared.context) {
        const ctx = prepared.context;
        after(async () => {
          await runPreparedDiscovery(ctx);
        });
      }
      return NextResponse.json(
        {
          action: 'drill',
          downtimeWindowId: prepared.downtimeWindowId,
          runId: prepared.runId,
          missedSlots: prepared.missedSlots,
          reusedActiveRun: prepared.reusedActiveRun,
          state: prepared.state,
        },
        { status: 201 }
      );
    }

    const prepared = await prepareDiscoveryRun({
      kind: body.action === 'baseline' ? 'baseline' : 'manual',
      trigger: 'user_manual',
      maxSources: body.maxSources,
    });

    if (prepared.context) {
      const ctx = prepared.context;
      after(async () => {
        await runPreparedDiscovery(ctx);
      });
    }

    return NextResponse.json(
      {
        runId: prepared.runId,
        reusedActiveRun: prepared.reusedActiveRun,
        state: prepared.state,
      },
      { status: 201 }
    );
  } catch (err) {
    return handleRouteError(err);
  }
}
