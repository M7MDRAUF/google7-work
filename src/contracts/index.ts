import { z } from 'zod';

export const EligibilityDecisionSchema = z.enum([
  'MATCH',
  'MATCH_E',
  'REVIEW',
  'INTERN',
  'ADJ',
  'EXCLUDE',
]);
export type EligibilityDecision = z.infer<typeof EligibilityDecisionSchema>;

export const GeographyClassSchema = z.enum([
  'EXACT_CITY',
  'TRANSIT_CORRIDOR',
  'NEAR_CITY',
  'HYBRID_REGION',
  'REMOTE_ELIGIBLE',
  'OUTSIDE_REGION',
  'UNKNOWN',
]);
export type GeographyClass = z.infer<typeof GeographyClassSchema>;

export const VerbatimEligibilityTagSchema = z.enum([
  'CITIZENSHIP_REQUIRED',
  'CLEARANCE_REQUIRED',
  'NO_SPONSORSHIP',
  'SPONSORSHIP_AVAILABLE',
  'NOT_STATED',
]);
export type VerbatimEligibilityTag = z.infer<typeof VerbatimEligibilityTagSchema>;

export const LinkStateSchema = z.enum([
  'verified',
  'redirected_ok',
  'generic_page',
  'expired',
  'soft_404',
  'blocked',
  'unsafe',
]);
export type LinkState = z.infer<typeof LinkStateSchema>;

export const SourceDispositionSchema = z.enum([
  'enabled',
  'manual',
  'disabled',
  'pending_probe',
  'pending_key',
  'duplicate',
  'typo',
  'family',
  'generic',
]);
export type SourceDisposition = z.infer<typeof SourceDispositionSchema>;

export const EmploymentTypeSchema = z.enum([
  'full_time',
  'part_time',
  'contract',
  'contract_to_hire',
  'temporary',
  'seasonal',
  'internship',
  'unknown',
]);
export type EmploymentType = z.infer<typeof EmploymentTypeSchema>;

export const ApplicationStatusSchema = z.enum([
  'none',
  'saved',
  'applied',
  'interviewing',
  'offer',
  'rejected',
  'withdrawn',
]);
export type ApplicationStatus = z.infer<typeof ApplicationStatusSchema>;

export const RunKindSchema = z.enum([
  'scheduled',
  'startup_catch_up',
  'offline_catch_up',
  'manual',
  'baseline',
  'source_onboarding',
]);
export type RunKind = z.infer<typeof RunKindSchema>;

export const RunStateSchema = z.enum([
  'queued',
  'running',
  'succeeded',
  'partial',
  'failed',
  'failed_offline',
  'interrupted',
  'cancelled',
]);
export type RunState = z.infer<typeof RunStateSchema>;

export const HttpOutcomeClassSchema = z.enum([
  'SUCCESS',
  'LEGITIMATE_ZERO',
  'SUSPICIOUS_ZERO',
  'EMPTY_200',
  'SOFT_404',
  'CLIENT_SHELL',
  'INVALID_SCHEMA',
  'PARSER_DRIFT',
  'CHALLENGE',
  'LOGIN_REQUIRED',
  'CONSENT_WALL',
  'ROBOTS_DISALLOWED',
  'TOS_RESTRICTED',
  'HTTP_304_NOT_MODIFIED',
  'HTTP_403',
  'HTTP_404',
  'HTTP_410',
  'HTTP_429',
  'HTTP_5XX',
  'TIMEOUT',
  'DNS_ERROR',
  'TLS_ERROR',
  'CONN_RESET',
  'OVERSIZED',
  'UNSAFE_REDIRECT',
  'DESTINATION_BLOCKED',
  'CANCELLED',
  'TIMED_OUT_BUDGET',
  'RETRY_BUDGET_EXHAUSTED',
]);
export type HttpOutcomeClass = z.infer<typeof HttpOutcomeClassSchema>;

export const JobFilterStateSchema = z.object({
  q: z.string().max(200).optional(),
  decision: z.array(EligibilityDecisionSchema).optional(),
  geoClass: z.array(GeographyClassSchema).optional(),
  corridor: z.string().max(80).optional(),
  eligibilityTag: z.array(VerbatimEligibilityTagSchema).optional(),
  employmentType: z.array(EmploymentTypeSchema).optional(),
  applicationStatus: z.array(ApplicationStatusSchema).optional(),
  companyRule: z.enum(['all', 'watched', 'allowed', 'blocked']).optional(),
  staffing: z.enum(['all', 'only', 'exclude']).optional(),
  payPublished: z.enum(['all', 'yes', 'no']).optional(),
  minAnnualPay: z.coerce.number().int().nonnegative().optional(),
  linkState: z.array(LinkStateSchema).optional(),
  sourceHost: z.string().max(120).optional(),
  postedWithinHours: z.coerce.number().int().positive().max(720).optional(),
  scope: z
    .enum(['all', 'new', 'baseline', 'review', 'internships', 'closing_soon', 'missed'])
    .optional(),
  sortKey: z
    .enum(['relevance', 'first_seen', 'posted_at', 'title', 'company'])
    .optional()
    .default('first_seen'),
  sortDir: z.enum(['asc', 'desc']).optional().default('desc'),
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).optional().default(30),
});
export type JobFilterState = z.infer<typeof JobFilterStateSchema>;

export const PublicErrorEnvelopeSchema = z.object({
  errorId: z.string(),
  code: z.string(),
  message: z.string(),
  retryable: z.boolean(),
  retryAt: z.string().nullable().optional(),
  traceId: z.string(),
  evidenceId: z.string().nullable().optional(),
  remediation: z.string().optional(),
});
export type PublicErrorEnvelope = z.infer<typeof PublicErrorEnvelopeSchema>;

export const NotificationPayloadSchema = z.object({
  kind: z.enum(['single_job', 'catch_up_digest', 'quiet_hours_digest', 'saved_job_closed', 'watchdog_incident']),
  title: z.string(),
  summary: z.string(),
  items: z.array(
    z.object({
      jobId: z.string().optional(),
      title: z.string(),
      company: z.string(),
      locationLabel: z.string(),
      geoClass: z.string(),
      postedAt: z.string().nullable(),
      postedAtConfidence: z.string().nullable(),
      firstSeenAt: z.string(),
      compensationLabel: z.string(),
      payRangeMissingWaNote: z.boolean(),
      eligibilityTags: z.array(VerbatimEligibilityTagSchema),
      officialUrl: z.string().nullable(),
      linkState: z.string(),
    })
  ),
});
export type NotificationPayload = z.infer<typeof NotificationPayloadSchema>;
