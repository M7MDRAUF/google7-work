import {
  bigint,
  bigserial,
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  real,
  serial,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

// 1. Users (Firebase Auth UID as primary linkage)
export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

// 2. Complete Career-Site URL Registry (100% accounting, INV-10, W-09, W-10, W-18)
export const sources = pgTable(
  'sources',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    code: text('code').notNull().unique(),
    origin: text('origin').notNull(), // owner | v2 | v3 | seattle_anchor | custom
    companyName: text('company_name').notNull(),
    rawUrl: text('raw_url').notNull(),
    host: text('host').notNull(),
    atsFamily: text('ats_family').notNull(), // greenhouse | lever | ashby | smartrecruiters | workday | oracle | eightfold | usajobs | simplify | jsonld | amazon | google | meta | apple | html_structured | manual
    tenant: text('tenant'),
    endpointTemplate: text('endpoint_template'),
    accessMethod: text('access_method').notNull(), // api | feed | jsonld | html | manual
    credentialRequired: text('credential_required'), // e.g., USAJOBS_API_KEY
    disposition: text('disposition').notNull(), // enabled | manual | disabled | pending_probe | pending_key | duplicate | typo | family | generic
    dispositionReason: text('disposition_reason').notNull(),
    duplicateOfCode: text('duplicate_of_code'),
    robotsState: text('robots_state').notNull().default('unchecked'), // allowed | disallowed | unreachable | unchecked
    robotsCheckedAt: timestamp('robots_checked_at', { withTimezone: true }),
    robotsSha256: text('robots_sha256'),
    tosState: text('tos_state').notNull().default('reviewed_public_no_login'), // reviewed_public_no_login | restricted_manual | changed_pause | unchecked
    tosCheckedAt: timestamp('tos_checked_at', { withTimezone: true }),
    tosSha256: text('tos_sha256'),
    tosNotes: text('tos_notes'),
    supportsClosedOfflineHistory: boolean('supports_closed_offline_history').notNull().default(false),
    htmlSelectorConfig: jsonb('html_selector_config'),
    health: text('health').notNull().default('healthy'), // healthy | degraded | failing | paused
    consecutiveFailures: integer('consecutive_failures').notNull().default(0),
    lastSuccessAt: timestamp('last_success_at', { withTimezone: true }),
    lastSuccessJobCount: integer('last_success_job_count').notNull().default(0),
    nextRetryAt: timestamp('next_retry_at', { withTimezone: true }),
    nextProbeAt: timestamp('next_probe_at', { withTimezone: true }),
    sourceBaselineEstablishedAt: timestamp('source_baseline_established_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('idx_sources_disposition').on(t.disposition),
    index('idx_sources_host').on(t.host),
    index('idx_sources_family').on(t.atsFamily),
  ]
);

// 3. Source Suggestions Queue (never auto-enabled, INV-13)
export const sourceSuggestions = pgTable('source_suggestions', {
  id: uuid('id').defaultRandom().primaryKey(),
  companyName: text('company_name').notNull(),
  suggestedUrl: text('suggested_url').notNull(),
  host: text('host').notNull(),
  detectedFamily: text('detected_family'),
  status: text('status').notNull().default('pending'), // pending | approved | rejected
  rationale: text('rationale'),
  decidedBy: text('decided_by'),
  decidedAt: timestamp('decided_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

// 4. Job Title Catalogue & Data-Only Search Expressions (O-07)
export const titleVariants = pgTable(
  'title_variants',
  {
    id: serial('id').primaryKey(),
    code: text('code').notNull().unique(),
    sourceOrigin: text('source_origin').notNull(), // owner | v2 | v3 | custom
    family: text('family').notNull(), // F01_SWE | F02_NEW_GRAD | F03_INTERN | F04_LEVEL_II | F05_SYSTEMS_CLOUD | F06_DATA_ML_ENG | F07_SECURITY | F08_QA_SDET | F09_ADJACENT | F10_SEARCH_EXPR
    titleText: text('title_text').notNull(),
    titleNormalized: text('title_normalized').notNull(),
    expectedDecision: text('expected_decision').notNull(), // MATCH | MATCH_E | REVIEW | INTERN | ADJ | EXCLUDE | DATA_ONLY
    isSearchExpressionOnly: boolean('is_search_expression_only').notNull().default(false),
    disposition: text('disposition').notNull().default('active'), // active | duplicate | disabled | data_only
    duplicateOfCode: text('duplicate_of_code'),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('idx_title_variants_norm').on(t.titleNormalized),
    index('idx_title_variants_family').on(t.family),
  ]
);

// 5. Versioned Sound Transit GTFS Stations, Cities, CDPs & Corridors (O-08, W-11, W-12)
export const geoPlaces = pgTable(
  'geo_places',
  {
    id: serial('id').primaryKey(),
    code: text('code').notNull().unique(),
    name: text('name').notNull(),
    nameNorm: text('name_norm').notNull(),
    county: text('county').notNull(), // King | Snohomish | Pierce | Kitsap | Extended
    placeKind: text('place_kind').notNull(), // city | station_1_line | station_2_line | station_t_line | station_sounder | corridor | cdp | neighborhood | extended_ring
    geoClass: text('geo_class').notNull(), // EXACT_CITY | TRANSIT_CORRIDOR | NEAR_CITY | HYBRID_REGION | OUTSIDE_REGION
    corridorTag: text('corridor_tag'),
    status: text('status').notNull().default('active'), // active | future | closed
    ferryRequired: boolean('ferry_required').notNull().default(false),
    extendedRing: boolean('extended_ring').notNull().default(false),
    sourceRef: text('source_ref').notNull(),
    asOfDate: text('as_of_date').notNull(), // YYYY-MM-DD
    verified: boolean('verified').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('idx_geo_places_norm').on(t.nameNorm),
    index('idx_geo_places_county').on(t.county),
  ]
);

export const geoAliases = pgTable(
  'geo_aliases',
  {
    id: serial('id').primaryKey(),
    aliasText: text('alias_text').notNull(),
    aliasNorm: text('alias_norm').notNull().unique(),
    placeCode: text('place_code').notNull(),
    parentCity: text('parent_city').notNull(),
    sourceRef: text('source_ref').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('idx_geo_aliases_place').on(t.placeCode)]
);

// 6. Company Normalization & Allow/Block/Watch Rules (INV-11)
export const companies = pgTable('companies', {
  id: uuid('id').defaultRandom().primaryKey(),
  canonicalName: text('canonical_name').notNull(),
  canonicalNorm: text('canonical_norm').notNull().unique(),
  hqState: text('hq_state'), // e.g. WA, CA, NY
  hqCity: text('hq_city'),
  isStaffingAgency: boolean('is_staffing_agency').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const companyAliases = pgTable('company_aliases', {
  id: serial('id').primaryKey(),
  companyId: uuid('company_id')
    .references(() => companies.id, { onDelete: 'cascade' })
    .notNull(),
  aliasNorm: text('alias_norm').notNull().unique(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const companyRules = pgTable('company_rules', {
  id: serial('id').primaryKey(),
  companyId: uuid('company_id')
    .references(() => companies.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  ruleType: text('rule_type').notNull(), // block | allow | watch
  notifyReviewJobs: boolean('notify_review_jobs').notNull().default(false),
  reason: text('reason'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

// 7. Per-Host Rate Policies & Circuit Breakers (RL-03..RL-05)
export const ratePolicies = pgTable('rate_policies', {
  id: serial('id').primaryKey(),
  host: text('host').notNull().unique(),
  maxConcurrency: integer('max_concurrency').notNull().default(2),
  minIntervalMs: integer('min_interval_ms').notNull().default(2500),
  burst: integer('burst').notNull().default(2),
  retryBudget: integer('retry_budget').notNull().default(3),
  circuitOpenAfter: integer('circuit_open_after').notNull().default(5),
  circuitHalfOpenAfterMs: integer('circuit_half_open_after_ms').notNull().default(1800000),
  circuitState: text('circuit_state').notNull().default('closed'), // closed | open | half_open
  consecutiveFailures: integer('consecutive_failures').notNull().default(0),
  circuitOpenedAt: timestamp('circuit_opened_at', { withTimezone: true }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

// 8. Durable Scheduler State, Pool-Safe Fencing Leases & Downtime Windows (O-01, O-03, W-15, W-17)
export const schedulerState = pgTable('scheduler_state', {
  id: integer('id').primaryKey().default(1),
  cadenceSeconds: integer('cadence_seconds').notNull().default(7200),
  maxRunDurationSeconds: integer('max_run_duration_seconds').notNull().default(5400),
  paused: boolean('paused').notNull().default(false),
  pauseReason: text('pause_reason'),
  lastSuccessStartedAt: timestamp('last_success_started_at', { withTimezone: true }),
  lastSuccessCompletedAt: timestamp('last_success_completed_at', { withTimezone: true }),
  lastTickAt: timestamp('last_tick_at', { withTimezone: true }),
  nextDueAt: timestamp('next_due_at', { withTimezone: true }),
  consecutiveZeroNewRuns: integer('consecutive_zero_new_runs').notNull().default(0),
  policyVersion: text('policy_version').notNull().default('v3.1.0-det'),
  corpusSha256: text('corpus_sha256'),
  migrationVersion: text('migration_version').notNull().default('0001_zadloop_v3_1'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const schedulerLeases = pgTable('scheduler_leases', {
  leaseName: text('lease_name').primaryKey(),
  ownerId: text('owner_id').notNull(),
  fencingToken: bigint('fencing_token', { mode: 'number' }).notNull().default(1),
  heartbeatAt: timestamp('heartbeat_at', { withTimezone: true }).notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const downtimeWindows = pgTable('downtime_windows', {
  id: uuid('id').defaultRandom().primaryKey(),
  gapStart: timestamp('gap_start', { withTimezone: true }).notNull(),
  gapEnd: timestamp('gap_end', { withTimezone: true }).notNull(),
  gapSeconds: integer('gap_seconds').notNull(),
  missedSlots: integer('missed_slots').notNull(),
  detectionReason: text('detection_reason').notNull(), // startup | wake | offline | lease_recovery
  catchUpRunId: uuid('catch_up_run_id'),
  recoveredNewCount: integer('recovered_new_count').notNull().default(0),
  closedOfflineCount: integer('closed_offline_count').notNull().default(0),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

// 9. Search Runs, Per-Source Progress, Attempts, 429s, Retries, Errors & Persisted SSE Events
export const searchRuns = pgTable(
  'search_runs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    kind: text('kind').notNull(), // scheduled | startup_catch_up | offline_catch_up | manual | baseline | source_onboarding
    trigger: text('trigger').notNull(), // scheduler_tick | user_manual | startup_recovery | offline_recovery | drill
    state: text('state').notNull(), // queued | running | succeeded | partial | failed | failed_offline | interrupted | cancelled
    scheduledFor: timestamp('scheduled_for', { withTimezone: true }).notNull(),
    startedAt: timestamp('started_at', { withTimezone: true }),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    heartbeatAt: timestamp('heartbeat_at', { withTimezone: true }),
    cancelRequestedAt: timestamp('cancel_requested_at', { withTimezone: true }),
    fencingToken: bigint('fencing_token', { mode: 'number' }),
    downtimeWindowId: uuid('downtime_window_id').references(() => downtimeWindows.id),
    preflightStatus: text('preflight_status').notNull().default('passed'), // passed | failed
    preflightDetails: jsonb('preflight_details'),
    policyVersion: text('policy_version').notNull().default('v3.1.0-det'),
    summaryJson: jsonb('summary_json'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('idx_search_runs_state').on(t.state),
    index('idx_search_runs_started').on(t.startedAt),
  ]
);

export const runSources = pgTable(
  'run_sources',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    runId: uuid('run_id')
      .references(() => searchRuns.id, { onDelete: 'cascade' })
      .notNull(),
    sourceId: uuid('source_id')
      .references(() => sources.id, { onDelete: 'cascade' })
      .notNull(),
    status: text('status').notNull(), // queued | active | completed | failed | timed_out_budget | cancelled
    outcomeClass: text('outcome_class'),
    httpStatus: integer('http_status'),
    jobsRaw: integer('jobs_raw').notNull().default(0),
    jobsNormalized: integer('jobs_normalized').notNull().default(0),
    jobsMatched: integer('jobs_matched').notNull().default(0),
    jobsNew: integer('jobs_new').notNull().default(0),
    jobsDuplicate: integer('jobs_duplicate').notNull().default(0),
    jobsQuarantined: integer('jobs_quarantined').notNull().default(0),
    errorMessage: text('error_message'),
    startedAt: timestamp('started_at', { withTimezone: true }),
    completedAt: timestamp('completed_at', { withTimezone: true }),
  },
  (t) => [index('idx_run_sources_run').on(t.runId)]
);

export const sourceAttempts = pgTable(
  'source_attempts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    runId: uuid('run_id').references(() => searchRuns.id, { onDelete: 'cascade' }),
    sourceId: uuid('source_id').references(() => sources.id, { onDelete: 'cascade' }),
    host: text('host').notNull(),
    urlRedacted: text('url_redacted').notNull(),
    attemptNo: integer('attempt_no').notNull().default(1),
    httpStatus: integer('http_status'),
    outcomeClass: text('outcome_class').notNull(),
    retryable: boolean('retryable').notNull().default(false),
    durationMs: integer('duration_ms').notNull().default(0),
    bytesAfterDecompression: integer('bytes_after_decompression').notNull().default(0),
    startedAt: timestamp('started_at', { withTimezone: true }).defaultNow().notNull(),
    endedAt: timestamp('ended_at', { withTimezone: true }),
  },
  (t) => [index('idx_source_attempts_host').on(t.host)]
);

export const rateLimitEvents = pgTable(
  'rate_limit_events',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    attemptId: uuid('attempt_id').references(() => sourceAttempts.id, { onDelete: 'set null' }),
    runId: uuid('run_id').references(() => searchRuns.id, { onDelete: 'set null' }),
    sourceId: uuid('source_id').references(() => sources.id, { onDelete: 'set null' }),
    host: text('host').notNull(),
    urlRedacted: text('url_redacted').notNull(),
    httpStatus: integer('http_status').notNull(),
    retryAfterRaw: text('retry_after_raw'),
    retryAfterKind: text('retry_after_kind').notNull(), // seconds | http_date | absent | invalid
    retryAfterMs: integer('retry_after_ms'),
    policyFloorMs: integer('policy_floor_ms').notNull(),
    computedDelayMs: integer('computed_delay_ms').notNull(),
    jitterMs: integer('jitter_ms').notNull().default(0),
    scheduledRetryAt: timestamp('scheduled_retry_at', { withTimezone: true }),
    attemptNo: integer('attempt_no').notNull().default(1),
    terminalDisposition: text('terminal_disposition').notNull(), // retry_scheduled | retry_budget_exhausted | circuit_open
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('idx_rate_limit_events_host').on(t.host),
    index('idx_rate_limit_events_created').on(t.createdAt),
  ]
);

export const retryQueue = pgTable(
  'retry_queue',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    runId: uuid('run_id').references(() => searchRuns.id, { onDelete: 'cascade' }),
    sourceId: uuid('source_id')
      .references(() => sources.id, { onDelete: 'cascade' })
      .notNull(),
    host: text('host').notNull(),
    url: text('url').notNull(),
    attemptNo: integer('attempt_no').notNull(),
    scheduledRetryAt: timestamp('scheduled_retry_at', { withTimezone: true }).notNull(),
    status: text('status').notNull().default('pending'), // pending | claimed | done | exhausted
    claimedBy: text('claimed_by'),
    claimedAt: timestamp('claimed_at', { withTimezone: true }),
    lastError: text('last_error'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('idx_retry_queue_due').on(t.status, t.scheduledRetryAt)]
);

export const errorOccurrences = pgTable(
  'error_occurrences',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    runId: uuid('run_id').references(() => searchRuns.id, { onDelete: 'set null' }),
    sourceId: uuid('source_id').references(() => sources.id, { onDelete: 'set null' }),
    attemptId: uuid('attempt_id').references(() => sourceAttempts.id, { onDelete: 'set null' }),
    publicCode: text('public_code').notNull(),
    internalClass: text('internal_class').notNull(),
    safeMessage: text('safe_message').notNull(),
    retryable: boolean('retryable').notNull().default(false),
    retryAt: timestamp('retry_at', { withTimezone: true }),
    traceId: text('trace_id').notNull(),
    evidenceId: text('evidence_id'),
    remediation: text('remediation'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('idx_error_occurrences_created').on(t.createdAt)]
);

export const systemEvents = pgTable(
  'system_events',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    runId: uuid('run_id').references(() => searchRuns.id, { onDelete: 'cascade' }),
    eventType: text('event_type').notNull(),
    stage: text('stage').notNull(),
    payloadJson: jsonb('payload_json').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('idx_system_events_run_id').on(t.runId, t.id)]
);

// 10. Silent Activation Baseline State (INV-03, O-09)
export const activationState = pgTable('activation_state', {
  id: integer('id').primaryKey().default(1),
  status: text('status').notNull().default('uninitialized'), // uninitialized | running | partial | activated
  baselineRunId: uuid('baseline_run_id').references(() => searchRuns.id),
  activatedAt: timestamp('activated_at', { withTimezone: true }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

// 11. Jobs, Identity Keys, Published Facts & Derived Qualification (INV-01, INV-08, INV-09, INV-11, INV-12)
export const jobs = pgTable(
  'jobs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    identityKey: text('identity_key').notNull().unique(),
    sourceId: uuid('source_id').references(() => sources.id, { onDelete: 'set null' }),
    sourceHost: text('source_host').notNull(),
    companyId: uuid('company_id').references(() => companies.id, { onDelete: 'set null' }),
    companyName: text('company_name').notNull(),
    titleRaw: text('title_raw').notNull(),
    titleNormalized: text('title_normalized').notNull(),
    locationsRaw: jsonb('locations_raw').$type<string[]>().notNull().default([]),
    workplaceType: text('workplace_type').notNull().default('unknown'), // onsite | hybrid | remote | unknown
    employmentType: text('employment_type').notNull().default('unknown'), // full_time | part_time | contract | contract_to_hire | temporary | seasonal | internship | unknown
    descriptionText: text('description_text').notNull().default(''),
    descriptionSha256: text('description_sha256').notNull(),
    simhash: text('simhash'),
    postedAt: timestamp('posted_at', { withTimezone: true }),
    postedAtRaw: text('posted_at_raw'),
    postedAtSource: text('posted_at_source'),
    postedAtConfidence: text('posted_at_confidence'), // high | medium | low | none
    closingAt: timestamp('closing_at', { withTimezone: true }),
    compensationMin: integer('compensation_min'),
    compensationMax: integer('compensation_max'),
    compensationCurrency: text('compensation_currency'),
    compensationPeriod: text('compensation_period'), // hour | day | week | month | year
    compensationRaw: text('compensation_raw'),
    compensationSource: text('compensation_source'),
    payRangeMissing: boolean('pay_range_missing').notNull().default(false),
    nativeId: text('native_id'),
    requisitionId: text('requisition_id'),
    canonicalUrl: text('canonical_url').notNull(),
    detailUrl: text('detail_url').notNull(),
    applyUrl: text('apply_url'),
    linkState: text('link_state').notNull().default('verified'), // verified | redirected_ok | generic_page | expired | soft_404 | blocked | unsafe
    linkValidatedAt: timestamp('link_validated_at', { withTimezone: true }),
    linkFinalUrl: text('link_final_url'),
    linkRedirectChain: jsonb('link_redirect_chain').$type<string[]>().default([]),
    origin: text('origin').notNull().default('polled'), // polled | manual
    state: text('state').notNull().default('open'), // open | closed | reopened
    missingStreak: integer('missing_streak').notNull().default(0),
    closedAt: timestamp('closed_at', { withTimezone: true }),
    closedWhileOfflineWindowId: uuid('closed_while_offline_window_id').references(
      () => downtimeWindows.id
    ),
    repostOfJobId: uuid('repost_of_job_id'),
    repostConfidence: real('repost_confidence'),
    repostEvidence: text('repost_evidence'),
    staffingFlag: boolean('staffing_flag').notNull().default(false),
    staffingEvidence: text('staffing_evidence'),
    baseline: boolean('baseline').notNull().default(false),
    firstSeenAt: timestamp('first_seen_at', { withTimezone: true }).defaultNow().notNull(),
    firstSeenRunId: uuid('first_seen_run_id').references(() => searchRuns.id),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).defaultNow().notNull(),
    lastSeenRunId: uuid('last_seen_run_id').references(() => searchRuns.id),
    seenCount: integer('seen_count').notNull().default(1),
    relevanceScore: integer('relevance_score').notNull().default(0),
    relevanceComponents: jsonb('relevance_components').$type<Record<string, number>>().default({}),
    relevanceVersion: text('relevance_version').notNull().default('rel_v1'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('idx_jobs_first_seen').on(t.firstSeenAt),
    index('idx_jobs_posted_at').on(t.postedAt),
    index('idx_jobs_company_name').on(t.companyName),
    index('idx_jobs_state').on(t.state),
    index('idx_jobs_relevance').on(t.relevanceScore),
    index('idx_jobs_closing').on(t.closingAt),
  ]
);

export const jobIdentityKeys = pgTable(
  'job_identity_keys',
  {
    id: serial('id').primaryKey(),
    jobId: uuid('job_id')
      .references(() => jobs.id, { onDelete: 'cascade' })
      .notNull(),
    keyKind: text('key_kind').notNull(), // native | requisition | canonical_url | fingerprint_v1
    keyValue: text('key_value').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('uq_job_identity_keys_kind_value').on(t.keyKind, t.keyValue),
    index('idx_job_identity_keys_job').on(t.jobId),
  ]
);

// Source-published facts ONLY (INV-12)
export const jobObservations = pgTable(
  'job_observations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    jobId: uuid('job_id')
      .references(() => jobs.id, { onDelete: 'cascade' })
      .notNull(),
    runId: uuid('run_id').references(() => searchRuns.id, { onDelete: 'set null' }),
    sourceId: uuid('source_id').references(() => sources.id, { onDelete: 'set null' }),
    factsJson: jsonb('facts_json').notNull(),
    rawPayloadSha256: text('raw_payload_sha256').notNull(),
    rawRef: text('raw_ref').notNull(),
    observedAt: timestamp('observed_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('idx_job_observations_job').on(t.jobId)]
);

// Derived deterministic qualification & verbatim eligibility tags (INV-12, W-11, W-13)
export const qualificationResults = pgTable(
  'qualification_results',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    jobId: uuid('job_id')
      .references(() => jobs.id, { onDelete: 'cascade' })
      .notNull()
      .unique(),
    policyVersion: text('policy_version').notNull(),
    titleDecision: text('title_decision').notNull(),
    matchedVariantId: text('matched_variant_id'),
    matchedGrammarTokens: jsonb('matched_grammar_tokens').$type<string[]>().default([]),
    experienceMinYears: integer('experience_min_years'),
    experienceMaxYears: integer('experience_max_years'),
    experienceEvidence: text('experience_evidence'),
    geographyClass: text('geography_class').notNull(),
    corridorTags: jsonb('corridor_tags').$type<string[]>().default([]),
    derivedCorridorNote: text('derived_corridor_note'),
    multiLocation: boolean('multi_location').notNull().default(false),
    remoteNonWaHq: boolean('remote_non_wa_hq').notNull().default(false),
    ferryRequired: boolean('ferry_required').notNull().default(false),
    eligibilityTags: jsonb('eligibility_tags').$type<string[]>().notNull().default(['NOT_STATED']),
    eligibilitySpans: jsonb('eligibility_spans').$type<Record<string, string>>().default({}),
    eligibility: text('eligibility').notNull(), // MATCH | MATCH_E | REVIEW | INTERN | ADJ | EXCLUDE
    reasonCodes: jsonb('reason_codes').$type<string[]>().notNull().default([]),
    confidence: text('confidence').notNull().default('high'),
    evaluatedAt: timestamp('evaluated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('idx_qual_eligibility').on(t.eligibility),
    index('idx_qual_geo').on(t.geographyClass),
  ]
);

// Exactly-once New Job Events (INV-02, INV-03)
export const newJobEvents = pgTable(
  'new_job_events',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    jobId: uuid('job_id')
      .references(() => jobs.id, { onDelete: 'cascade' })
      .notNull()
      .unique(),
    runId: uuid('run_id').references(() => searchRuns.id, { onDelete: 'set null' }),
    kind: text('kind').notNull(), // new | catch_up_new | newly_eligible
    downtimeWindowId: uuid('downtime_window_id').references(() => downtimeWindows.id),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('idx_new_job_events_kind').on(t.kind, t.createdAt)]
);

// 12. User State, Application Tracker, Cursors, Manual Submissions, Recall Audits & Saved Views
export const userJobState = pgTable(
  'user_job_state',
  {
    id: serial('id').primaryKey(),
    userUid: text('user_uid').notNull(),
    jobId: uuid('job_id')
      .references(() => jobs.id, { onDelete: 'cascade' })
      .notNull(),
    viewedAt: timestamp('viewed_at', { withTimezone: true }),
    dismissedAt: timestamp('dismissed_at', { withTimezone: true }),
    savedAt: timestamp('saved_at', { withTimezone: true }),
    applicationStatus: text('application_status').notNull().default('none'),
    applicationStatusAt: timestamp('application_status_at', { withTimezone: true }),
    notes: text('notes'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex('uq_user_job_state_uid_job').on(t.userUid, t.jobId)]
);

export const applicationEvents = pgTable(
  'application_events',
  {
    id: serial('id').primaryKey(),
    userUid: text('user_uid').notNull(),
    jobId: uuid('job_id')
      .references(() => jobs.id, { onDelete: 'cascade' })
      .notNull(),
    fromStatus: text('from_status').notNull(),
    toStatus: text('to_status').notNull(),
    note: text('note'),
    at: timestamp('at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('idx_application_events_job').on(t.userUid, t.jobId)]
);

export const userCursors = pgTable('user_cursors', {
  userUid: text('user_uid').primaryKey(),
  lastAcknowledgedEventId: bigint('last_acknowledged_event_id', { mode: 'number' })
    .notNull()
    .default(0),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const manualSubmissions = pgTable('manual_submissions', {
  id: uuid('id').defaultRandom().primaryKey(),
  userUid: text('user_uid').notNull(),
  submittedUrl: text('submitted_url').notNull(),
  result: text('result').notNull(), // created | duplicate | unsupported | manual_only | failed
  jobId: uuid('job_id').references(() => jobs.id, { onDelete: 'set null' }),
  notes: text('notes'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

// Recall Audit Log (W-07: tracks whether manually found jobs were already caught by ZadLoop)
export const recallAudits = pgTable('recall_audits', {
  id: uuid('id').defaultRandom().primaryKey(),
  userUid: text('user_uid').notNull(),
  submissionId: uuid('submission_id').references(() => manualSubmissions.id, {
    onDelete: 'cascade',
  }),
  jobId: uuid('job_id').references(() => jobs.id, { onDelete: 'set null' }),
  submittedUrl: text('submitted_url').notNull(),
  alreadyFoundBySystem: boolean('already_found_by_system').notNull(),
  missReasonCode: text('miss_reason_code'), // NONE_ALREADY_FOUND | SOURCE_MANUAL_OR_DISABLED | SOURCE_NOT_IN_REGISTRY | TITLE_EXCLUDED | GEO_REJECTED | LINK_QUARANTINED | NOT_YET_POLLED
  missReasonDetail: text('miss_reason_detail').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const savedViews = pgTable(
  'saved_views',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userUid: text('user_uid').notNull(),
    name: text('name').notNull(),
    filterStateJson: jsonb('filter_state_json').notNull(),
    sortKey: text('sort_key').notNull().default('first_seen'),
    sortDir: text('sort_dir').notNull().default('desc'),
    isSystemDefault: boolean('is_system_default').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex('uq_saved_views_uid_name').on(t.userUid, t.name)]
);

// 13. Transactional Notifications Outbox, Rules, Settings, Watchdog, Audit & Evidence
export const notificationOutbox = pgTable(
  'notification_outbox',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    jobId: uuid('job_id').references(() => jobs.id, { onDelete: 'cascade' }),
    incidentId: uuid('incident_id'),
    channel: text('channel').notNull().default('in_app'),
    destinationRef: text('destination_ref').notNull().default('owner_inbox'),
    idempotencyKey: text('idempotency_key').notNull().unique(),
    state: text('state').notNull().default('delivered'), // pending | deferred_quiet | deferred_cap | sending | delivered | failed | suppressed
    digestBatchId: uuid('digest_batch_id'),
    payloadJson: jsonb('payload_json').notNull(),
    readAt: timestamp('read_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('idx_outbox_state').on(t.state, t.createdAt),
    index('idx_outbox_job').on(t.jobId),
  ]
);

export const notificationRules = pgTable('notification_rules', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull(),
  enabled: boolean('enabled').notNull().default(true),
  priority: integer('priority').notNull().default(100),
  matchJson: jsonb('match_json').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const notificationSettings = pgTable('notification_settings', {
  id: integer('id').primaryKey().default(1),
  channel: text('channel').notNull().default('in_app'),
  quietStartPt: text('quiet_start_pt').notNull().default('22:00'),
  quietEndPt: text('quiet_end_pt').notNull().default('07:00'),
  maxPerHour: integer('max_per_hour').notNull().default(10),
  maxPerDay: integer('max_per_day').notNull().default(50),
  notifyReopened: boolean('notify_reopened').notNull().default(false),
  notifyReposts: boolean('notify_reposts').notNull().default(false),
  notifyNewlyEligible: boolean('notify_newly_eligible').notNull().default(false),
  adjacentFamiliesEnabled: boolean('adjacent_families_enabled').notNull().default(false),
  extendedRingEnabled: boolean('extended_ring_enabled').notNull().default(false),
  staffingDefault: text('staffing_default').notNull().default('review'), // review | normal | hide
  closingSoonDays: integer('closing_soon_days').notNull().default(7),
  payPublishedOnly: boolean('pay_published_only').notNull().default(false),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const watchdogIncidents = pgTable('watchdog_incidents', {
  id: uuid('id').defaultRandom().primaryKey(),
  kind: text('kind').notNull(), // no_success_6h | heartbeat_stale_10m | all_sources_failed_2x | catch_up_missed | zero_new_recall_alert
  status: text('status').notNull().default('open'), // open | resolved
  openedAt: timestamp('opened_at', { withTimezone: true }).defaultNow().notNull(),
  lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).defaultNow().notNull(),
  closedAt: timestamp('closed_at', { withTimezone: true }),
  detailsJson: jsonb('details_json').notNull(),
  outboxId: uuid('outbox_id'),
});

export const settingsAudit = pgTable('settings_audit', {
  id: serial('id').primaryKey(),
  at: timestamp('at', { withTimezone: true }).defaultNow().notNull(),
  actor: text('actor').notNull(),
  settingKey: text('setting_key').notNull(),
  oldValue: jsonb('old_value'),
  newValue: jsonb('new_value'),
  reason: text('reason'),
});

export const evidenceItems = pgTable('evidence_items', {
  id: serial('id').primaryKey(),
  evidenceId: text('evidence_id').notNull().unique(),
  phase: text('phase').notNull(),
  taskId: text('task_id').notNull(),
  outcomeIds: jsonb('outcome_ids').$type<string[]>().notNull().default([]),
  invariantIds: jsonb('invariant_ids').$type<string[]>().notNull().default([]),
  status: text('status').notNull().default('pending'), // pending | verified | failed
  summary: text('summary').notNull(),
  sha256: text('sha256'),
  recordedAt: timestamp('recorded_at', { withTimezone: true }).defaultNow().notNull(),
});
