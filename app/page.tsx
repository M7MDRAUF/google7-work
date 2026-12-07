'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Activity,
  AlertTriangle,
  Archive,
  ArrowRight,
  Clock,
  Compass,
  Play,
  RefreshCw,
} from 'lucide-react';
import { AppShell } from '../components/app-shell';
import { useAuth } from '../components/providers';

interface DashboardData {
  dbNowUtc: string;
  activation: {
    status: string;
    baselineRunId: string | null;
    activatedAt: string | null;
  } | null;
  scheduler: {
    cadenceSeconds: number;
    paused: boolean;
    lastSuccessStartedAt: string | null;
    nextDueAt: string | null;
    consecutiveZeroNewRuns: number;
    policyVersion: string;
  } | null;
  lease: {
    ownerId: string;
    fencingToken: number;
    heartbeatAt: string;
  } | null;
  staleScheduler: boolean;
  activeRun: {
    id: string;
    kind: string;
    state: string;
    startedAt: string;
  } | null;
  recentRuns: Array<{
    id: string;
    kind: string;
    trigger: string;
    state: string;
    startedAt: string | null;
    summaryJson: Record<string, number> | null;
  }>;
  recentDowntime: Array<{
    id: string;
    gapSeconds: number;
    missedSlots: number;
    recoveredNewCount: number;
    createdAt: string;
  }>;
  openIncidents: Array<{
    id: string;
    kind: string;
    openedAt: string;
  }>;
  counts: {
    totalJobs: number;
    unseenNew: number;
    baselineNotNotified: number;
    postedWithin2h: number;
    reviewQueue: number;
    internships: number;
    closingSoon7d: number;
    rateLimit429s24h: number;
    errors24h: number;
    unreadNotifications: number;
  };
  sourceDispositions: Array<{ disposition: string; count: number }>;
  recallSummary: { caught: number; missed: number };
}

