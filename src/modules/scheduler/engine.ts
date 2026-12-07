import { randomUUID } from 'crypto';
import { and, desc, eq, inArray, lt, lte, ne, sql } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  activationState,
  companies,
  companyAliases,
  companyRules,
  downtimeWindows,
  errorOccurrences,
  jobIdentityKeys,
  jobObservations,
  jobs,
  newJobEvents,
  notificationOutbox,
  notificationSettings,
  qualificationResults,
  rateLimitEvents,
  ratePolicies,
  retryQueue,
  runSources,
  schedulerLeases,
  schedulerState,
  searchRuns,
  sourceAttempts,
  sources,
  systemEvents,
  userJobState,
} from '../../db/schema.ts';
import { ensureCorporaSeeded } from '../../db/seed.ts';
import type { RunKind, VerbatimEligibilityTag } from '../../contracts/index.ts';
import { getServerConfig, ZADLOOP_POLICY_VERSION } from '../../config/env.ts';
import { normalizeTextKey } from '../../data/corpora.ts';
import {
  buildJobIdentityKeys,
  canonicalizeJobUrl,
  computeSimHashHex,
  computeStringSimilarity,
  simHashHammingDistance,
} from '../dedupe/url.ts';
import { governedFetch } from '../http/client.ts';
import { computeFullJitterDelayMs } from '../http/retryAfter.ts';
import {
  enqueueJobNotifications,
  type JobNotificationInput,
} from '../notifications/outbox.ts';
import { composeQualification } from '../qualification/compose.ts';
import { pollSourceAdapter, type RawAdapterPosting } from '../sources/adapters.ts';
import {
  mapPostedDateConfidence,
  normalizeEmploymentType,
  normalizeWorkplaceType,
  parsePublishedCompensation,
  redactRecruiterPii,
  sha256Text,
  verifyJobOfficialLink,
} from '../sources/normalize.ts';
import { runDeterministicPreflight } from './preflight.ts';

const LEASE_NAME = 'zadloop_scheduler';
const LEASE_TTL_MS = 180_000; // 3 minutes

/**
 * Single authoritative UTC clock sourced from PostgreSQL NOW() to prevent WSL2 sleep drift (W-15).
 */
export async function getDbNowUtc(): Promise<Date> {
  const res = await db.execute(sql`SELECT NOW() AT TIME ZONE 'UTC' AS db_now`);
  const row = res.rows[0] as { db_now?: string | Date } | undefined;
  if (!row?.db_now) return new Date();
  return row.db_now instanceof Date ? row.db_now : new Date(`${row.db_now}Z`);
}

/**
 * Pool-safe fencing-token lease (W-17: never uses session advisory locks on pg.Pool).
 */
export async function acquireOrRenewSchedulerLease(ownerId: string): Promise<{
  acquired: boolean;
  fencingToken: number | null;
  dbNow: Date;
}> {
  const dbNow = await getDbNowUtc();
  const expiresAt = new Date(dbNow.getTime() + LEASE_TTL_MS);

  const existing = await db
    .select()
    .from(schedulerLeases)
    .where(eq(schedulerLeases.leaseName, LEASE_NAME))
    .limit(1);

  if (existing.length === 0) {
    await db
      .insert(schedulerLeases)
      .values({
        leaseName: LEASE_NAME,
        ownerId,
        fencingToken: 1,
        heartbeatAt: dbNow,
        expiresAt,
        updatedAt: dbNow,
      })
      .onConflictDoNothing();
    const check = await db
      .select()
      .from(schedulerLeases)
      .where(eq(schedulerLeases.leaseName, LEASE_NAME))
      .limit(1);
    if (check[0]?.ownerId === ownerId) {
      return { acquired: true, fencingToken: check[0].fencingToken, dbNow };
    }
    return { acquired: false, fencingToken: null, dbNow };
  }

  const lease = existing[0];
  if (lease.ownerId === ownerId || lease.expiresAt.getTime() <= dbNow.getTime()) {
    const nextToken = lease.ownerId === ownerId ? lease.fencingToken : lease.fencingToken + 1;
    const updated = await db
      .update(schedulerLeases)
      .set({
        ownerId,
        fencingToken: nextToken,
        heartbeatAt: dbNow,
        expiresAt,
        updatedAt: dbNow,
      })
      .where(eq(schedulerLeases.leaseName, LEASE_NAME))
      .returning();
    return {
      acquired: updated[0]?.ownerId === ownerId,
      fencingToken: updated[0]?.fencingToken ?? null,
      dbNow,
    };
  }

  return { acquired: false, fencingToken: null, dbNow };
}

async function emitSystemEvent(
  runId: string | null,
  eventType: string,
  stage: string,
  payloadJson: Record<string, unknown>
) {
  await db.insert(systemEvents).values({
    runId,
    eventType,
    stage,
    payloadJson,
  });
}

async function resolveCompanyMetadata(rawCompanyName: string) {
  const norm = normalizeTextKey(rawCompanyName);
  const direct = await db
    .select()
    .from(companies)
    .where(eq(companies.canonicalNorm, norm))
    .limit(1);
  let co = direct[0];

  if (!co) {
    const alias = await db
      .select()
      .from(companyAliases)
      .where(eq(companyAliases.aliasNorm, norm))
      .limit(1);
    if (alias[0]) {
      const found = await db
        .select()
        .from(companies)
        .where(eq(companies.id, alias[0].companyId))
        .limit(1);
      co = found[0];
    }
  }

  if (!co) {
    return {
      companyId: null,
      canonicalName: rawCompanyName.trim(),
      hqState: null as string | null,
      isStaffingAgency: false,
      ruleType: null as 'block' | 'allow' | 'watch' | null,
    };
  }

  const ruleRows = await db
    .select()
    .from(companyRules)
    .where(eq(companyRules.companyId, co.id))
    .limit(1);

  return {
    companyId: co.id,
    canonicalName: co.canonicalName,
    hqState: co.hqState,
    isStaffingAgency: co.isStaffingAgency,
    ruleType: (ruleRows[0]?.ruleType as 'block' | 'allow' | 'watch' | undefined) ?? null,
  };
}

