import { NextRequest, NextResponse } from 'next/server';
import { and, desc, eq, gt, inArray, isNull, lte, ne, sql } from 'drizzle-orm';
import { db } from '../../../src/db/index.ts';
import {
  activationState,
  downtimeWindows,
  errorOccurrences,
  jobs,
  newJobEvents,
  notificationOutbox,
  qualificationResults,
  rateLimitEvents,
  recallAudits,
  schedulerLeases,
  schedulerState,
  searchRuns,
  sources,
  userCursors,
  userJobState,
  watchdogIncidents,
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
    const dbNow = await getDbNowUtc();

    const sevenDaysAhead = new Date(dbNow.getTime() + 7 * 86_400_000);
    const twoHoursAgo = new Date(dbNow.getTime() - 2 * 3600_000);
    const oneDayAgo = new Date(dbNow.getTime() - 86_400_000);

    const [
      actRows,
      schedRows,
      leaseRows,
      cursorRows,
      activeRuns,
      recentRuns,
      recentDowntime,
      openIncidents,
      totalJobsRows,
      baselineCountRows,
      posted2hRows,
      reviewCountRows,
      internCountRows,
      closingSoonRows,
      trackerRows,
      sourceDispositions,
      rateLimit24hRows,
      errors24hRows,
      unreadNotifsRows,
      recallStatsRows,
    ] = await Promise.all([
      db.select().from(activationState).limit(1),
      db.select().from(schedulerState).limit(1),
      db.select().from(schedulerLeases).where(eq(schedulerLeases.leaseName, 'zadloop_scheduler')).limit(1),
      db.select().from(userCursors).where(eq(userCursors.userUid, user.uid)).limit(1),
      db.select().from(searchRuns).where(inArray(searchRuns.state, ['queued', 'running'])).limit(1),
      db.select().from(searchRuns).orderBy(desc(searchRuns.startedAt)).limit(6),
      db.select().from(downtimeWindows).orderBy(desc(downtimeWindows.createdAt)).limit(3),
      db.select().from(watchdogIncidents).where(eq(watchdogIncidents.status, 'open')),
      db.select({ cnt: sql<number>`count(*)::int` }).from(jobs),
      db.select({ cnt: sql<number>`count(*)::int` }).from(jobs).where(eq(jobs.baseline, true)),
      db
        .select({ cnt: sql<number>`count(*)::int` })
        .from(jobs)
        .where(and(eq(jobs.state, 'open'), gt(jobs.postedAt, twoHoursAgo))),
      db
        .select({ cnt: sql<number>`count(*)::int` })
        .from(qualificationResults)
        .where(eq(qualificationResults.eligibility, 'REVIEW')),
      db
        .select({ cnt: sql<number>`count(*)::int` })
        .from(qualificationResults)
        .where(eq(qualificationResults.eligibility, 'INTERN')),
      db
        .select({ cnt: sql<number>`count(*)::int` })
        .from(jobs)
        .where(and(eq(jobs.state, 'open'), gt(jobs.closingAt, dbNow), lte(jobs.closingAt, sevenDaysAhead))),
      db
        .select({
          status: userJobState.applicationStatus,
          count: sql<number>`count(*)::int`,
        })
        .from(userJobState)
        .where(and(eq(userJobState.userUid, user.uid), ne(userJobState.applicationStatus, 'none')))
        .groupBy(userJobState.applicationStatus),
      db
        .select({
          disposition: sources.disposition,
          count: sql<number>`count(*)::int`,
        })
        .from(sources)
        .groupBy(sources.disposition),
      db
        .select({ cnt: sql<number>`count(*)::int` })
        .from(rateLimitEvents)
        .where(gt(rateLimitEvents.createdAt, oneDayAgo)),
      db
        .select({ cnt: sql<number>`count(*)::int` })
        .from(errorOccurrences)
        .where(gt(errorOccurrences.createdAt, oneDayAgo)),
      db
        .select({ cnt: sql<number>`count(*)::int` })
        .from(notificationOutbox)
        .where(isNull(notificationOutbox.readAt)),
      db
        .select({
          alreadyFound: recallAudits.alreadyFoundBySystem,
          count: sql<number>`count(*)::int`,
        })
        .from(recallAudits)
        .groupBy(recallAudits.alreadyFoundBySystem),
    ]);

    const lastAckId = cursorRows[0]?.lastAcknowledgedEventId ?? 0;
    const unseenNewRows = await db
      .select({ cnt: sql<number>`count(*)::int` })
      .from(newJobEvents)
      .where(gt(newJobEvents.id, lastAckId));

    const sched = schedRows[0] ?? null;
    const lease = leaseRows[0] ?? null;
    const cadenceSec = sched?.cadenceSeconds ?? 7200;
    const lastSuccessAgeSec = sched?.lastSuccessStartedAt
      ? Math.max(0, Math.floor((dbNow.getTime() - sched.lastSuccessStartedAt.getTime()) / 1000))
      : null;
    const staleScheduler =
      Boolean(sched && !sched.paused && lastSuccessAgeSec !== null) &&
      lastSuccessAgeSec! > cadenceSec + 600;

    return NextResponse.json({
      user,
      dbNowUtc: dbNow.toISOString(),
      activation: actRows[0] ?? null,
      scheduler: sched,
      lease: lease ?? null,
      staleScheduler,
      activeRun: activeRuns[0] ?? null,
      recentRuns,
      recentDowntime,
      openIncidents,
      counts: {
        totalJobs: totalJobsRows[0]?.cnt ?? 0,
        unseenNew: unseenNewRows[0]?.cnt ?? 0,
        baselineNotNotified: baselineCountRows[0]?.cnt ?? 0,
        postedWithin2h: posted2hRows[0]?.cnt ?? 0,
        reviewQueue: reviewCountRows[0]?.cnt ?? 0,
        internships: internCountRows[0]?.cnt ?? 0,
        closingSoon7d: closingSoonRows[0]?.cnt ?? 0,
        rateLimit429s24h: rateLimit24hRows[0]?.cnt ?? 0,
        errors24h: errors24hRows[0]?.cnt ?? 0,
        unreadNotifications: unreadNotifsRows[0]?.cnt ?? 0,
      },
      trackerBreakdown: trackerRows,
      sourceDispositions,
      recallSummary: {
        caught: recallStatsRows.find((r) => r.alreadyFound)?.count ?? 0,
        missed: recallStatsRows.find((r) => !r.alreadyFound)?.count ?? 0,
      },
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