function fmtPt(iso: string | null | undefined): string {
  if (!iso) return 'Not yet';
  return new Date(iso).toLocaleString('en-US', {
    timeZone: 'America/Los_Angeles',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export default function DashboardPage() {
  const { authFetch, loading: authLoading, isAuthenticated } = useAuth();
  const router = useRouter();
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!isAuthenticated) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await authFetch('/api/dashboard');
      if (res.ok) {
        setData((await res.json()) as DashboardData);
      } else {
        const errBody = (await res.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        setErrorMsg(
          errBody?.error?.message ?? `Could not load workspace data (HTTP ${res.status}).`
        );
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Network error loading dashboard.');
    } finally {
      setLoading(false);
    }
  }, [authFetch, isAuthenticated]);

  useEffect(() => {
    if (authLoading || !isAuthenticated) return;
    const timer = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [authLoading, isAuthenticated, load]);

  const triggerRun = async (action: 'baseline' | 'manual' | 'drill') => {
    setBusyAction(action);
    setErrorMsg(null);
    try {
      const res = await authFetch('/api/runs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      if (res.ok) {
        const json = (await res.json()) as { runId?: string };
        if (json.runId) {
          router.push(`/runs/${json.runId}/live`);
          return;
        }
        await load();
      } else {
        const errBody = (await res.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        setErrorMsg(
          errBody?.error?.message ?? `Failed to start discovery run (HTTP ${res.status}).`
        );
      }
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Network error while starting discovery run.'
      );
    } finally {
      setBusyAction(null);
    }
  };

  const enabledCount =
    data?.sourceDispositions.find((s) => s.disposition === 'enabled')?.count ?? 0;
  const totalSources =
    data?.sourceDispositions.reduce((acc, cur) => acc + cur.count, 0) ?? 0;

  return (
    <AppShell
      title="Greater Seattle Discovery Workspace"
      breadcrumb="Dashboard"
      actions={
        <>
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => void triggerRun('drill')}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap disabled:opacity-60"
          >
            <Clock className="w-3.5 h-3.5" />
            {busyAction === 'drill' ? 'Starting Drill...' : 'Run 5h Catch-Up Drill'}
          </button>
        </>
      }
    >
      <div className="space-y-6">
        {errorMsg && (
          <div className="p-4 rounded-xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex items-start gap-2.5 text-sm text-red-900 dark:text-red-200">
              <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5 text-red-600 dark:text-red-400" />
              <div>
                <div className="font-semibold">Action Error</div>
                <p className="text-xs mt-0.5 text-red-800 dark:text-red-300">{errorMsg}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void load()}
              className="text-xs font-semibold text-red-800 dark:text-red-200 underline whitespace-nowrap"
            >
              Retry
            </button>
          </div>
        )}

        {/* Stale Scheduler / Open Watchdog Alert Banner */}
        {(data?.staleScheduler || (data?.openIncidents?.length ?? 0) > 0) && (
          <div className="p-4 rounded-xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex items-start gap-2.5 text-sm text-red-900 dark:text-red-200">
              <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5 text-red-600 dark:text-red-400" />
              <div>
                <div className="font-semibold">Scheduler Attention Required</div>
                <p className="text-xs mt-0.5 text-red-800 dark:text-red-300">
                  {data?.staleScheduler
                    ? 'Last successful run exceeded the 2-hour cadence + grace window.'
                    : `${data?.openIncidents.length} open watchdog incident(s) detected.`}
                </p>
              </div>
            </div>
            <Link
              href="/scheduler"
              className="text-xs font-semibold text-red-800 dark:text-red-200 underline whitespace-nowrap"
            >
              Inspect Scheduler →
            </Link>
          </div>
        )}

        {/* Active Run Banner */}
        {data?.activeRun && (
          <div className="p-4 rounded-xl border border-teal-300 dark:border-teal-800 bg-teal-50 dark:bg-teal-950/40 flex items-center justify-between gap-4">
            <div className="text-sm">
              <span className="font-semibold text-teal-900 dark:text-teal-200">
                Active Discovery Run ({data.activeRun.kind})
              </span>
              <span className="text-xs text-teal-800 dark:text-teal-300 ml-2 font-mono">
                started {fmtPt(data.activeRun.startedAt)}
              </span>
            </div>
            <Link
              href={`/runs/${data.activeRun.id}/live`}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-800 dark:text-teal-300 hover:underline whitespace-nowrap"
            >
              Open Live Console
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        )}

        {/* Hero Action & Baseline Initialization Card */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
          <div className="space-y-2 max-w-2xl">
            <div className="text-xs font-medium text-teal-700 dark:text-teal-400">
              Deterministic Zero-LLM Pipeline · Every 2 Hours · Puget Sound GTFS
            </div>
            <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
              {data?.activation?.status === 'uninitialized'
                ? 'Establish your silent activation baseline to start 2-hour tracking'
                : 'Continuous 2-hour early-career engineering discovery is active'}
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              Polls {enabledCount} enabled public ATS &amp; Seattle employer endpoints (out of{' '}
              {totalSources} accounted URLs) with full robots.txt compliance, RFC 9110 Retry-After
              governance, and verbatim sponsorship/citizenship tagging.
            </p>
            <div className="text-xs font-mono text-slate-500 dark:text-slate-400 pt-1">
              Last success: {fmtPt(data?.scheduler?.lastSuccessStartedAt)} · Next due:{' '}
              {fmtPt(data?.scheduler?.nextDueAt)} · Policy: {data?.scheduler?.policyVersion ?? 'v3.1.0-det'}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            {data?.activation?.status === 'uninitialized' ? (
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => void triggerRun('baseline')}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-teal-700 hover:bg-teal-800 dark:bg-teal-500 dark:hover:bg-teal-400 text-white dark:text-slate-950 text-sm font-semibold transition-colors whitespace-nowrap disabled:opacity-60"
              >
                <Play className="w-4 h-4" />
                {busyAction === 'baseline' ? 'Starting Baseline...' : 'Run Silent Baseline'}
              </button>
            ) : (
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => void triggerRun('manual')}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-teal-700 hover:bg-teal-800 dark:bg-teal-500 dark:hover:bg-teal-400 text-white dark:text-slate-950 text-sm font-semibold transition-colors whitespace-nowrap disabled:opacity-60"
              >
                <Play className="w-4 h-4" />
                {busyAction === 'manual' ? 'Starting Run...' : 'Run Discovery Now'}
              </button>
            )}

            <Link
              href="/jobs/baseline"
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <Archive className="w-4 h-4" />
              Browse Baseline ({data?.counts.baselineNotNotified ?? 0})
            </Link>
          </div>
        </section>

        {/* Primary KPI Strip (Real DB Counts, Tabular Numerals) */}
        <section className="grid grid-cols-2 lg:grid-cols-5 gap-4">
          {[
            {
              label: 'Unseen New Jobs',
              value: data?.counts.unseenNew ?? 0,
              href: '/jobs/new',
              note: 'Identity-based new events',
            },
            {
              label: 'Baseline (Not Notified)',
              value: data?.counts.baselineNotNotified ?? 0,
              href: '/jobs/baseline',
              note: 'Sorted by posting date',
            },
            {
              label: 'Posted ≤ 2 Hours',
              value: data?.counts.postedWithin2h ?? 0,
              href: '/views',
              note: 'Freshly published filter',
            },
            {
              label: 'Review Queue',
              value: data?.counts.reviewQueue ?? 0,
              href: '/jobs/review',
              note: 'Level II, Remote-US non-WA HQ',
            },
            {
              label: 'Internships & Co-op',
              value: data?.counts.internships ?? 0,
              href: '/internships',
              note: 'Separated internship track',
            },
          ].map((kpi) => (
            <Link
              key={kpi.label}
              href={kpi.href}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 hover:border-teal-500/60 transition-colors"
            >
              <div className="text-xs text-slate-500 dark:text-slate-400">{kpi.label}</div>
              <div className="text-3xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-50 mt-1.5">
                {loading ? '—' : kpi.value}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">{kpi.note}</div>
            </Link>
          ))}
        </section>

        {/* Recent Runs + Operations & Recall Snapshot */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Recent Discovery Runs
              </h3>
              <Link
                href="/runs"
                className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline"
              >
                View all runs
              </Link>
            </div>
            {(!data || data.recentRuns.length === 0) ? (
              <div className="p-8 text-center text-xs text-slate-500">
                No discovery runs recorded yet. Click &ldquo;Run Silent Baseline&rdquo; above to begin.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {data.recentRuns.map((run) => (
                  <Link
                    key={run.id}
                    href={`/runs/${run.id}/live`}
                    className="px-5 py-3 flex items-center justify-between gap-4 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-slate-900 dark:text-slate-100 flex items-center gap-2">
                        <span>{run.kind}</span>
                        <span aria-hidden="true" className="text-slate-400">·</span>
                        <span className="font-mono text-xs text-teal-700 dark:text-teal-400">
                          {run.state}
                        </span>
                      </div>
                      <div className="text-xs text-slate-500 font-mono mt-0.5">
                        {fmtPt(run.startedAt)} · trigger: {run.trigger}
                      </div>
                    </div>
                    <div className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-400 text-right shrink-0">
                      <div>
                        raw {run.summaryJson?.jobsRaw ?? 0} · matched {run.summaryJson?.jobsMatched ?? 0}
                      </div>
                      <div className="text-teal-700 dark:text-teal-400 font-semibold">
                        new {run.summaryJson?.jobsNew ?? 0}
                      </div>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-5">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">
                Operational &amp; Recall Summary
              </h3>
              <dl className="space-y-2.5 text-xs">
                <div className="flex justify-between">
                  <dt className="text-slate-500 dark:text-slate-400">Total Indexed Jobs</dt>
                  <dd className="font-mono tabular-nums font-semibold">{data?.counts.totalJobs ?? 0}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-500 dark:text-slate-400">Closing Soon (≤ 7d)</dt>
                  <dd className="font-mono tabular-nums font-semibold">{data?.counts.closingSoon7d ?? 0}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-500 dark:text-slate-400">HTTP 429 Events (24h)</dt>
                  <dd className="font-mono tabular-nums font-semibold">{data?.counts.rateLimit429s24h ?? 0}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-500 dark:text-slate-400">Errors Logged (24h)</dt>
                  <dd className="font-mono tabular-nums font-semibold">{data?.counts.errors24h ?? 0}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-500 dark:text-slate-400">Recall Audit (Caught / Missed)</dt>
                  <dd className="font-mono tabular-nums font-semibold">
                    {data?.recallSummary.caught ?? 0} / {data?.recallSummary.missed ?? 0}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-500 dark:text-slate-400">Zero-New Run Streak</dt>
                  <dd className="font-mono tabular-nums font-semibold">
                    {data?.scheduler?.consecutiveZeroNewRuns ?? 0} / 12
                  </dd>
                </div>
              </dl>
            </div>

            <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2">
              <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Quick Links
              </div>
              <div className="flex flex-col gap-1.5 text-xs">
                <Link
                  href="/jobs/add"
                  className="text-teal-700 dark:text-teal-400 hover:underline inline-flex items-center gap-1.5"
                >
                  <Compass className="w-3.5 h-3.5" />
                  Submit a job URL &amp; run Recall Audit
                </Link>
                <Link
                  href="/missed"
                  className="text-teal-700 dark:text-teal-400 hover:underline inline-flex items-center gap-1.5"
                >
                  <Activity className="w-3.5 h-3.5" />
                  Missed While Offline &amp; Since Last Visit
                </Link>
                <Link
                  href="/sources"
                  className="text-teal-700 dark:text-teal-400 hover:underline inline-flex items-center gap-1.5"
                >
                  <ArrowRight className="w-3.5 h-3.5" />
                  Inspect all {totalSources} registered career sources
                </Link>
              </div>
            </div>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