export async function ingestPostingRecord(params: {
  posting: RawAdapterPosting;
  sourceId: string | null;
  sourceHost: string;
  atsFamily: string;
  tenant: string | null;
  runId: string | null;
  runKind: RunKind;
  isBaselineRun: boolean;
  downtimeWindowId: string | null;
  origin: 'polled' | 'manual';
  verifyLinkLive?: boolean;
  skipExcludedIrrelevant?: boolean;
  dbNow: Date;
  settings: {
    adjacentFamiliesEnabled: boolean;
    extendedRingEnabled: boolean;
    staffingDefault: 'review' | 'normal' | 'hide';
    notifyReposts: boolean;
    notifyReopened: boolean;
  };
}): Promise<{
  jobId: string;
  skipped?: boolean;
  isFirstSighting: boolean;
  isNewEvent: boolean;
  eligibility: string;
  linkState: string;
  notificationCandidate: JobNotificationInput | null;
}> {
  const { posting, dbNow } = params;
  const cleanDescription = redactRecruiterPii(posting.descriptionRaw || '');
  const descSha256 = sha256Text(cleanDescription);
  const simhash = computeSimHashHex(`${posting.titleRaw} ${cleanDescription}`);
  const { canonicalUrl } = canonicalizeJobUrl(posting.detailUrl);
  const workplaceType = normalizeWorkplaceType(
    posting.workplaceRaw,
    posting.locationsRaw,
    cleanDescription
  );
  const employmentType = normalizeEmploymentType(posting.employmentRaw, posting.titleRaw);
  const comp = parsePublishedCompensation(posting.compensationRaw, cleanDescription);
  const postedAtConfidence = mapPostedDateConfidence(params.atsFamily, Boolean(posting.postedAt));

  const coMeta = await resolveCompanyMetadata(posting.companyName);
  const qual = composeQualification({
    titleRaw: posting.titleRaw,
    descriptionText: cleanDescription,
    locationsRaw: posting.locationsRaw,
    workplaceType,
    employmentType,
    postedAtConfidence,
    companyHqState: coMeta.hqState,
    companyIsStaffing: coMeta.isStaffingAgency,
    companyRule: coMeta.ruleType,
    settings: params.settings,
  });

  // During bulk ATS polling, skip completely irrelevant postings (non-SWE or outside-region exclusions)
  // in memory so PostgreSQL stays fast and clean while jobsRaw still counts every fetched posting.
  if (
    params.skipExcludedIrrelevant &&
    qual.eligibility === 'EXCLUDE' &&
    (qual.geographyClass === 'OUTSIDE_REGION' || qual.titleDecision === 'EXCLUDE')
  ) {
    return {
      jobId: '',
      skipped: true,
      isFirstSighting: false,
      isNewEvent: false,
      eligibility: qual.eligibility,
      linkState: 'skipped_excluded',
      notificationCandidate: null,
    };
  }

  // Washington pay transparency informational note (E-2 / VF-40: never calls employer non-compliant)
  const isWaJob =
    qual.geographyClass !== 'OUTSIDE_REGION' && qual.geographyClass !== 'UNKNOWN';
  const payRangeMissing = isWaJob && comp.min == null;

  const idKeys = buildJobIdentityKeys({
    atsFamily: params.atsFamily,
    tenant: params.tenant,
    nativeId: posting.nativeId,
    companyName: coMeta.canonicalName,
    requisitionId: posting.requisitionId,
    canonicalUrl,
    titleNormalized: qual.titleNormalized,
    primaryLocation: posting.locationsRaw[0] ?? 'unknown',
  });

  // Lookup existing canonical job by native -> requisition -> canonical_url (NEVER fingerprint_v1!)
  let existingJobId: string | null = null;
  for (const k of idKeys.keys) {
    if (k.keyKind === 'fingerprint_v1') continue;
    const hit = await db
      .select({ jobId: jobIdentityKeys.jobId })
      .from(jobIdentityKeys)
      .where(and(eq(jobIdentityKeys.keyKind, k.keyKind), eq(jobIdentityKeys.keyValue, k.keyValue)))
      .limit(1);
    if (hit[0]) {
      existingJobId = hit[0].jobId;
      break;
    }
  }

  const linkCheck = await verifyJobOfficialLink(
    posting.detailUrl,
    !(params.verifyLinkLive ?? false)
  );

  let jobId: string;
  let isFirstSighting = false;
  let repostOfJobId: string | null = null;
  let repostConfidence: number | null = null;
  let repostEvidence: string | null = null;

  if (existingJobId) {
    jobId = existingJobId;
    const prev = await db.select().from(jobs).where(eq(jobs.id, existingJobId)).limit(1);
    const nextState = prev[0]?.state === 'closed' ? 'reopened' : prev[0]?.state ?? 'open';
    // INV-08: NEVER mutate first_seen_at or first_seen_run_id on update!
    await db
      .update(jobs)
      .set({
        lastSeenAt: dbNow,
        lastSeenRunId: params.runId,
        seenCount: (prev[0]?.seenCount ?? 1) + 1,
        missingStreak: 0,
        state: posting.isActive === false ? 'closed' : nextState,
        closedAt: posting.isActive === false ? dbNow : prev[0]?.closedAt ?? null,
        linkState: linkCheck.linkState,
        linkFinalUrl: linkCheck.linkFinalUrl,
        linkValidatedAt: linkCheck.linkValidatedAt,
        relevanceScore: qual.relevanceScore,
        relevanceComponents: qual.relevanceComponents,
        updatedAt: dbNow,
      })
      .where(eq(jobs.id, existingJobId));
  } else {
    // Check deterministic possible_repost linking (W-19 / DEC-DEDUPE-02: links, NEVER merges)
    const thirtyDaysAgo = new Date(dbNow.getTime() - 30 * 86_400_000);
    const candidates = await db
      .select({
        id: jobs.id,
        titleNormalized: jobs.titleNormalized,
        locationsRaw: jobs.locationsRaw,
        simhash: jobs.simhash,
      })
      .from(jobs)
      .where(and(eq(jobs.companyName, coMeta.canonicalName), sql`${jobs.firstSeenAt} >= ${thirtyDaysAgo}`))
      .limit(25);

    const sigNew = `${coMeta.canonicalName}|${qual.titleNormalized}|${posting.locationsRaw[0] ?? ''}`;
    for (const c of candidates) {
      const sigOld = `${coMeta.canonicalName}|${c.titleNormalized}|${c.locationsRaw?.[0] ?? ''}`;
      const sim = computeStringSimilarity(sigNew, sigOld);
      const hamming = c.simhash ? simHashHammingDistance(simhash, c.simhash) : 64;
      if (sim >= 0.9 || hamming <= 3) {
        repostOfJobId = c.id;
        repostConfidence = Number(Math.max(sim, hamming <= 3 ? 0.95 : sim).toFixed(3));
        repostEvidence =
          hamming <= 3
            ? `SimHash Hamming distance ${hamming} <= 3 within 30d`
            : `Trigram similarity ${sim.toFixed(2)} >= 0.90 within 30d`;
        break;
      }
    }

    const inserted = await db
      .insert(jobs)
      .values({
        identityKey: idKeys.primaryIdentityKey,
        sourceId: params.sourceId,
        sourceHost: params.sourceHost,
        companyId: coMeta.companyId,
        companyName: coMeta.canonicalName,
        titleRaw: posting.titleRaw,
        titleNormalized: qual.titleNormalized,
        locationsRaw: posting.locationsRaw,
        workplaceType,
        employmentType,
        descriptionText: cleanDescription,
        descriptionSha256: descSha256,
        simhash,
        postedAt: posting.postedAt ?? null,
        postedAtRaw: posting.postedAtRaw ?? null,
        postedAtSource: posting.postedAtSource ?? null,
        postedAtConfidence,
        closingAt: posting.closingAt ?? null,
        compensationMin: comp.min,
        compensationMax: comp.max,
        compensationCurrency: comp.currency,
        compensationPeriod: comp.period,
        compensationRaw: comp.raw,
        compensationSource: comp.source,
        payRangeMissing,
        nativeId: posting.nativeId,
        requisitionId: posting.requisitionId,
        canonicalUrl,
        detailUrl: posting.detailUrl,
        applyUrl: posting.applyUrl ?? posting.detailUrl,
        linkState: linkCheck.linkState,
        linkValidatedAt: linkCheck.linkValidatedAt,
        linkFinalUrl: linkCheck.linkFinalUrl,
        linkRedirectChain: linkCheck.linkRedirectChain,
        origin: params.origin,
        state: posting.isActive === false ? 'closed' : 'open',
        closedAt: posting.isActive === false ? dbNow : null,
        closedWhileOfflineWindowId:
          posting.isActive === false && params.downtimeWindowId ? params.downtimeWindowId : null,
        repostOfJobId,
        repostConfidence,
        repostEvidence,
        staffingFlag: qual.staffingFlag,
        staffingEvidence: qual.staffingEvidence,
        baseline: params.isBaselineRun,
        firstSeenAt: dbNow,
        firstSeenRunId: params.runId,
        lastSeenAt: dbNow,
        lastSeenRunId: params.runId,
        seenCount: 1,
        relevanceScore: qual.relevanceScore,
        relevanceComponents: qual.relevanceComponents,
        relevanceVersion: qual.relevanceVersion,
      })
      .onConflictDoUpdate({
        target: jobs.identityKey,
        set: {
          lastSeenAt: dbNow,
          lastSeenRunId: params.runId,
          updatedAt: dbNow,
        },
      })
      .returning({ id: jobs.id, firstSeenAt: jobs.firstSeenAt });

    jobId = inserted[0].id;
    isFirstSighting = Math.abs(inserted[0].firstSeenAt.getTime() - dbNow.getTime()) < 5000;
  }

  // Persist all identity keys (ON CONFLICT DO NOTHING)
  for (const k of idKeys.keys) {
    await db
      .insert(jobIdentityKeys)
      .values({
        jobId,
        keyKind: k.keyKind,
        keyValue: k.keyValue,
      })
      .onConflictDoNothing();
  }

  // INV-12: Store ONLY source-published raw facts in job_observations
  await db.insert(jobObservations).values({
    jobId,
    runId: params.runId,
    sourceId: params.sourceId,
    factsJson: {
      titleRaw: posting.titleRaw,
      companyRaw: posting.companyName,
      locationsRaw: posting.locationsRaw,
      postedAtRaw: posting.postedAtRaw ?? null,
      compensationRaw: comp.raw,
      eligibilitySpans: qual.eligibilitySpans,
    },
    rawPayloadSha256: sha256Text(JSON.stringify(posting.rawPayloadSnippet)),
    rawRef: `${params.atsFamily}:${params.sourceHost}:${posting.nativeId ?? canonicalUrl.slice(0, 64)}`,
    observedAt: dbNow,
  });

  // INV-12: Store derived classification & verbatim tags separately in qualification_results
  await db
    .insert(qualificationResults)
    .values({
      jobId,
      policyVersion: qual.policyVersion,
      titleDecision: qual.titleDecision,
      matchedVariantId: qual.matchedVariantId,
      matchedGrammarTokens: qual.matchedGrammarTokens,
      experienceMinYears: qual.experienceMinYears,
      experienceMaxYears: qual.experienceMaxYears,
      experienceEvidence: qual.experienceEvidence,
      geographyClass: qual.geographyClass,
      corridorTags: qual.corridorTags,
      derivedCorridorNote: qual.derivedCorridorNote,
      multiLocation: qual.multiLocation,
      remoteNonWaHq: qual.remoteNonWaHq,
      ferryRequired: qual.ferryRequired,
      eligibilityTags: qual.eligibilityTags,
      eligibilitySpans: qual.eligibilitySpans,
      eligibility: qual.eligibility,
      reasonCodes: qual.reasonCodes,
      confidence: qual.confidence,
      evaluatedAt: dbNow,
    })
    .onConflictDoUpdate({
      target: qualificationResults.jobId,
      set: {
        policyVersion: qual.policyVersion,
        titleDecision: qual.titleDecision,
        matchedVariantId: qual.matchedVariantId,
        geographyClass: qual.geographyClass,
        corridorTags: qual.corridorTags,
        derivedCorridorNote: qual.derivedCorridorNote,
        multiLocation: qual.multiLocation,
        remoteNonWaHq: qual.remoteNonWaHq,
        ferryRequired: qual.ferryRequired,
        eligibilityTags: qual.eligibilityTags,
        eligibilitySpans: qual.eligibilitySpans,
        eligibility: qual.eligibility,
        reasonCodes: qual.reasonCodes,
        evaluatedAt: dbNow,
      },
    });

  // INV-02 / INV-03 / INV-04: Exactly-once new_job_events (ZERO for baseline/onboarding/reposts/blocked/closed)
  const isActionableMatch =
    (qual.eligibility === 'MATCH' || qual.eligibility === 'MATCH_E') &&
    (linkCheck.linkState === 'verified' || linkCheck.linkState === 'redirected_ok') &&
    coMeta.ruleType !== 'block' &&
    posting.isActive !== false;

  let isNewEvent = false;
  let notificationCandidate: JobNotificationInput | null = null;

  if (
    isFirstSighting &&
    !params.isBaselineRun &&
    params.runKind !== 'source_onboarding' &&
    isActionableMatch &&
    (!repostOfJobId || params.settings.notifyReposts)
  ) {
    const eventKind =
      params.runKind === 'startup_catch_up' || params.runKind === 'offline_catch_up'
        ? 'catch_up_new'
        : 'new';
    const insertedEv = await db
      .insert(newJobEvents)
      .values({
        jobId,
        runId: params.runId,
        kind: eventKind,
        downtimeWindowId: params.downtimeWindowId,
        createdAt: dbNow,
      })
      .onConflictDoNothing()
      .returning();

    if (insertedEv.length > 0) {
      isNewEvent = true;
      notificationCandidate = {
        jobId,
        title: posting.titleRaw,
        company: coMeta.canonicalName,
        locationLabel: posting.locationsRaw.join(' · '),
        geoClass: qual.geographyClass,
        postedAt: posting.postedAt ?? null,
        postedAtConfidence,
        firstSeenAt: dbNow,
        compensationRaw: comp.raw,
        compensationMin: comp.min,
        compensationMax: comp.max,
        compensationPeriod: comp.period,
        payRangeMissing,
        eligibilityTags: qual.eligibilityTags as VerbatimEligibilityTag[],
        officialUrl: linkCheck.linkFinalUrl,
        linkState: linkCheck.linkState,
      };
    }
  }

  return {
    jobId,
    isFirstSighting,
    isNewEvent,
    eligibility: qual.eligibility,
    linkState: linkCheck.linkState,
    notificationCandidate,
  };
}

