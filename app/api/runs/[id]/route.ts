import { NextRequest, NextResponse } from 'next/server';
import { desc, eq } from 'drizzle-orm';
import { db } from '../../../../src/db/index.ts';
import {
  errorOccurrences,
  rateLimitEvents,
  runSources,
  searchRuns,
  sources,
} from '../../../../src/db/schema.ts';
import { requireAuthenticatedUser } from '../../../../src/lib/auth-server.ts';
import { errorResponse, handleRouteError } from '../../../../src/lib/api-helpers.ts';
import { getDbNowUtc } from '../../../../src/modules/scheduler/engine.ts';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await requireAuthenticatedUser(req);
    const { id } = await context.params;

    const runRows = await db.select().from(searchRuns).where(eq(searchRuns.id, id)).limit(1);
    const run = runRows[0];
    if (!run) {
      return errorResponse(404, 'RUN_NOT_FOUND', `Run ${id} was not found.`);
    }

    const [sourceRows, rateLimits, errors] = await Promise.all([
      db
        .select({
          runSource: runSources,
          sourceCode: sources.code,
          companyName: sources.companyName,
          host: sources.host,
          atsFamily: sources.atsFamily,
        })
        .from(runSources)
        .innerJoin(sources, eq(sources.id, runSources.sourceId))
        .where(eq(runSources.runId, id)),
      db
        .select()
        .from(rateLimitEvents)
        .where(eq(rateLimitEvents.runId, id))
        .orderBy(desc(rateLimitEvents.createdAt))
        .limit(50),
      db
        .select()
        .from(errorOccurrences)
        .where(eq(errorOccurrences.runId, id))
        .orderBy(desc(errorOccurrences.createdAt))
        .limit(50),
    ]);

    return NextResponse.json({
      run,
      sources: sourceRows.map((r) => ({
        ...r.runSource,
        sourceCode: r.sourceCode,
        companyName: r.companyName,
        host: r.host,
        atsFamily: r.atsFamily,
      })),
      rateLimits,
      errors,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await requireAuthenticatedUser(req);
    const { id } = await context.params;
    const body = (await req.json().catch(() => ({}))) as { action?: string };

    if (body.action !== 'cancel') {
      return errorResponse(400, 'UNSUPPORTED_ACTION', 'Only action="cancel" is supported on /api/runs/[id].');
    }

    const dbNow = await getDbNowUtc();
    const updated = await db
      .update(searchRuns)
      .set({ cancelRequestedAt: dbNow })
      .where(eq(searchRuns.id, id))
      .returning();

    if (!updated[0]) {
      return errorResponse(404, 'RUN_NOT_FOUND', `Run ${id} was not found.`);
    }

    return NextResponse.json({ cancelledRequested: true, run: updated[0] });
  } catch (err) {
    return handleRouteError(err);
  }
}
