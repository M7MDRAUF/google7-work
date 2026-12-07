import { NextRequest, NextResponse } from 'next/server';
import { desc } from 'drizzle-orm';
import { db } from '../../../src/db/index.ts';
import { evidenceItems, schedulerState } from '../../../src/db/schema.ts';
import { ensureCorporaSeeded } from '../../../src/db/seed.ts';
import { requireAuthenticatedUser } from '../../../src/lib/auth-server.ts';
import { handleRouteError } from '../../../src/lib/api-helpers.ts';
import { runDeterministicPreflight } from '../../../src/modules/scheduler/preflight.ts';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    await requireAuthenticatedUser(req);
    await ensureCorporaSeeded();

    const [items, schedRows] = await Promise.all([
      db.select().from(evidenceItems).orderBy(desc(evidenceItems.recordedAt)).limit(100),
      db.select().from(schedulerState).limit(1),
    ]);

    const livePreflight = runDeterministicPreflight(schedRows[0]?.corpusSha256);

    return NextResponse.json({
      evidenceItems: items,
      livePreflight,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