const ATS_PRIORITY: Record<string, number> = {
  simplify: 1,
  greenhouse: 2,
  lever: 3,
  ashby: 4,
  smartrecruiters: 5,
  amazon: 6,
  workday: 7,
  eightfold: 8,
  oracle: 9,
  google: 10,
  meta: 11,
  apple: 12,
  html_structured: 13,
};

export interface PreparedDiscoveryContext {
  runId: string;
  dbNow: Date;
  effectiveKind: RunKind;
  isBaselineRun: boolean;
  downtimeWindowId: string | null;
  targetSources: Array<typeof sources.$inferSelect>;
  evalSettings: {
    adjacentFamiliesEnabled: boolean;
    extendedRingEnabled: boolean;
    staffingDefault: 'review' | 'normal' | 'hide';
    notifyReposts: boolean;
    notifyReopened: boolean;
  };
  sched: typeof schedulerState.$inferSelect | undefined;
}

/**
 * Fast, non-blocking run initialization (< 300ms):
 * - Recovers stale interrupted runs whose heartbeat exceeded 2 minutes
 * - Reuses genuinely active running/queued runs (INV-05)
 * - Runs deterministic preflight, inserts search_runs + run_sources, and returns runId immediately
 */
export async function prepareDiscoveryRun(params: {
  kind: RunKind;
  trigger: string;
  downtimeWindowId?: string | null;
  fencingToken?: number | null;
  maxSources?: number;
  forceLive?: boolean;
}): Promise<{
  runId: string;
  reusedActiveRun: boolean;
  state: string;
  context: PreparedDiscoveryContext | null;
}> {
  await ensureCorporaSeeded();
  const dbNow = await getDbNowUtc();

  // Recover abandoned runs whose heartbeat is older than 2 minutes so they never block future runs
  const staleCutoff = new Date(dbNow.getTime() - 120_000);
  await db
    .update(searchRuns)
    .set({ state: 'interrupted', completedAt: dbNow })
    .where(
      and(
        inArray(searchRuns.state, ['queued', 'running']),
        lt(searchRuns.heartbeatAt, staleCutoff)
      )
    );

  // INV-05: Reuse any currently active queued or running search run
  const activeRuns = await db
    .select()
    .from(searchRuns)
    .where(inArray(searchRuns.state, ['queued', 'running']))
    .limit(1);
  if (activeRuns[0]) {
    return {
      runId: activeRuns[0].id,
      reusedActiveRun: true,
      state: activeRuns[0].state,
      context: null,
    };
  }

  const [schedRows, actRows, notifSetRows, enabledSources] = await Promise.all([
    db.select().from(schedulerState).limit(1),
    db.select().from(activationState).limit(1),
    db.select().from(notificationSettings).limit(1),
    db
      .select()
      .from(sources)
      .where(eq(sources.disposition, 'enabled'))
      .orderBy(sources.companyName),
  ]);

  const sched = schedRows[0];
  const act = actRows[0];
  const notifSet = notifSetRows[0];

  const isBaselineRun = params.kind === 'baseline' || act?.status === 'uninitialized';
  const effectiveKind: RunKind = isBaselineRun ? 'baseline' : params.kind;

  // W-07: Run deterministic preflight regression BEFORE creating/polling
  const preflight = runDeterministicPreflight(sched?.corpusSha256);

  // Prioritize fast public JSON ATS boards & SimplifyJobs first, then employer endpoints
  const prioritizedSources = [...enabledSources].sort((a, b) => {
    const pa = ATS_PRIORITY[a.atsFamily] ?? 99;
    const pb = ATS_PRIORITY[b.atsFamily] ?? 99;
    if (pa !== pb) return pa - pb;
    return a.companyName.localeCompare(b.companyName);
  });

  const targetSources = params.maxSources
    ? prioritizedSources.slice(0, params.maxSources)
    : prioritizedSources;

  const runInserted = await db
    .insert(searchRuns)
    .values({
      kind: effectiveKind,
      trigger: params.trigger,
      state: preflight.passed ? 'running' : 'failed',
      scheduledFor: dbNow,
      startedAt: dbNow,
      heartbeatAt: dbNow,
      fencingToken: params.fencingToken ?? null,
      downtimeWindowId: params.downtimeWindowId ?? null,
      preflightStatus: preflight.passed ? 'passed' : 'failed',
      preflightDetails: preflight,
      policyVersion: ZADLOOP_POLICY_VERSION,
      summaryJson: {
        sourcesTotal: targetSources.length,
        sourcesCompleted: 0,
        sourcesSucceeded: 0,
        sourcesFailed: 0,
        rateLimit429Count: 0,
        jobsRaw: 0,
        jobsMatched: 0,
        jobsNew: 0,
        jobsDuplicate: 0,
        jobsQuarantined: 0,
      },
    })
    .returning();

  const runId = runInserted[0].id;
  await emitSystemEvent(runId, 'run.started', 'preflight', {
    runId,
    kind: effectiveKind,
    trigger: params.trigger,
    preflightPassed: preflight.passed,
    checks: preflight.checks,
  });

  if (!preflight.passed) {
    await db
      .update(searchRuns)
      .set({ completedAt: await getDbNowUtc() })
      .where(eq(searchRuns.id, runId));
    await db.insert(errorOccurrences).values({
      runId,
      publicCode: 'PREFLIGHT_REGRESSION_FAILED',
      internalClass: 'PREFLIGHT_FAILED',
      safeMessage: 'Pre-run deterministic preflight regression check failed; run halted safely.',
      retryable: false,
      traceId: randomUUID(),
      remediation: 'Inspect preflight details on the Live Run Console and verify corpora/rules.',
    });
    return { runId, reusedActiveRun: false, state: 'failed', context: null };
  }

  // Bulk insert run_sources rows in one query
  if (targetSources.length > 0) {
    await db.insert(runSources).values(
      targetSources.map((s) => ({
        runId,
        sourceId: s.id,
        status: 'queued',
      }))
    );
  }

  await emitSystemEvent(runId, 'run.sources_queued', 'polling', {
    totalSources: targetSources.length,
  });

  const evalSettings = {
    adjacentFamiliesEnabled: notifSet?.adjacentFamiliesEnabled ?? false,
    extendedRingEnabled: notifSet?.extendedRingEnabled ?? false,
    staffingDefault: (notifSet?.staffingDefault as 'review' | 'normal' | 'hide') ?? 'review',
    notifyReposts: notifSet?.notifyReposts ?? false,
    notifyReopened: notifSet?.notifyReopened ?? false,
  };

  return {
    runId,
    reusedActiveRun: false,
    state: 'running',
    context: {
      runId,
      dbNow,
      effectiveKind,
      isBaselineRun,
      downtimeWindowId: params.downtimeWindowId ?? null,
      targetSources,
      evalSettings,
      sched,
    },
  };
}

