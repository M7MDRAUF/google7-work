import { NextRequest, NextResponse } from 'next/server';
import { desc, eq } from 'drizzle-orm';
import * as cheerio from 'cheerio';
import { z } from 'zod';
import { db } from '../../../../src/db/index.ts';
import {
  jobIdentityKeys,
  jobs,
  manualSubmissions,
  notificationSettings,
  qualificationResults,
  recallAudits,
  sources,
} from '../../../../src/db/schema.ts';
import { ensureCorporaSeeded } from '../../../../src/db/seed.ts';
import { requireAuthenticatedUser } from '../../../../src/lib/auth-server.ts';
import { handleRouteError, errorResponse } from '../../../../src/lib/api-helpers.ts';
import { canonicalizeJobUrl } from '../../../../src/modules/dedupe/url.ts';
import { validateDestinationUrl } from '../../../../src/modules/http/safety.ts';
import { governedFetch } from '../../../../src/modules/http/client.ts';
import { stripHtmlToSafeText } from '../../../../src/modules/sources/normalize.ts';
import { getDbNowUtc, ingestPostingRecord } from '../../../../src/modules/scheduler/engine.ts';

export const dynamic = 'force-dynamic';

const MANUAL_ONLY_HOSTS = [
  'linkedin.com',
  'indeed.com',
  'glassdoor.com',
  'wellfound.com',
  'jobright.ai',
  'builtin.com',
  'builtinseattle.com',
];

const AddJobSchema = z.object({
  url: z.string().url().max(2000),
  titleOverride: z.string().max(240).optional(),
  companyOverride: z.string().max(180).optional(),
  locationOverride: z.string().max(180).optional(),
  notes: z.string().max(1000).optional(),
});

