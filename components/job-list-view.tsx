'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Bookmark,
  ChevronDown,
  ChevronUp,
  Download,
  ExternalLink,
  EyeOff,
  Filter,
  RefreshCw,
  Search,
  ShieldCheck,
  ShieldOff,
} from 'lucide-react';
import { useAuth } from './providers';

export interface JobRecord {
  id: string;
  companyName: string;
  titleRaw: string;
  titleNormalized: string;
  locationsRaw: string[];
  workplaceType: string;
  employmentType: string;
  descriptionText: string;
  postedAt: string | null;
  postedAtRaw: string | null;
  postedAtConfidence: string | null;
  closingAt: string | null;
  compensationMin: number | null;
  compensationMax: number | null;
  compensationPeriod: string | null;
  compensationRaw: string | null;
  payRangeMissing: boolean;
  canonicalUrl: string;
  detailUrl: string;
  linkState: string;
  linkValidatedAt: string | null;
  linkFinalUrl: string | null;
  sourceHost: string;
  state: string;
  baseline: boolean;
  staffingFlag: boolean;
  staffingEvidence: string | null;
  repostOfJobId: string | null;
  repostConfidence: number | null;
  repostEvidence: string | null;
  firstSeenAt: string;
  relevanceScore: number;
  relevanceComponents: Record<string, number> | null;
  companyRuleType: string | null;
  qualification: {
    eligibility: string;
    titleDecision: string;
    matchedVariantId: string | null;
    geographyClass: string;
    corridorTags: string[];
    derivedCorridorNote: string | null;
    multiLocation: boolean;
    remoteNonWaHq: boolean;
    ferryRequired: boolean;
    eligibilityTags: string[];
    eligibilitySpans: Record<string, string>;
    reasonCodes: string[];
    experienceEvidence: string | null;
  } | null;
  newEvent: {
    id: number;
    kind: string;
    createdAt: string;
  } | null;
  userState: {
    applicationStatus: string;
    viewedAt: string | null;
    dismissedAt: string | null;
    savedAt: string | null;
    notes: string | null;
  };
}