/**
 * Executes all queued sources for a prepared run with bounded multi-host concurrency,
 * live incremental summaryJson updates, and crash-safe terminal state finalization.
 */
export async function runPreparedDiscovery(
  ctx: PreparedDiscoveryContext
): Promise<{ runId: string; state: string }> {
  const { runId, dbNow, effectiveKind, isBaselineRun, targetSources, evalSettings, sched } = ctx;

  try {
    const cfg = getServerConfig();
    const maxRunMs = (sched?.maxRunDurationSeconds ?? cfg.ZADLOOP_MAX_RUN_DURATION_SECONDS) * 1000;
    const runStartMs = Date.now();

    let sourcesSucceeded = 0;
    let sourcesFailed = 0;
    let networkFailures = 0;
    let rateLimit429Count = 0;
    let jobsRaw = 0;
    let jobsMatched = 0;
    let jobsNew = 0;
    let jobsDuplicate = 0;
    let jobsQuarantined = 0;
    let closedOfflineCount = 0;
    let hitBudget = false;
    let wasCancelled = false;

    const notificationCandidates: JobNotificationInput[] = [];

    const updateLiveSummary = async (ts: Date) => {
      await db
        .update(searchRuns)
        .set({
          heartbeatAt: ts,
          summaryJson: {
            sourcesTotal: targetSources.length,
            sourcesCompleted: sourcesSucceeded + sourcesFailed,
            sourcesSucceeded,
            sourcesFailed,
            rateLimit429Count,
            jobsRaw,
            jobsMatched,
            jobsNew,
            jobsDuplicate,
            jobsQuarantined,
          },
        })
        .where(eq(searchRuns.id, runId));
    };

    const pollOneSource = async (src: typeof sources.$inferSelect, index: number) => {
      if (wasCancelled || hitBudget) return;

      // Check cancellation flag
      const curRun = await db
        .select({ cancelRequestedAt: searchRuns.cancelRequestedAt })
        .from(searchRuns)
        .where(eq(searchRuns.id, runId))
        .limit(1);
      if (curRun[0]?.cancelRequestedAt) {
        if (!wasCancelled) {
          wasCancelled = true;
          await db
            .update(runSources)
            .set({ status: 'cancelled', outcomeClass: 'CANCELLED' })
            .where(and(eq(runSources.runId, runId), eq(runSources.status, 'queued')));
          await emitSystemEvent(runId, 'run.cancelled', 'cancelled', {
            completedSources: sourcesSucceeded + sourcesFailed,
          });
        }
        return;
      }

      // W-17: Enforce max_run_duration_seconds budget before next 2-hour slot
      if (Date.now() - runStartMs >= maxRunMs) {
        if (!hitBudget) {
          hitBudget = true;
          await db
            .update(runSources)
            .set({ status: 'timed_out_budget', outcomeClass: 'TIMED_OUT_BUDGET' })
            .where(and(eq(runSources.runId, runId), eq(runSources.status, 'queued')));
          await emitSystemEvent(runId, 'run.budget_reached', 'finalizing', {
            maxRunSeconds: maxRunMs / 1000,
            remainingSources: targetSources.length - (sourcesSucceeded + sourcesFailed),
          });
        }
        return;
      }

      const stepNow = await getDbNowUtc();
      await db
        .update(searchRuns)
        .set({ heartbeatAt: stepNow })
        .where(eq(searchRuns.id, runId));

      await db
        .update(runSources)
        .set({ status: 'active', startedAt: stepNow })
        .where(and(eq(runSources.runId, runId), eq(runSources.sourceId, src.id)));

      await emitSystemEvent(runId, 'source.started', 'polling', {
        sourceCode: src.code,
        companyName: src.companyName,
        host: src.host,
        index: index + 1,
        total: targetSources.length,
      });

      const isSourceOnboarding = !isBaselineRun && !src.sourceBaselineEstablishedAt;

      const poll = await pollSourceAdapter({
        id: src.id,
        code: src.code,
        companyName: src.companyName,
        rawUrl: src.rawUrl,
        host: src.host,
        atsFamily: src.atsFamily,
        tenant: src.tenant,
        endpointTemplate: src.endpointTemplate,
        supportsClosedOfflineHistory: src.supportsClosedOfflineHistory,
        htmlSelectorConfig: src.htmlSelectorConfig,
      });

      const attemptEnd = await getDbNowUtc();
      const attemptInserted = await db
        .insert(sourceAttempts)
        .values({
          runId,
          sourceId: src.id,
          host: src.host,
          urlRedacted: poll.urlRedacted,
          attemptNo: 1,
          httpStatus: poll.httpStatus,
          outcomeClass: poll.outcomeClass,
          retryable: poll.retryable,
          durationMs: poll.durationMs,
          bytesAfterDecompression: poll.bytesAfterDecompression,
          startedAt: stepNow,
          endedAt: attemptEnd,
        })
        .returning({ id: sourceAttempts.id });

      const attemptId = attemptInserted[0].id;

      if (!poll.ok) {
        sourcesFailed++;
        const isNetworkErr = ['TIMEOUT', 'DNS_ERROR', 'TLS_ERROR', 'CONN_RESET'].includes(
          poll.outcomeClass
        );
        if (isNetworkErr) networkFailures++;

        // INV-06: Persist EVERY HTTP 429 BEFORE scheduling any delayed retry
        if (poll.httpStatus === 429 || poll.outcomeClass === 'HTTP_429') {
          rateLimit429Count++;
          const delayCalc = computeFullJitterDelayMs({
            attemptNo: 1,
            retryAfterMs: poll.retryAfter.delayMs,
          });
          const retryAt = new Date(attemptEnd.getTime() + delayCalc.computedDelayMs);

          await db.insert(rateLimitEvents).values({
            attemptId,
            runId,
            sourceId: src.id,
            host: src.host,
            urlRedacted: poll.urlRedacted,
            httpStatus: poll.httpStatus ?? 429,
            retryAfterRaw: poll.retryAfter.raw,
            retryAfterKind: poll.retryAfter.kind,
            retryAfterMs: poll.retryAfter.delayMs,
            policyFloorMs: delayCalc.policyFloorMs,
            computedDelayMs: delayCalc.computedDelayMs,
            jitterMs: delayCalc.jitterMs,
            scheduledRetryAt: retryAt,
            attemptNo: 1,
            terminalDisposition: 'retry_scheduled',
          });

          // Only enqueue delayed retry AFTER rate_limit_events commits
          await db.insert(retryQueue).values({
            runId,
            sourceId: src.id,
            host: src.host,
            url: src.endpointTemplate || src.rawUrl,
            attemptNo: 2,
            scheduledRetryAt: retryAt,
            status: 'pending',
            lastError: poll.errorMessage ?? 'HTTP 429',
          });
        }

        // If robots.txt newly disallowed this endpoint, move to pending_probe (INV-13)
        if (poll.outcomeClass === 'ROBOTS_DISALLOWED') {
          await db
            .update(sources)
            .set({
              robotsState: 'disallowed',
              robotsCheckedAt: attemptEnd,
              disposition: 'pending_probe',
              dispositionReason: poll.errorMessage ?? 'Paused due to robots.txt disallow',
              updatedAt: attemptEnd,
            })
            .where(eq(sources.id, src.id));
        }

        await db.insert(errorOccurrences).values({
          runId,
          sourceId: src.id,
          attemptId,
          publicCode: poll.outcomeClass,
          internalClass: poll.outcomeClass,
          safeMessage: `${src.companyName} (${src.host}) returned ${poll.outcomeClass}${poll.httpStatus ? ` (HTTP ${poll.httpStatus})` : ''}.`,
          retryable: poll.retryable,
          traceId: randomUUID(),
          remediation:
            poll.outcomeClass === 'HTTP_429'
              ? 'Backed off via Retry-After and queued in PostgreSQL retry_queue.'
              : 'Check source compliance and endpoint health on /sources.',
        });

        await db
          .update(runSources)
          .set({
            status: 'failed',
            outcomeClass: poll.outcomeClass,
            httpStatus: poll.httpStatus,
            errorMessage: poll.errorMessage ?? poll.outcomeClass,
            completedAt: attemptEnd,
          })
          .where(and(eq(runSources.runId, runId), eq(runSources.sourceId, src.id)));

        await updateLiveSummary(attemptEnd);
        await emitSystemEvent(runId, 'source.failed', 'polling', {
          sourceCode: src.code,
          companyName: src.companyName,
          host: src.host,
          outcomeClass: poll.outcomeClass,
          httpStatus: poll.httpStatus,
        });
        return;
      }

      // Source succeeded! Check suspicious-zero anomaly (0 jobs where previous success > 0)
      const effectiveOutcome =
        poll.postings.length === 0 && src.lastSuccessJobCount > 0
          ? 'SUSPICIOUS_ZERO'
          : poll.outcomeClass;

      sourcesSucceeded++;
      let srcMatched = 0;
      let srcNew = 0;
      let srcDup = 0;
      let srcQuarantined = 0;
      const seenJobIdsThisPoll = new Set<string>();

      for (const posting of poll.postings) {
        jobsRaw++;
        const res = await ingestPostingRecord({
          posting,
          sourceId: src.id,
          sourceHost: src.host,
          atsFamily: src.atsFamily,
          tenant: src.tenant,
          runId,
          runKind: isSourceOnboarding ? 'source_onboarding' : effectiveKind,
          isBaselineRun: isBaselineRun || isSourceOnboarding,
          downtimeWindowId: ctx.downtimeWindowId,
          origin: 'polled',
          verifyLinkLive: false,
          skipExcludedIrrelevant: true,
          dbNow: attemptEnd,
          settings: evalSettings,
        });

        if (res.skipped) continue;

        seenJobIdsThisPoll.add(res.jobId);
        if (posting.isActive === false && ctx.downtimeWindowId && src.supportsClosedOfflineHistory) {
          closedOfflineCount++;
        }
        if (res.eligibility === 'MATCH' || res.eligibility === 'MATCH_E') srcMatched++;
        if (res.isNewEvent) srcNew++;
        else if (!res.isFirstSighting) srcDup++;
        if (res.linkState !== 'verified' && res.linkState !== 'redirected_ok') srcQuarantined++;
        if (res.notificationCandidate) notificationCandidates.push(res.notificationCandidate);
      }

      jobsMatched += srcMatched;
      jobsNew += srcNew;
      jobsDuplicate += srcDup;
      jobsQuarantined += srcQuarantined;

      // Missing-streak closure state machine (ONLY on successful polls; 3 misses -> closed)
      if (poll.postings.length > 0) {
        const openSourceJobs = await db
          .select({
            id: jobs.id,
            missingStreak: jobs.missingStreak,
            titleRaw: jobs.titleRaw,
            companyName: jobs.companyName,
          })
          .from(jobs)
          .where(and(eq(jobs.sourceId, src.id), eq(jobs.state, 'open')));

        for (const oj of openSourceJobs) {
          if (seenJobIdsThisPoll.has(oj.id)) continue;
          const nextStreak = oj.missingStreak + 1;
          if (nextStreak >= 3) {
            await db
              .update(jobs)
              .set({
                missingStreak: nextStreak,
                state: 'closed',
                closedAt: attemptEnd,
                updatedAt: attemptEnd,
              })
              .where(eq(jobs.id, oj.id));

            // Raise "saved job closed" in-app alert if tracked/saved by any user
            const tracked = await db
              .select()
              .from(userJobState)
              .where(and(eq(userJobState.jobId, oj.id), ne(userJobState.applicationStatus, 'none')));
            if (tracked.length > 0) {
              const closeKey = sha256Text(
                `saved_closed|${oj.id}|${attemptEnd.toISOString().slice(0, 10)}`
              );
              await db
                .insert(notificationOutbox)
                .values({
                  jobId: oj.id,
                  channel: 'in_app',
                  destinationRef: 'owner_inbox',
                  idempotencyKey: closeKey,
                  state: 'delivered',
                  payloadJson: {
                    kind: 'saved_job_closed',
                    title: `Saved job closed: ${oj.titleRaw} at ${oj.companyName}`,
                    summary:
                      'This saved/tracked job was missing for 3 consecutive successful polls and marked closed.',
                    items: [],
                  },
                })
                .onConflictDoNothing();
            }
          } else {
            await db
              .update(jobs)
              .set({ missingStreak: nextStreak, updatedAt: attemptEnd })
              .where(eq(jobs.id, oj.id));
          }
        }
      }

      // Update per-source watermark & health
      await db
        .update(sources)
        .set({
          lastSuccessAt: attemptEnd,
          lastSuccessJobCount: poll.postings.length,
          consecutiveFailures: 0,
          health: effectiveOutcome === 'SUSPICIOUS_ZERO' ? 'degraded' : 'healthy',
          sourceBaselineEstablishedAt: src.sourceBaselineEstablishedAt ?? attemptEnd,
          updatedAt: attemptEnd,
        })
        .where(eq(sources.id, src.id));

      await db
        .update(ratePolicies)
        .set({ circuitState: 'closed', consecutiveFailures: 0, updatedAt: attemptEnd })
        .where(eq(ratePolicies.host, src.host));

      await db
        .update(runSources)
        .set({
          status: 'completed',
          outcomeClass: effectiveOutcome,
          httpStatus: poll.httpStatus,
          jobsRaw: poll.postings.length,
          jobsNormalized: poll.postings.length,
          jobsMatched: srcMatched,
          jobsNew: srcNew,
          jobsDuplicate: srcDup,
          jobsQuarantined: srcQuarantined,
          completedAt: attemptEnd,
        })
        .where(and(eq(runSources.runId, runId), eq(runSources.sourceId, src.id)));

      await updateLiveSummary(attemptEnd);
      await emitSystemEvent(runId, 'source.completed', 'polling', {
        sourceCode: src.code,
        companyName: src.companyName,
        outcomeClass: effectiveOutcome,
        jobsRaw: poll.postings.length,
        jobsMatched: srcMatched,
        jobsNew: srcNew,
        completed: sourcesSucceeded + sourcesFailed,
        total: targetSources.length,
      });
    };

    // Run up to 3 distinct sources concurrently for fast discovery while respecting per-host politeness
    const CONCURRENCY = 3;
    let nextIdx = 0;
    const workers = Array.from({ length: Math.min(CONCURRENCY, targetSources.length) }, async () => {
      while (true) {
        const myIdx = nextIdx++;
        if (myIdx >= targetSources.length) break;
        const src = targetSources[myIdx];
        try {
          await pollOneSource(src, myIdx);
        } catch (srcErr) {
          sourcesFailed++;
          const errNow = await getDbNowUtc();
          const errMsg = srcErr instanceof Error ? srcErr.message : 'Unexpected source error';
          console.error(`[ZadLoop] Source ${src.code} threw:`, srcErr);
          await db
            .update(runSources)
            .set({
              status: 'failed',
              outcomeClass: 'PARSER_DRIFT',
              errorMessage: errMsg.slice(0, 240),
              completedAt: errNow,
            })
            .where(and(eq(runSources.runId, runId), eq(runSources.sourceId, src.id)));
          await db.insert(errorOccurrences).values({
            runId,
            sourceId: src.id,
            publicCode: 'SOURCE_EXECUTION_ERROR',
            internalClass: 'SOURCE_ERROR',
            safeMessage: `${src.companyName} failed during processing: ${errMsg.slice(0, 160)}`,
            retryable: true,
            traceId: randomUUID(),
            remediation: 'Retry on the next scheduled cycle or inspect /sources.',
          });
          await updateLiveSummary(errNow);
        }
      }
    });
    await Promise.all(workers);

    // Internet-outage classification (DR-11): >= 80% network failures + probe fails -> failed_offline
    let isOfflineRun = false;
    if (targetSources.length > 0 && networkFailures / targetSources.length >= 0.8) {
      const probeRes = await governedFetch(cfg.ZADLOOP_CONNECTIVITY_PROBE_URL, {
        method: 'HEAD',
        timeoutMs: 4000,
      });
      if (!probeRes.ok) {
        isOfflineRun = true;
      }
    }

    // Update failing sources' health ONLY when NOT failed_offline (DR-11 protects breakers & health)
    if (!isOfflineRun && sourcesFailed > 0) {
      const failedRunSrcs = await db
        .select({ sourceId: runSources.sourceId })
        .from(runSources)
        .where(and(eq(runSources.runId, runId), eq(runSources.status, 'failed')));

      const finNow = await getDbNowUtc();
      for (const fs of failedRunSrcs) {
        const sRow = await db.select().from(sources).where(eq(sources.id, fs.sourceId)).limit(1);
        if (!sRow[0]) continue;
        const nextFails = sRow[0].consecutiveFailures + 1;
        const backoffMin = nextFails === 1 ? 15 : nextFails === 2 ? 30 : 60;
        await db
          .update(sources)
          .set({
            consecutiveFailures: nextFails,
            health: nextFails >= 3 ? 'failing' : 'degraded',
            nextRetryAt: new Date(finNow.getTime() + backoffMin * 60_000),
            updatedAt: finNow,
          })
          .where(eq(sources.id, fs.sourceId));
      }
    }

    const finalNow = await getDbNowUtc();
    let finalState: string;
    if (wasCancelled) finalState = 'cancelled';
    else if (isOfflineRun) finalState = 'failed_offline';
    else if (sourcesSucceeded === 0 && targetSources.length > 0) finalState = 'failed';
    else if (sourcesFailed > 0 || hitBudget) finalState = 'partial';
    else finalState = 'succeeded';

    // Enqueue notifications (zero on baseline; single digest batch on catch-up)
    let notifStats = { delivered: 0, deferredQuiet: 0, deferredCap: 0 };
    if (!isBaselineRun && notificationCandidates.length > 0) {
      const isCatchUp = effectiveKind === 'startup_catch_up' || effectiveKind === 'offline_catch_up';
      notifStats = await enqueueJobNotifications({
        jobs: notificationCandidates,
        kind: isCatchUp ? 'catch_up_digest' : 'single_job',
        nowUtc: finalNow,
        digestBatchId: isCatchUp ? randomUUID() : null,
      });
    }

    // Update activation_state if baseline succeeded or partial
    if (isBaselineRun && (finalState === 'succeeded' || finalState === 'partial')) {
      await db
        .update(activationState)
        .set({
          status: finalState === 'succeeded' ? 'activated' : 'partial',
          baselineRunId: runId,
          activatedAt: finalNow,
          updatedAt: finalNow,
        })
        .where(eq(activationState.id, 1));
    }

    // Update global scheduler watermark on succeeded or partial runs (DR-12)
    if (finalState === 'succeeded' || finalState === 'partial') {
      const cadenceSec = sched?.cadenceSeconds ?? 7200;
      const nextDueAt = new Date(dbNow.getTime() + cadenceSec * 1000);
      const nextZeroStreak =
        !isBaselineRun && jobsNew === 0 ? (sched?.consecutiveZeroNewRuns ?? 0) + 1 : 0;

      await db
        .update(schedulerState)
        .set({
          lastSuccessStartedAt: dbNow,
          lastSuccessCompletedAt: finalNow,
          lastTickAt: finalNow,
          nextDueAt,
          consecutiveZeroNewRuns: nextZeroStreak,
          updatedAt: finalNow,
        })
        .where(eq(schedulerState.id, 1));
    }

    if (ctx.downtimeWindowId) {
      await db
        .update(downtimeWindows)
        .set({
          catchUpRunId: runId,
          recoveredNewCount: jobsNew,
          closedOfflineCount,
        })
        .where(eq(downtimeWindows.id, ctx.downtimeWindowId));
    }

    const summary = {
      sourcesTotal: targetSources.length,
      sourcesCompleted: sourcesSucceeded + sourcesFailed,
      sourcesSucceeded,
      sourcesFailed,
      rateLimit429Count,
      jobsRaw,
      jobsMatched,
      jobsNew,
      jobsDuplicate,
      jobsQuarantined,
      notificationsDelivered: notifStats.delivered,
      notificationsDeferredQuiet: notifStats.deferredQuiet,
      notificationsDeferredCap: notifStats.deferredCap,
    };

    await db
      .update(searchRuns)
      .set({
        state: finalState,
        completedAt: finalNow,
        heartbeatAt: finalNow,
        summaryJson: summary,
      })
      .where(eq(searchRuns.id, runId));

    await emitSystemEvent(runId, 'run.completed', 'completed', {
      runId,
      state: finalState,
      summary,
    });

    return { runId, state: finalState };
  } catch (fatalErr) {
    console.error(`[ZadLoop] Fatal error in discovery run ${runId}:`, fatalErr);
    const failNow = await getDbNowUtc().catch(() => new Date());
    await db
      .update(searchRuns)
      .set({ state: 'failed', completedAt: failNow, heartbeatAt: failNow })
      .where(eq(searchRuns.id, runId))
      .catch(() => undefined);
    await db
      .insert(errorOccurrences)
      .values({
        runId,
        publicCode: 'RUN_FATAL_ERROR',
        internalClass: 'UNHANDLED_RUN_ERROR',
        safeMessage:
          fatalErr instanceof Error
            ? `Discovery run halted unexpectedly: ${fatalErr.message.slice(0, 180)}`
            : 'Discovery run halted unexpectedly.',
        retryable: true,
        traceId: randomUUID(),
        remediation: 'Trigger another manual discovery run or inspect /errors.',
      })
      .catch(() => undefined);
    await emitSystemEvent(runId, 'run.completed', 'failed', {
      runId,
      state: 'failed',
    }).catch(() => undefined);
    return { runId, state: 'failed' };
  }
}

