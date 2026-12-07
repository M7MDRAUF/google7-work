import { NextRequest, NextResponse } from 'next/server';
import { and, asc, desc, eq, gt, gte, ilike, inArray, isNotNull, lte, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../../src/db/index.ts';
import {
  applicationEvents,
  companyRules,
  jobs,
  newJobEvents,
  qualificationResults,
  userJobState,
} from '../../../src/db/schema.ts';
import { ensureCorporaSeeded } from '../../../src/db/seed.ts';
import { ApplicationStatusSchema, JobFilterStateSchema } from '../../../src/contracts/index.ts';
import { requireAuthenticatedUser } from '../../../src/lib/auth-server.ts';
import { handleRouteError } from '../../../src/lib/api-helpers.ts';
import { getDbNowUtc } from '../../../src/modules/scheduler/engine.ts';

export const dynamic = 'force-dynamic';

function parseArrayParam(sp: URLSearchParams, key: string): string[] | undefined {
  const raw = sp.getAll(key).flatMap((v) => v.split(',')).map((s) => s.trim()).filter(Boolean);
  return raw.length > 0 ? raw : undefined;
}

export async function GET(req: NextRequest) {
  try {
    const user = await requireAuthenticatedUser(req);
    await ensureCorporaSeeded();
    const dbNow = await getDbNowUtc();
    const sp = req.nextUrl.searchParams;

    const parsed = JobFilterStateSchema.parse({
      q: sp.get('q') || undefined,
      decision: parseArrayParam(sp, 'decision'),
      geoClass: parseArrayParam(sp, 'geoClass'),
      corridor: sp.get('corridor') || undefined,
      eligibilityTag: parseArrayParam(sp, 'eligibilityTag'),
      employmentType: parseArrayParam(sp, 'employmentType'),
      applicationStatus: parseArrayParam(sp, 'applicationStatus'),
      companyRule: sp.get('companyRule') || undefined,
      staffing: sp.get('staffing') || undefined,
      payPublished: sp.get('payPublished') || undefined,
      minAnnualPay: sp.get('minAnnualPay') || undefined,
      linkState: parseArrayParam(sp, 'linkState'),
      sourceHost: sp.get('sourceHost') || undefined,
      postedWithinHours: sp.get('postedWithinHours') || undefined,
      scope: sp.get('scope') || undefined,
      sortKey: sp.get('sortKey') || (sp.get('scope') === 'baseline' ? 'posted_at' : 'first_seen'),
      sortDir: sp.get('sortDir') || 'desc',
      limit: sp.get('limit') || 40,
    });

    const conditions = [];

    if (parsed.q) {
      const pattern = `%${parsed.q}%`;
      conditions.push(
        or(
          ilike(jobs.titleRaw, pattern),
          ilike(jobs.companyName, pattern),
          ilike(jobs.descriptionText, pattern),
          ilike(jobs.sourceHost, pattern)
        )
      );
    }

    if (parsed.scope === 'baseline') {
      conditions.push(eq(jobs.baseline, true));
    } else if (parsed.scope === 'new') {
      conditions.push(isNotNull(newJobEvents.id));
    } else if (parsed.scope === 'review') {
      conditions.push(eq(qualificationResults.eligibility, 'REVIEW'));
    } else if (parsed.scope === 'internships') {
      conditions.push(
        or(eq(qualificationResults.eligibility, 'INTERN'), eq(jobs.employmentType, 'internship'))
      );
    } else if (parsed.scope === 'closing_soon') {
      const sevenDays = new Date(dbNow.getTime() + 7 * 86_400_000);
      conditions.push(and(eq(jobs.state, 'open'), gt(jobs.closingAt, dbNow), lte(jobs.closingAt, sevenDays)));
    } else if (parsed.scope === 'missed') {
      conditions.push(eq(newJobEvents.kind, 'catch_up_new'));
    }

    if (parsed.decision && parsed.decision.length > 0) {
      conditions.push(inArray(qualificationResults.eligibility, parsed.decision));
    }
    if (parsed.geoClass && parsed.geoClass.length > 0) {
      conditions.push(inArray(qualificationResults.geographyClass, parsed.geoClass));
    }
    if (parsed.corridor) {
      conditions.push(sql`${qualificationResults.corridorTags}::text ILIKE ${`%${parsed.corridor}%`}`);
    }
    if (parsed.eligibilityTag && parsed.eligibilityTag.length > 0) {
      const tagChecks = parsed.eligibilityTag.map(
        (tag) => sql`${qualificationResults.eligibilityTags}::jsonb ? ${tag}`
      );
      conditions.push(or(...tagChecks));
    }
    if (parsed.employmentType && parsed.employmentType.length > 0) {
      conditions.push(inArray(jobs.employmentType, parsed.employmentType));
    }
    if (parsed.linkState && parsed.linkState.length > 0) {
      conditions.push(inArray(jobs.linkState, parsed.linkState));
    }
    if (parsed.sourceHost) {
      conditions.push(eq(jobs.sourceHost, parsed.sourceHost));
    }
    if (parsed.staffing === 'only') {
      conditions.push(eq(jobs.staffingFlag, true));
    } else if (parsed.staffing === 'exclude') {
      conditions.push(eq(jobs.staffingFlag, false));
    }
    if (parsed.payPublished === 'yes') {
      conditions.push(isNotNull(jobs.compensationMin));
    } else if (parsed.payPublished === 'no') {
      conditions.push(sql`${jobs.compensationMin} IS NULL`);
    }
    if (parsed.minAnnualPay !== undefined) {
      conditions.push(and(eq(jobs.compensationPeriod, 'year'), gte(jobs.compensationMin, parsed.minAnnualPay)));
    }
    if (parsed.postedWithinHours !== undefined) {
      const cutoff = new Date(dbNow.getTime() - parsed.postedWithinHours * 3600_000);
      conditions.push(gte(jobs.postedAt, cutoff));
    }
    if (parsed.companyRule && parsed.companyRule !== 'all') {
      const mapRule = { watched: 'watch', allowed: 'allow', blocked: 'block' } as const;
      conditions.push(eq(companyRules.ruleType, mapRule[parsed.companyRule]));
    }
    if (parsed.applicationStatus && parsed.applicationStatus.length > 0) {
      conditions.push(inArray(userJobState.applicationStatus, parsed.applicationStatus));
    }

    const dir = parsed.sortDir === 'asc' ? asc : desc;
    let orderExpr;
    switch (parsed.sortKey) {
      case 'relevance':
        orderExpr = [dir(jobs.relevanceScore), desc(jobs.firstSeenAt)];
        break;
      case 'posted_at':
        orderExpr = [sql`${jobs.postedAt} ${parsed.sortDir === 'asc' ? sql.raw('ASC NULLS LAST') : sql.raw('DESC NULLS LAST')}`, desc(jobs.firstSeenAt)];
        break;
      case 'title':
        orderExpr = [dir(jobs.titleNormalized), desc(jobs.firstSeenAt)];
        break;
      case 'company':
        orderExpr = [dir(jobs.companyName), desc(jobs.firstSeenAt)];
        break;
      default:
        orderExpr = [dir(jobs.firstSeenAt)];
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const rows = await db
      .select({
        job: jobs,
        qual: qualificationResults,
        newEvent: newJobEvents,
        userState: userJobState,
        companyRuleType: companyRules.ruleType,
      })
      .from(jobs)
      .leftJoin(qualificationResults, eq(qualificationResults.jobId, jobs.id))
      .leftJoin(newJobEvents, eq(newJobEvents.jobId, jobs.id))
      .leftJoin(
        userJobState,
        and(eq(userJobState.jobId, jobs.id), eq(userJobState.userUid, user.uid))
      )
      .leftJoin(companyRules, eq(companyRules.companyId, jobs.companyId))
      .where(whereClause)
      .orderBy(...orderExpr)
      .limit(parsed.limit);

    const items = rows.map((r) => ({
      ...r.job,
      qualification: r.qual ?? null,
      newEvent: r.newEvent ?? null,
      userState: r.userState ?? {
        applicationStatus: 'none',
        viewedAt: null,
        dismissedAt: null,
        savedAt: null,
        notes: null,
      },
      companyRuleType: r.companyRuleType ?? null,
    }));

    return NextResponse.json({
      items,
      totalReturned: items.length,
      appliedFilters: parsed,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

const PatchJobStateSchema = z.object({
  jobId: z.string().uuid(),
  applicationStatus: ApplicationStatusSchema.optional(),
  viewed: z.boolean().optional(),
  dismissed: z.boolean().optional(),
  saved: z.boolean().optional(),
  notes: z.string().max(4000).optional(),
});

export async function PATCH(req: NextRequest) {
  try {
    const user = await requireAuthenticatedUser(req);
    const body = PatchJobStateSchema.parse(await req.json());
    const dbNow = await getDbNowUtc();

    const existing = await db
      .select()
      .from(userJobState)
      .where(and(eq(userJobState.userUid, user.uid), eq(userJobState.jobId, body.jobId)))
      .limit(1);

    const prevStatus = existing[0]?.applicationStatus ?? 'none';
    const nextStatus =
      body.applicationStatus ??
      (body.saved === true && prevStatus === 'none'
        ? 'saved'
        : body.saved === false && prevStatus === 'saved'
          ? 'none'
          : prevStatus);

    const values = {
      userUid: user.uid,
      jobId: body.jobId,
      viewedAt: body.viewed ? dbNow : existing[0]?.viewedAt ?? null,
      dismissedAt:
        body.dismissed === true ? dbNow : body.dismissed === false ? null : existing[0]?.dismissedAt ?? null,
      savedAt:
        body.saved === true || nextStatus === 'saved'
          ? dbNow
          : body.saved === false
            ? null
            : existing[0]?.savedAt ?? null,
      applicationStatus: nextStatus,
      applicationStatusAt: nextStatus !== prevStatus ? dbNow : existing[0]?.applicationStatusAt ?? null,
      notes: body.notes !== undefined ? body.notes : existing[0]?.notes ?? null,
      updatedAt: dbNow,
    };

    const [savedRow] = await db
      .insert(userJobState)
      .values(values)
      .onConflictDoUpdate({
        target: [userJobState.userUid, userJobState.jobId],
        set: values,
      })
      .returning();

    if (nextStatus !== prevStatus) {
      await db.insert(applicationEvents).values({
        userUid: user.uid,
        jobId: body.jobId,
        fromStatus: prevStatus,
        toStatus: nextStatus,
        note: body.notes ?? null,
        at: dbNow,
      });
    }

    return NextResponse.json({ userState: savedRow });
  } catch (err) {
    return handleRouteError(err);
  }
}
