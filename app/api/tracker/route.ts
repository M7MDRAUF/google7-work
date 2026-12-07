import { NextRequest, NextResponse } from 'next/server';
import { and, desc, eq, ne } from 'drizzle-orm';
import { db } from '../../../src/db/index.ts';
import {
  applicationEvents,
  jobs,
  qualificationResults,
  userJobState,
} from '../../../src/db/schema.ts';
import { ensureCorporaSeeded } from '../../../src/db/seed.ts';
import { requireAuthenticatedUser } from '../../../src/lib/auth-server.ts';
import { handleRouteError } from '../../../src/lib/api-helpers.ts';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const user = await requireAuthenticatedUser(req);
    await ensureCorporaSeeded();

    const [trackedRows, events] = await Promise.all([
      db
        .select({
          state: userJobState,
          job: jobs,
          qual: qualificationResults,
        })
        .from(userJobState)
        .innerJoin(jobs, eq(jobs.id, userJobState.jobId))
        .leftJoin(qualificationResults, eq(qualificationResults.jobId, jobs.id))
        .where(and(eq(userJobState.userUid, user.uid), ne(userJobState.applicationStatus, 'none')))
        .orderBy(desc(userJobState.updatedAt))
        .limit(200),
      db
        .select()
        .from(applicationEvents)
        .where(eq(applicationEvents.userUid, user.uid))
        .orderBy(desc(applicationEvents.at))
        .limit(100),
    ]);

    return NextResponse.json({
      items: trackedRows.map((r) => ({
        ...r.job,
        userState: r.state,
        qualification: r.qual ?? null,
      })),
      events,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