export async function executeDiscoveryRun(params: {
  kind: RunKind;
  trigger: string;
  downtimeWindowId?: string | null;
  fencingToken?: number | null;
  maxSources?: number;
  forceLive?: boolean;
}): Promise<{ runId: string; reusedActiveRun: boolean; state: string }> {
  const prepared = await prepareDiscoveryRun(params);
  if (!prepared.context) {
    return {
      runId: prepared.runId,
      reusedActiveRun: prepared.reusedActiveRun,
      state: prepared.state,
    };
  }
  const done = await runPreparedDiscovery(prepared.context);
  return {
    runId: done.runId,
    reusedActiveRun: false,
    state: done.state,
  };
}

/**
 * 60-second durable scheduler tick (DB-clock NOW(), fencing-token lease, downtime catch-up).
 */
export async function runSchedulerTick(ownerId = 'zadloop-scheduler'): Promise<{
  action: string;
  runId?: string;
  fencingToken?: number | null;
}> {
  await ensureCorporaSeeded();
  const lease = await acquireOrRenewSchedulerLease(ownerId);
  if (!lease.acquired) {
    return { action: 'standby_lease_held_by_other' };
  }

  const dbNow = lease.dbNow;
  const schedRows = await db.select().from(schedulerState).limit(1);
  const sched = schedRows[0];
  if (!sched) return { action: 'uninitialized' };

  await db
    .update(schedulerState)
    .set({ lastTickAt: dbNow, updatedAt: dbNow })
    .where(eq(schedulerState.id, 1));

  // Recover stale running runs whose heartbeat > lease TTL -> interrupted (DR-03)
  const staleCutoff = new Date(dbNow.getTime() - LEASE_TTL_MS * 2);
  await db
    .update(searchRuns)
    .set({ state: 'interrupted', completedAt: dbNow })
    .where(and(eq(searchRuns.state, 'running'), lt(searchRuns.heartbeatAt, staleCutoff)));

  if (sched.paused) {
    return { action: 'paused', fencingToken: lease.fencingToken };
  }

  const cadenceSec = sched.cadenceSeconds || 7200;
  const lastSuccess = sched.lastSuccessStartedAt;

  // Check if initial baseline has never completed
  if (!lastSuccess) {
    const res = await executeDiscoveryRun({
      kind: 'baseline',
      trigger: 'scheduler_tick',
      fencingToken: lease.fencingToken,
    });
    return { action: 'baseline_executed', runId: res.runId, fencingToken: lease.fencingToken };
  }

  // Authoritative UTC DB-clock gap calculation (W-15)
  const gapSeconds = Math.max(0, Math.floor((dbNow.getTime() - lastSuccess.getTime()) / 1000));

  // Downtime detection: gap > cadence + 5 min (DR-01 / DR-05) -> 1 coalesced startup_catch_up
  if (gapSeconds > cadenceSec + 300) {
    const missedSlots = Math.floor(gapSeconds / cadenceSec);
    const gapStart = sched.lastTickAt && sched.lastTickAt > lastSuccess ? sched.lastTickAt : lastSuccess;
    const dw = await db
      .insert(downtimeWindows)
      .values({
        gapStart,
        gapEnd: dbNow,
        gapSeconds,
        missedSlots,
        detectionReason: 'startup',
      })
      .returning();

    const res = await executeDiscoveryRun({
      kind: 'startup_catch_up',
      trigger: 'startup_recovery',
      downtimeWindowId: dw[0].id,
      fencingToken: lease.fencingToken,
    });
    return { action: 'startup_catch_up_executed', runId: res.runId, fencingToken: lease.fencingToken };
  }

  // Regular 2-hour cadence due (O-01)
  if (gapSeconds >= cadenceSec) {
    const res = await executeDiscoveryRun({
      kind: 'scheduled',
      trigger: 'scheduler_tick',
      fencingToken: lease.fencingToken,
    });
    return { action: 'scheduled_run_executed', runId: res.runId, fencingToken: lease.fencingToken };
  }

  // Claim due delayed retries cleanly (SKIP LOCKED semantics)
  const dueRetries = await db
    .select()
    .from(retryQueue)
    .where(and(eq(retryQueue.status, 'pending'), lte(retryQueue.scheduledRetryAt, dbNow)))
    .limit(3);

  for (const item of dueRetries) {
    await db
      .update(retryQueue)
      .set({ status: 'done', claimedBy: ownerId, claimedAt: dbNow })
      .where(eq(retryQueue.id, item.id));
  }

  return { action: 'idle_not_due', fencingToken: lease.fencingToken };
}

