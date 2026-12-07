import { NextRequest, NextResponse } from 'next/server';
import { desc, eq } from 'drizzle-orm';
import { db } from '../../../src/db/index.ts';
import {
  errorOccurrences,
  jobs,
  qualificationResults,
  rateLimitEvents,
  searchRuns,
  sources,
} from '../../../src/db/schema.ts';
import { ensureCorporaSeeded } from '../../../src/db/seed.ts';
import { requireAuthenticatedUser } from '../../../src/lib/auth-server.ts';
import { csvEscape, errorResponse, handleRouteError } from '../../../src/lib/api-helpers.ts';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    await requireAuthenticatedUser(req);
    await ensureCorporaSeeded();

    const entity = req.nextUrl.searchParams.get('entity') || 'jobs';
    const format = req.nextUrl.searchParams.get('format') || 'csv';

    let rows: Record<string, unknown>[] = [];
    let columns: string[] = [];

    if (entity === 'jobs') {
      const data = await db
        .select({
          job: jobs,
          qual: qualificationResults,
        })
        .from(jobs)
        .leftJoin(qualificationResults, eq(qualificationResults.jobId, jobs.id))
        .orderBy(desc(jobs.firstSeenAt))
        .limit(1000);
      columns = [
        'id',
        'companyName',
        'titleRaw',
        'eligibility',
        'geographyClass',
        'locationsRaw',
        'workplaceType',
        'employmentType',
        'postedAt',
        'firstSeenAt',
        'compensationRaw',
        'payRangeMissing',
        'eligibilityTags',
        'linkState',
        'canonicalUrl',
        'baseline',
        'relevanceScore',
      ];
      rows = data.map((d) => ({
        id: d.job.id,
        companyName: d.job.companyName,
        titleRaw: d.job.titleRaw,
        eligibility: d.qual?.eligibility ?? 'UNKNOWN',
        geographyClass: d.qual?.geographyClass ?? 'UNKNOWN',
        locationsRaw: d.job.locationsRaw.join('; '),
        workplaceType: d.job.workplaceType,
        employmentType: d.job.employmentType,
        postedAt: d.job.postedAt ? d.job.postedAt.toISOString() : '',
        firstSeenAt: d.job.firstSeenAt.toISOString(),
        compensationRaw: d.job.compensationRaw ?? '',
        payRangeMissing: d.job.payRangeMissing,
        eligibilityTags: (d.qual?.eligibilityTags ?? []).join('; '),
        linkState: d.job.linkState,
        canonicalUrl: d.job.canonicalUrl,
        baseline: d.job.baseline,
        relevanceScore: d.job.relevanceScore,
      }));
    } else if (entity === 'runs') {
      const data = await db.select().from(searchRuns).orderBy(desc(searchRuns.startedAt)).limit(200);
      columns = ['id', 'kind', 'trigger', 'state', 'preflightStatus', 'startedAt', 'completedAt', 'summaryJson'];
      rows = data.map((r) => ({
        id: r.id,
        kind: r.kind,
        trigger: r.trigger,
        state: r.state,
        preflightStatus: r.preflightStatus,
        startedAt: r.startedAt?.toISOString() ?? '',
        completedAt: r.completedAt?.toISOString() ?? '',
        summaryJson: JSON.stringify(r.summaryJson ?? {}),
      }));
    } else if (entity === 'sources') {
      const data = await db.select().from(sources).orderBy(sources.companyName);
      columns = [
        'code',
        'companyName',
        'host',
        'atsFamily',
        'disposition',
        'dispositionReason',
        'robotsState',
        'tosState',
        'supportsClosedOfflineHistory',
        'health',
      ];
      rows = data.map((s) => ({
        code: s.code,
        companyName: s.companyName,
        host: s.host,
        atsFamily: s.atsFamily,
        disposition: s.disposition,
        dispositionReason: s.dispositionReason,
        robotsState: s.robotsState,
        tosState: s.tosState,
        supportsClosedOfflineHistory: s.supportsClosedOfflineHistory,
        health: s.health,
      }));
    } else if (entity === 'rate-limits') {
      const data = await db
        .select()
        .from(rateLimitEvents)
        .orderBy(desc(rateLimitEvents.createdAt))
        .limit(500);
      columns = [
        'id',
        'host',
        'httpStatus',
        'retryAfterRaw',
        'retryAfterKind',
        'computedDelayMs',
        'scheduledRetryAt',
        'terminalDisposition',
        'createdAt',
      ];
      rows = data.map((r) => ({
        id: r.id,
        host: r.host,
        httpStatus: r.httpStatus,
        retryAfterRaw: r.retryAfterRaw ?? '',
        retryAfterKind: r.retryAfterKind,
        computedDelayMs: r.computedDelayMs,
        scheduledRetryAt: r.scheduledRetryAt?.toISOString() ?? '',
        terminalDisposition: r.terminalDisposition,
        createdAt: r.createdAt.toISOString(),
      }));
    } else if (entity === 'errors') {
      const data = await db
        .select()
        .from(errorOccurrences)
        .orderBy(desc(errorOccurrences.createdAt))
        .limit(500);
      columns = ['id', 'publicCode', 'safeMessage', 'retryable', 'traceId', 'remediation', 'createdAt'];
      rows = data.map((e) => ({
        id: e.id,
        publicCode: e.publicCode,
        safeMessage: e.safeMessage,
        retryable: e.retryable,
        traceId: e.traceId,
        remediation: e.remediation ?? '',
        createdAt: e.createdAt.toISOString(),
      }));
    } else {
      return errorResponse(400, 'INVALID_ENTITY', 'Supported entities: jobs, runs, sources, rate-limits, errors.');
    }

    if (format === 'json') {
      return new NextResponse(JSON.stringify({ entity, count: rows.length, rows }, null, 2), {
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Content-Disposition': `attachment; filename="zadloop-${entity}.json"`,
        },
      });
    }

    const csvLines = [
      columns.join(','),
      ...rows.map((row) => columns.map((col) => csvEscape(row[col])).join(',')),
    ];
    return new NextResponse(csvLines.join('\n'), {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="zadloop-${entity}.csv"`,
      },
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
