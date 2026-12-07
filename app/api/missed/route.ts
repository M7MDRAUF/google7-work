import { NextRequest, NextResponse } from 'next/server';
import { desc, eq, gt, isNotNull, sql } from 'drizzle-orm';
import { db } from '../../../src/db/index.ts';
import {
  downtimeWindows,
  jobs,
  newJobEvents,
  qualificationResults,
  sources,
  userCursors,
} from '../../../src/db/schema.ts';
import { ensureCorporaSeeded } from '../../../src/db/seed.ts';
import { requireAuthenticatedUser } from '../../../src/lib/auth-server.ts';
import { handleRouteError } from '../../../src/lib/api-helpers.ts';
import { getDbNowUtc } from '../../../src/modules/scheduler/engine.ts';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const user = await requireAuthenticatedUser(req);
    await ensureCorporaSeeded();

    // INV-07: GET NEVER advances user_cursors.lastAcknowledgedEventId!
    const [windows, cursorRows, closedOfflineJobs, sourceCapabilities] = await Promise.all([
      db.select().from(downtimeWindows).orderBy(desc(downtimeWindows.createdAt)).limit(25),
      db.select().from(userCursors).where(eq(userCursors.userUid, user.uid)).limit(1),
      db
        .select({
          job: jobs,
          qual: qualificationResults,
        })
        .from(jobs)
        .leftJoin(qualificationResults, eq(qualificationResults.jobId, jobs.id))
        .where(isNotNull(jobs.closedWhileOfflineWindowId))
        .orderBy(desc(jobs.closedAt))
        .limit(50),
      db
        .select({
          code: sources.code,
          companyName: sources.companyName,
          atsFamily: sources.atsFamily,
          disposition: sources.disposition,
          supportsClosedOfflineHistory: sources.supportsClosedOfflineHistory,
        })
        .from(sources)
        .where(eq(sources.disposition, 'enabled'))
        .orderBy(sources.companyName),
    ]);

    const lastAckId = cursorRows[0]?.lastAcknowledgedEventId ?? 0;

    const sinceLastVisit = await db
      .select({
        event: newJobEvents,
        job: jobs,
        qual: qualificationResults,
      })
      .from(newJobEvents)
      .innerJoin(jobs, eq(jobs.id, newJobEvents.jobId))
      .leftJoin(qualificationResults, eq(qualificationResults.jobId, jobs.id))
      .where(gt(newJobEvents.id, lastAckId))
      .orderBy(desc(newJobEvents.id))
      .limit(100);

    const catchUpJobs = await db
      .select({
        event: newJobEvents,
        job: jobs,
        qual: qualificationResults,
      })
      .from(newJobEvents)
      .innerJoin(jobs, eq(jobs.id, newJobEvents.jobId))
      .leftJoin(qualificationResults, eq(qualificationResults.jobId, jobs.id))
      .where(eq(newJobEvents.kind, 'catch_up_new'))
      .orderBy(desc(newJobEvents.createdAt))
      .limit(100);

    const maxEventRow = await db
      .select({ maxId: sql<number>`COALESCE(MAX(${newJobEvents.id}), 0)::int` })
      .from(newJobEvents);

    return NextResponse.json({
      downtimeWindows: windows,
      catchUpJobs,
      closedWhileOffline: {
        items: closedOfflineJobs,
        // W-18 honest capability breakdown: explicitly separates sources that publish historical active=false rows from live-only boards
        detectableSources: sourceCapabilities.filter((s) => s.supportsClosedOfflineHistory),
        notDetectableSourcesCount: sourceCapabilities.filter((s) => !s.supportsClosedOfflineHistory).length,
        disclaimer:
          'Only sources with supports_closed_offline_history=true (e.g., SimplifyJobs archive) can report jobs that opened and closed while offline. For live-only ATS boards, offline open+close is marked "Not detectable for this source".',
      },
      sinceLastVisit: {
        lastAcknowledgedEventId: lastAckId,
        latestEventId: maxEventRow[0]?.maxId ?? 0,
        items: sinceLastVisit,
      },
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await requireAuthenticatedUser(req);
    const dbNow = await getDbNowUtc();

    const maxRow = await db
      .select({ maxId: sql<number>`COALESCE(MAX(${newJobEvents.id}), 0)::int` })
      .from(newJobEvents);
    const latestId = maxRow[0]?.maxId ?? 0;

    const [updated] = await db
      .insert(userCursors)
      .values({
        userUid: user.uid,
        lastAcknowledgedEventId: latestId,
        updatedAt: dbNow,
      })
      .onConflictDoUpdate({
        target: userCursors.userUid,
        set: {
          lastAcknowledgedEventId: latestId,
          updatedAt: dbNow,
        },
      })
      .returning();

    return NextResponse.json({
      acknowledged: true,
      cursor: updated,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