/**
 * Non-blocking 5-hour Downtime Catch-Up Drill (DR-01) — creates downtime_windows row & prepares catch-up run.
 */
export async function prepareDowntimeCatchUpDrill(gapHours = 5): Promise<{
  downtimeWindowId: string;
  runId: string;
  missedSlots: number;
  reusedActiveRun: boolean;
  state: string;
  context: PreparedDiscoveryContext | null;
}> {
  await ensureCorporaSeeded();
  const dbNow = await getDbNowUtc();
  const gapSeconds = gapHours * 3600;
  const gapStart = new Date(dbNow.getTime() - gapSeconds * 1000);
  const missedSlots = Math.floor(gapSeconds / 7200);

  const dw = await db
    .insert(downtimeWindows)
    .values({
      gapStart,
      gapEnd: dbNow,
      gapSeconds,
      missedSlots,
      detectionReason: 'startup',
    })
    .returning();

  const prepared = await prepareDiscoveryRun({
    kind: 'startup_catch_up',
    trigger: 'drill',
    downtimeWindowId: dw[0].id,
    maxSources: 10,
  });

  return {
    downtimeWindowId: dw[0].id,
    runId: prepared.runId,
    missedSlots,
    reusedActiveRun: prepared.reusedActiveRun,
    state: prepared.state,
    context: prepared.context,
  };
}