export async function GET(req: NextRequest) {
  try {
    const user = await requireAuthenticatedUser(req);
    await ensureCorporaSeeded();
    const [submissions, audits] = await Promise.all([
      db
        .select()
        .from(manualSubmissions)
        .where(eq(manualSubmissions.userUid, user.uid))
        .orderBy(desc(manualSubmissions.createdAt))
        .limit(50),
      db
        .select()
        .from(recallAudits)
        .where(eq(recallAudits.userUid, user.uid))
        .orderBy(desc(recallAudits.createdAt))
        .limit(50),
    ]);

    const total = audits.length;
    const alreadyCaught = audits.filter((a) => a.alreadyFoundBySystem).length;
    const missed = total - alreadyCaught;

    return NextResponse.json({
      submissions,
      audits,
      summary: {
        totalAudited: total,
        alreadyFoundBySystem: alreadyCaught,
        missedBySystem: missed,
        recallRatePct: total > 0 ? Math.round((alreadyCaught / total) * 100) : null,
      },
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await requireAuthenticatedUser(req);
    await ensureCorporaSeeded();
    const body = AddJobSchema.parse(await req.json());
    const dbNow = await getDbNowUtc();

    const safety = await validateDestinationUrl(body.url);
    if (!safety.safe) {
      return errorResponse(400, safety.reasonCode ?? 'UNSAFE_URL', safety.message ?? 'URL blocked by destination safety checks.', {
        remediation: 'Submit a public HTTPS career or ATS posting URL.',
      });
    }

    const { canonicalUrl } = canonicalizeJobUrl(body.url);
    const host = new URL(canonicalUrl).hostname.toLowerCase();
    const isManualOnlyHost = MANUAL_ONLY_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));

    // Check if ZadLoop already discovered this canonical URL
    const existingKeyHit = await db
      .select({ jobId: jobIdentityKeys.jobId })
      .from(jobIdentityKeys)
      .where(eq(jobIdentityKeys.keyValue, canonicalUrl))
      .limit(1);

    const existingJob = existingKeyHit[0]
      ? (await db.select().from(jobs).where(eq(jobs.id, existingKeyHit[0].jobId)).limit(1))[0]
      : null;

    if (existingJob) {
      const [sub] = await db
        .insert(manualSubmissions)
        .values({
          userUid: user.uid,
          submittedUrl: body.url,
          result: 'duplicate',
          jobId: existingJob.id,
          notes: body.notes ?? 'Already present in ZadLoop index.',
        })
        .returning();

      const [audit] = await db
        .insert(recallAudits)
        .values({
          userUid: user.uid,
          submissionId: sub.id,
          jobId: existingJob.id,
          submittedUrl: body.url,
          alreadyFoundBySystem: true,
          missReasonCode: 'NONE_ALREADY_FOUND',
          missReasonDetail: `Already indexed as "${existingJob.titleRaw}" at ${existingJob.companyName} (first seen ${existingJob.firstSeenAt.toISOString()}).`,
        })
        .returning();

      return NextResponse.json({
        submission: sub,
        audit,
        job: existingJob,
        alreadyFound: true,
      });
    }

    // Look up whether host is in source registry for precise W-07 miss-reason diagnosis
    const matchedSources = await db.select().from(sources).where(eq(sources.host, host)).limit(1);
    const regSource = matchedSources[0] ?? null;

    const notifSet = (await db.select().from(notificationSettings).limit(1))[0];
    const evalSettings = {
      adjacentFamiliesEnabled: notifSet?.adjacentFamiliesEnabled ?? false,
      extendedRingEnabled: notifSet?.extendedRingEnabled ?? false,
      staffingDefault: (notifSet?.staffingDefault as 'review' | 'normal' | 'hide') ?? 'review',
      notifyReposts: notifSet?.notifyReposts ?? false,
      notifyReopened: notifSet?.notifyReopened ?? false,
    };

    let titleRaw = body.titleOverride?.trim() || '';
    let companyName = body.companyOverride?.trim() || regSource?.companyName || host.replace(/^www\./, '');
    let locationsRaw = body.locationOverride?.trim() ? [body.locationOverride.trim()] : ['Seattle, WA'];
    let descriptionRaw = body.notes?.trim() || '';
    let postedAt: Date | null = null;
    let postedAtRaw: string | null = null;
    let submissionResult: 'created' | 'manual_only' = isManualOnlyHost ? 'manual_only' : 'created';

    if (!isManualOnlyHost) {
      // Safe single-page fetch (never fetches manual-only ToS-restricted sites)
      const fetched = await governedFetch(body.url, { method: 'GET', timeoutMs: 10_000 });
      if (fetched.ok && fetched.bodyText) {
        const $ = cheerio.load(fetched.bodyText);
        // Prefer JSON-LD JobPosting
        $('script[type="application/ld+json"]').each((_, el) => {
          if (titleRaw) return;
          try {
            const parsed = JSON.parse($(el).contents().text());
            const items = Array.isArray(parsed) ? parsed : [parsed];
            for (const item of items) {
              if (item?.['@type'] === 'JobPosting') {
                if (!titleRaw && item.title) titleRaw = String(item.title).trim();
                if (!body.companyOverride && item.hiringOrganization?.name) {
                  companyName = String(item.hiringOrganization.name).trim();
                }
                if (item.description && !descriptionRaw) {
                  descriptionRaw = stripHtmlToSafeText(String(item.description));
                }
                if (item.datePosted) {
                  postedAtRaw = String(item.datePosted);
                  const d = new Date(postedAtRaw);
                  if (!Number.isNaN(d.getTime())) postedAt = d;
                }
              }
            }
          } catch {
            // ignore
          }
        });
        if (!titleRaw) {
          titleRaw = $('h1').first().text().trim() || $('title').first().text().trim();
        }
        if (!descriptionRaw) {
          descriptionRaw = stripHtmlToSafeText($('main, article, body').first().text()).slice(0, 6000);
        }
      }
    }

    if (!titleRaw) {
      titleRaw = isManualOnlyHost
        ? `Manual submission (${host})`
        : `Submitted posting (${host})`;
    }

    const ingested = await ingestPostingRecord({
      posting: {
        nativeId: null,
        requisitionId: null,
        titleRaw,
        companyName,
        locationsRaw,
        descriptionRaw: descriptionRaw || titleRaw,
        postedAt,
        postedAtRaw,
        postedAtSource: postedAt ? 'manual_fetch.jsonld' : null,
        detailUrl: body.url,
        applyUrl: body.url,
        isActive: true,
        rawPayloadSnippet: { manualUrl: body.url, host, isManualOnlyHost },
      },
      sourceId: regSource?.id ?? null,
      sourceHost: host,
      atsFamily: isManualOnlyHost ? 'manual' : regSource?.atsFamily ?? 'html_structured',
      tenant: regSource?.tenant ?? null,
      runId: null,
      runKind: 'manual',
      isBaselineRun: false,
      downtimeWindowId: null,
      origin: 'manual',
      verifyLinkLive: !isManualOnlyHost,
      dbNow,
      settings: evalSettings,
    });

    const qualRow = (
      await db
        .select()
        .from(qualificationResults)
        .where(eq(qualificationResults.jobId, ingested.jobId))
        .limit(1)
    )[0];

    let missReasonCode = 'NOT_YET_POLLED';
    let missReasonDetail =
      'Source is registered and enabled, but this posting was not yet seen in the last 2-hour cycle.';

    if (isManualOnlyHost || (regSource && regSource.disposition !== 'enabled')) {
      missReasonCode = 'SOURCE_MANUAL_OR_DISABLED';
      missReasonDetail = isManualOnlyHost
        ? `Host ${host} is manual-only by ToS/access policy; never auto-scraped.`
        : `Source ${regSource?.code} currently has disposition "${regSource?.disposition}" (${regSource?.dispositionReason}).`;
    } else if (!regSource) {
      missReasonCode = 'SOURCE_NOT_IN_REGISTRY';
      missReasonDetail = `Host ${host} is not yet registered as an enabled source. Add it on /sources/suggestions for owner review.`;
    } else if (qualRow?.eligibility === 'EXCLUDE') {
      missReasonCode =
        qualRow.geographyClass === 'OUTSIDE_REGION' ? 'GEO_REJECTED' : 'TITLE_EXCLUDED';
      missReasonDetail = `Deterministic rules classified this posting as EXCLUDE (${qualRow.reasonCodes.join(', ')}).`;
    } else if (ingested.linkState !== 'verified' && ingested.linkState !== 'redirected_ok') {
      missReasonCode = 'LINK_QUARANTINED';
      missReasonDetail = `Link state was quarantined as "${ingested.linkState}".`;
    }

    const [sub] = await db
      .insert(manualSubmissions)
      .values({
        userUid: user.uid,
        submittedUrl: body.url,
        result: submissionResult,
        jobId: ingested.jobId,
        notes: body.notes ?? null,
      })
      .returning();

    const [audit] = await db
      .insert(recallAudits)
      .values({
        userUid: user.uid,
        submissionId: sub.id,
        jobId: ingested.jobId,
        submittedUrl: body.url,
        alreadyFoundBySystem: false,
        missReasonCode,
        missReasonDetail,
      })
      .returning();

    return NextResponse.json(
      {
        submission: sub,
        audit,
        jobId: ingested.jobId,
        eligibility: ingested.eligibility,
        linkState: ingested.linkState,
        alreadyFound: false,
      },
      { status: 201 }
    );
  } catch (err) {
    return handleRouteError(err);
  }
}