function formatDateLabel(iso: string | null): string {
  if (!iso) return 'Date not published';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Date not published';
  return d.toLocaleString('en-US', {
    timeZone: 'America/Los_Angeles',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function formatPay(job: JobRecord): string {
  if (job.compensationRaw) return job.compensationRaw;
  if (job.compensationMin != null && job.compensationMax != null) {
    return `$${job.compensationMin.toLocaleString()}–$${job.compensationMax.toLocaleString()}/${job.compensationPeriod ?? 'yr'}`;
  }
  return job.payRangeMissing
    ? 'Pay not listed (WA posting note)'
    : 'Pay not published';
}

const DECISION_TEXT_COLORS: Record<string, string> = {
  MATCH: 'text-teal-700 dark:text-teal-400 font-semibold',
  MATCH_E: 'text-emerald-700 dark:text-emerald-400 font-semibold',
  REVIEW: 'text-amber-700 dark:text-amber-400 font-semibold',
  INTERN: 'text-sky-700 dark:text-sky-400 font-semibold',
  ADJ: 'text-slate-600 dark:text-slate-400 font-medium',
  EXCLUDE: 'text-red-700 dark:text-red-400 font-medium',
};

export function JobListView({
  scope,
  subtitle,
  defaultSortKey = 'first_seen',
}: {
  scope: 'all' | 'new' | 'baseline' | 'review' | 'internships' | 'closing_soon';
  subtitle: string;
  defaultSortKey?: 'relevance' | 'first_seen' | 'posted_at' | 'title' | 'company';
}) {
  const { authFetch } = useAuth();
  const [jobs, setJobs] = useState<JobRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  // Composable Filter State (incl. W-20 Posted <= 2h)
  const [q, setQ] = useState('');
  const [decision, setDecision] = useState('');
  const [geoClass, setGeoClass] = useState('');
  const [eligibilityTag, setEligibilityTag] = useState('');
  const [payPublished, setPayPublished] = useState<'all' | 'yes' | 'no'>('all');
  const [staffing, setStaffing] = useState<'all' | 'only' | 'exclude'>('all');
  const [posted2hOnly, setPosted2hOnly] = useState(false);
  const [sortKey, setSortKey] = useState(defaultSortKey);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  const fetchJobs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const sp = new URLSearchParams();
      if (scope !== 'all') sp.set('scope', scope);
      if (q.trim()) sp.set('q', q.trim());
      if (decision) sp.set('decision', decision);
      if (geoClass) sp.set('geoClass', geoClass);
      if (eligibilityTag) sp.set('eligibilityTag', eligibilityTag);
      if (payPublished !== 'all') sp.set('payPublished', payPublished);
      if (staffing !== 'all') sp.set('staffing', staffing);
      if (posted2hOnly) sp.set('postedWithinHours', '2');
      sp.set('sortKey', sortKey);
      sp.set('sortDir', sortDir);
      sp.set('limit', '60');

      const res = await authFetch(`/api/jobs?${sp.toString()}`);
      if (!res.ok) {
        throw new Error(`Request failed with HTTP ${res.status}`);
      }
      const data = (await res.json()) as { items: JobRecord[] };
      setJobs(data.items ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load jobs.');
    } finally {
      setLoading(false);
    }
  }, [authFetch, scope, q, decision, geoClass, eligibilityTag, payPublished, staffing, posted2hOnly, sortKey, sortDir]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void fetchJobs();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [fetchJobs]);

  const updateJobState = async (
    jobId: string,
    patch: { applicationStatus?: string; saved?: boolean; dismissed?: boolean }
  ) => {
    const res = await authFetch('/api/jobs', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jobId, ...patch }),
    });
    if (res.ok) {
      const data = (await res.json()) as { userState: JobRecord['userState'] };
      setJobs((prev) =>
        prev.map((j) => (j.id === jobId ? { ...j, userState: data.userState } : j))
      );
    }
  };

  const handleExport = async (format: 'csv' | 'json') => {
    const res = await authFetch(`/api/export?entity=jobs&format=${format}`);
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `zadloop-jobs.${format}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      <p className="text-sm text-slate-600 dark:text-slate-400">{subtitle}</p>

      {/* Composable Filter & Sort Bar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
        <div className="flex flex-col md:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search title, company, host, or description..."
              className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => setPosted2hOnly((v) => !v)}
              className={`px-3 py-2 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
                posted2hOnly
                  ? 'bg-teal-700 text-white border-teal-700 dark:bg-teal-500 dark:text-slate-950 dark:border-teal-500'
                  : 'bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              Posted ≤ 2h
            </button>

            <button
              type="button"
              onClick={() => void fetchJobs()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Refresh
            </button>

            <button
              type="button"
              onClick={() => void handleExport('csv')}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
          <select
            value={decision}
            onChange={(e) => setDecision(e.target.value)}
            aria-label="Filter by eligibility decision"
            className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200"
          >
            <option value="">All Decisions</option>
            <option value="MATCH">MATCH</option>
            <option value="MATCH_E">MATCH_E</option>
            <option value="REVIEW">REVIEW</option>
            <option value="INTERN">INTERN</option>
            <option value="ADJ">ADJ</option>
            <option value="EXCLUDE">EXCLUDE</option>
          </select>

          <select
            value={geoClass}
            onChange={(e) => setGeoClass(e.target.value)}
            aria-label="Filter by geography class"
            className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200"
          >
            <option value="">All Geography</option>
            <option value="EXACT_CITY">EXACT_CITY</option>
            <option value="TRANSIT_CORRIDOR">TRANSIT_CORRIDOR</option>
            <option value="NEAR_CITY">NEAR_CITY</option>
            <option value="HYBRID_REGION">HYBRID_REGION</option>
            <option value="REMOTE_ELIGIBLE">REMOTE_ELIGIBLE</option>
            <option value="UNKNOWN">UNKNOWN</option>
          </select>

          <select
            value={eligibilityTag}
            onChange={(e) => setEligibilityTag(e.target.value)}
            aria-label="Filter by verbatim eligibility tag"
            className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200"
          >
            <option value="">All Sponsorship/Auth Tags</option>
            <option value="NOT_STATED">NOT_STATED</option>
            <option value="SPONSORSHIP_AVAILABLE">SPONSORSHIP_AVAILABLE</option>
            <option value="NO_SPONSORSHIP">NO_SPONSORSHIP</option>
            <option value="CITIZENSHIP_REQUIRED">CITIZENSHIP_REQUIRED</option>
            <option value="CLEARANCE_REQUIRED">CLEARANCE_REQUIRED</option>
          </select>

          <select
            value={payPublished}
            onChange={(e) => setPayPublished(e.target.value as 'all' | 'yes' | 'no')}
            aria-label="Filter by published pay"
            className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200"
          >
            <option value="all">Pay: Any</option>
            <option value="yes">Pay: Published Only</option>
            <option value="no">Pay: Not Published</option>
          </select>

          <select
            value={staffing}
            onChange={(e) => setStaffing(e.target.value as 'all' | 'only' | 'exclude')}
            aria-label="Filter staffing agencies"
            className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200"
          >
            <option value="all">Staffing: Include</option>
            <option value="exclude">Exclude Staffing</option>
            <option value="only">Staffing Only</option>
          </select>

          <select
            value={`${sortKey}:${sortDir}`}
            onChange={(e) => {
              const [k, d] = e.target.value.split(':') as [typeof sortKey, 'asc' | 'desc'];
              setSortKey(k);
              setSortDir(d);
            }}
            aria-label="Sort jobs"
            className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200"
          >
            <option value="first_seen:desc">Sort: First Seen (Newest)</option>
            <option value="posted_at:desc">Sort: Posted Date (Newest)</option>
            <option value="relevance:desc">Sort: Relevance Score (High)</option>
            <option value="company:asc">Sort: Company (A–Z)</option>
            <option value="title:asc">Sort: Title (A–Z)</option>
          </select>
        </div>
      </div>

      {/* Results List */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
          <div className="flex items-center gap-2">
            <Filter className="w-3.5 h-3.5" />
            <span className="tabular-nums font-mono">{jobs.length}</span>
            <span>matching postings loaded</span>
          </div>
          <span>Deterministic policy v3.1.0-det · America/Los_Angeles</span>
        </div>

        {error && (
          <div className="p-6 text-sm text-red-700 dark:text-red-400">
            Error loading jobs: {error}
          </div>
        )}

        {loading && !error && (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="p-4 animate-pulse space-y-2">
                <div className="h-4 w-1/3 bg-slate-200 dark:bg-slate-800 rounded" />
                <div className="h-3 w-2/3 bg-slate-100 dark:bg-slate-800/70 rounded" />
              </div>
            ))}
          </div>
        )}

        {!loading && !error && jobs.length === 0 && (
          <div className="p-10 text-center space-y-2">
            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              No postings match the current view and filters
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
              Run a discovery scan from the top bar (or establish your silent baseline on the Dashboard)
              to populate real Puget Sound postings from enabled ATS boards.
            </p>
          </div>
        )}

        {!loading && !error && jobs.length > 0 && (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {jobs.map((job) => {
              const qual = job.qualification;
              const decisionVal = qual?.eligibility ?? 'UNKNOWN';
              const linkVerified =
                job.linkState === 'verified' || job.linkState === 'redirected_ok';
              const isExpanded = expandedId === job.id;

              return (
                <div
                  key={job.id}
                  className="p-4 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                >
                  <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-3">
                    <div className="min-w-0 flex-1 space-y-1.5">
                      {/* Primary Title + Company */}
                      <div className="flex items-baseline gap-2.5 flex-wrap">
                        <h3 className="text-base font-semibold text-slate-900 dark:text-slate-50">
                          {job.titleRaw}
                        </h3>
                        <span className="text-sm font-medium text-slate-600 dark:text-slate-300">
                          {job.companyName}
                        </span>
                        {job.companyRuleType && (
                          <span className="text-xs font-mono text-teal-700 dark:text-teal-400">
                            [{job.companyRuleType}]
                          </span>
                        )}
                      </div>

                      {/* Unboxed inline metadata row (Zero-Pill Constitution) */}
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600 dark:text-slate-400">
                        <span className={DECISION_TEXT_COLORS[decisionVal] ?? ''}>
                          {decisionVal}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{job.locationsRaw.join('; ') || 'Location not stated'}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">{qual?.geographyClass ?? 'UNKNOWN'}</span>
                        {qual?.multiLocation && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>multi_location</span>
                          </>
                        )}
                        {qual?.remoteNonWaHq && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-amber-700 dark:text-amber-400">
                              Remote-US (non-WA HQ)
                            </span>
                          </>
                        )}
                        {qual?.ferryRequired && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-amber-700 dark:text-amber-400">ferry</span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span>{job.workplaceType}</span>
                        <span aria-hidden="true">·</span>
                        <span>{job.employmentType}</span>
                        {job.baseline && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>baseline</span>
                          </>
                        )}
                        {job.staffingFlag && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-amber-700 dark:text-amber-400">staffing</span>
                          </>
                        )}
                        {job.repostOfJobId && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-amber-700 dark:text-amber-400">
                              possible_repost ({job.repostConfidence})
                            </span>
                          </>
                        )}
                      </div>

                      {/* Dates, Pay, Verbatim Eligibility Tags & Link State */}
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                        <span>
                          Posted: {formatDateLabel(job.postedAt)}
                          {job.postedAtConfidence ? ` (${job.postedAtConfidence})` : ''}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>First seen: {formatDateLabel(job.firstSeenAt)}</span>
                        <span aria-hidden="true">·</span>
                        <span className="text-slate-700 dark:text-slate-300">
                          {formatPay(job)}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>Score: {job.relevanceScore}/100</span>
                        <span aria-hidden="true">·</span>
                        <span className="text-slate-700 dark:text-slate-300">
                          Eligibility: {(qual?.eligibilityTags ?? ['NOT_STATED']).join(', ')}
                        </span>
                      </div>
                    </div>

                    {/* Row Actions */}
                    <div className="flex items-center gap-2 shrink-0 flex-wrap">
                      {linkVerified ? (
                        <a
                          href={job.linkFinalUrl ?? job.detailUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 dark:bg-teal-500 dark:hover:bg-teal-400 text-white dark:text-slate-950 text-xs font-semibold transition-colors whitespace-nowrap"
                        >
                          <ShieldCheck className="w-3.5 h-3.5" />
                          Apply Official
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs font-mono text-red-700 dark:text-red-400">
                          <ShieldOff className="w-3.5 h-3.5" />
                          Quarantined ({job.linkState})
                        </span>
                      )}

                      <select
                        value={job.userState.applicationStatus}
                        onChange={(e) =>
                          void updateJobState(job.id, { applicationStatus: e.target.value })
                        }
                        aria-label="Update application status"
                        className="px-2 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200"
                      >
                        <option value="none">Untracked</option>
                        <option value="saved">Saved</option>
                        <option value="applied">Applied</option>
                        <option value="interviewing">Interviewing</option>
                        <option value="offer">Offer</option>
                        <option value="rejected">Rejected</option>
                        <option value="withdrawn">Withdrawn</option>
                      </select>

                      <button
                        type="button"
                        onClick={() =>
                          void updateJobState(job.id, {
                            saved: job.userState.applicationStatus === 'none',
                          })
                        }
                        title="Save job"
                        className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <Bookmark className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => void updateJobState(job.id, { dismissed: true })}
                        title="Dismiss"
                        className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <EyeOff className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => setExpandedId(isExpanded ? null : job.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        Details
                        {isExpanded ? (
                          <ChevronUp className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Deterministic Explainability & Verbatim Spans Drawer */}
                  {isExpanded && (
                    <div className="mt-4 pt-4 border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
                      <div className="space-y-2">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          Deterministic Qualification &amp; Geography Audit
                        </div>
                        <div className="space-y-1 text-slate-600 dark:text-slate-300 font-mono">
                          <div>Matched Variant: {qual?.matchedVariantId ?? 'Grammar / heuristic'}</div>
                          <div>Reason Codes: {(qual?.reasonCodes ?? []).join(', ') || 'None'}</div>
                          <div>
                            Experience Evidence: {qual?.experienceEvidence ?? 'Not explicitly stated'}
                          </div>
                          <div>
                            Derived Corridor Note:{' '}
                            {qual?.derivedCorridorNote ?? 'No derived transit corridor tag'}
                          </div>
                          <div>
                            Link Validated: {job.linkValidatedAt ? formatDateLabel(job.linkValidatedAt) : 'Pending'} ({job.linkState})
                          </div>
                          {job.repostEvidence && <div>Repost Link Evidence: {job.repostEvidence}</div>}
                        </div>

                        {qual?.eligibilitySpans &&
                          Object.keys(qual.eligibilitySpans).length > 0 && (
                            <div className="pt-2">
                              <div className="font-semibold text-slate-900 dark:text-slate-100 mb-1">
                                Verbatim Eligibility Spans (Published Text)
                              </div>
                              {Object.entries(qual.eligibilitySpans).map(([tag, span]) => (
                                <div
                                  key={tag}
                                  className="text-slate-600 dark:text-slate-300 font-mono mb-1"
                                >
                                  <span className="font-semibold">{tag}:</span> &ldquo;{span}&rdquo;
                                </div>
                              ))}
                            </div>
                          )}
                      </div>

                      <div className="space-y-2">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          Deterministic Relevance Score Breakdown (rel_v1)
                        </div>
                        <div className="grid grid-cols-2 gap-x-4 gap-y-1 font-mono text-slate-600 dark:text-slate-300">
                          {Object.entries(job.relevanceComponents ?? {}).map(([k, v]) => (
                            <div key={k} className="flex justify-between">
                              <span>{k}</span>
                              <span>{v}</span>
                            </div>
                          ))}
                        </div>
                        <div className="pt-2">
                          <div className="font-semibold text-slate-900 dark:text-slate-100 mb-1">
                            Sanitized Description Excerpt
                          </div>
                          <p className="text-slate-600 dark:text-slate-300 leading-relaxed line-clamp-5">
                            {job.descriptionText || 'No description text published.'}
                          </p>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