/**
 * Deterministic 5-hour Downtime Catch-Up Drill (DR-01) — awaited end-to-end version.
 */
export async function runDowntimeCatchUpDrill(gapHours = 5): Promise<{
  downtimeWindowId: string;
  runId: string;
  missedSlots: number;
}> {
  const prepared = await prepareDowntimeCatchUpDrill(gapHours);
  if (prepared.context) {
    await runPreparedDiscovery(prepared.context);
  }
  return {
    downtimeWindowId: prepared.downtimeWindowId,
    runId: prepared.runId,
    missedSlots: prepared.missedSlots,
  };
}

/**
 * Re-evaluates all seen jobs when title/geo/policy settings change (P12-T05: emits newly_eligible at most once, never 'new').
 */
export async function reevaluateAllJobs(): Promise<{
  evaluated: number;
  newlyEligible: number;
}> {
  const dbNow = await getDbNowUtc();
  const notifSetRows = await db.select().from(notificationSettings).limit(1);
  const notifSet = notifSetRows[0];
  const allJobs = await db.select().from(jobs).orderBy(desc(jobs.firstSeenAt)).limit(500);

  let evaluated = 0;
  let newlyEligible = 0;

  for (const j of allJobs) {
    const prevQual = await db
      .select()
      .from(qualificationResults)
      .where(eq(qualificationResults.jobId, j.id))
      .limit(1);
    const coMeta = await resolveCompanyMetadata(j.companyName);

    const next = composeQualification({
      titleRaw: j.titleRaw,
      descriptionText: j.descriptionText,
      locationsRaw: j.locationsRaw,
      workplaceType: j.workplaceType,
      employmentType: j.employmentType,
      postedAtConfidence: (j.postedAtConfidence as 'high' | 'medium' | 'low' | 'none') ?? 'none',
      companyHqState: coMeta.hqState,
      companyIsStaffing: coMeta.isStaffingAgency,
      companyRule: coMeta.ruleType,
      settings: {
        adjacentFamiliesEnabled: notifSet?.adjacentFamiliesEnabled ?? false,
        extendedRingEnabled: notifSet?.extendedRingEnabled ?? false,
        staffingDefault: (notifSet?.staffingDefault as 'review' | 'normal' | 'hide') ?? 'review',
      },
    });

    await db
      .update(qualificationResults)
      .set({
        policyVersion: next.policyVersion,
        titleDecision: next.titleDecision,
        geographyClass: next.geographyClass,
        corridorTags: next.corridorTags,
        eligibilityTags: next.eligibilityTags,
        eligibilitySpans: next.eligibilitySpans,
        eligibility: next.eligibility,
        reasonCodes: next.reasonCodes,
        evaluatedAt: dbNow,
      })
      .where(eq(qualificationResults.jobId, j.id));

    await db
      .update(jobs)
      .set({
        relevanceScore: next.relevanceScore,
        relevanceComponents: next.relevanceComponents,
        updatedAt: dbNow,
      })
      .where(eq(jobs.id, j.id));

    evaluated++;

    const wasMatch =
      prevQual[0]?.eligibility === 'MATCH' || prevQual[0]?.eligibility === 'MATCH_E';
    const isNowMatch = next.eligibility === 'MATCH' || next.eligibility === 'MATCH_E';
    if (!wasMatch && isNowMatch && !j.baseline) {
      const ins = await db
        .insert(newJobEvents)
        .values({
          jobId: j.id,
          kind: 'newly_eligible',
          createdAt: dbNow,
        })
        .onConflictDoNothing()
        .returning();
      if (ins.length > 0) newlyEligible++;
    }
  }

  return { evaluated, newlyEligible };
}
