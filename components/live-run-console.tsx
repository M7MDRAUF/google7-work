'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { AlertCircle, ArrowRight, CheckCircle2, RefreshCw, Square } from 'lucide-react';
import { useAuth } from './providers';

interface RunSnapshot {
  run: {
    id: string;
    kind: string;
    trigger: string;
    state: string;
    startedAt: string | null;
    completedAt: string | null;
    heartbeatAt: string | null;
    preflightStatus: string;
    preflightDetails: {
      passed?: boolean;
      checks?: Array<{ id: string; label: string; passed: boolean; detail: string }>;
    } | null;
    summaryJson: Record<string, number> | null;
  };
  sources: Array<{
    id: string;
    sourceCode: string;
    companyName: string;
    host: string;
    atsFamily: string;
    status: string;
    outcomeClass: string | null;
    httpStatus: number | null;
    jobsRaw: number;
    jobsMatched: number;
    jobsNew: number;
    jobsDuplicate: number;
    errorMessage: string | null;
  }>;
  rateLimits: Array<{
    id: string;
    host: string;
    httpStatus: number;
    retryAfterRaw: string | null;
    computedDelayMs: number;
    scheduledRetryAt: string | null;
  }>;
  errors: Array<{
    id: string;
    publicCode: string;
    safeMessage: string;
    createdAt: string;
  }>;
}

interface StreamEventItem {
  id: number;
  eventType: string;
  stage: string;
  createdAt: string;
  payload: Record<string, unknown>;
}

const TERMINAL_STATES = new Set([
  'succeeded',
  'partial',
  'failed',
  'failed_offline',
  'interrupted',
  'cancelled',
]);

export function LiveRunConsole({ runId }: { runId: string }) {
  const { authFetch, loading: authLoading, isAuthenticated } = useAuth();
  const [snapshot, setSnapshot] = useState<RunSnapshot | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [events, setEvents] = useState<StreamEventItem[]>([]);
  const [streamStatus, setStreamStatus] = useState<'connecting' | 'streaming' | 'completed' | 'stale'>('connecting');
  const [lastUpdateAt, setLastUpdateAt] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const lastEventIdRef = useRef<number>(0);

  const loadSnapshot = useCallback(async () => {
    if (!isAuthenticated) return;
    try {
      const res = await authFetch(`/api/runs/${runId}`);
      if (res.ok) {
        const data = (await res.json()) as RunSnapshot;
        setSnapshot(data);
        setLoadError(null);
        setLastUpdateAt(new Date().toLocaleTimeString());
        if (TERMINAL_STATES.has(data.run.state)) {
          setStreamStatus('completed');
        }
      } else {
        const errBody = (await res.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        setLoadError(errBody?.error?.message ?? `Failed to load run snapshot (HTTP ${res.status}).`);
      }
    } catch (err: unknown) {
      setLoadError(err instanceof Error ? err.message : 'Network error loading run snapshot.');
    }
  }, [authFetch, isAuthenticated, runId]);

  useEffect(() => {
    if (authLoading || !isAuthenticated) return;
    const timer = window.setTimeout(() => {
      void loadSnapshot();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [authLoading, isAuthenticated, loadSnapshot]);

  const currentRunState = snapshot?.run.state ?? 'running';
  const isRunActive = !TERMINAL_STATES.has(currentRunState);

  // Periodic fallback reconciliation while run is active so UI updates smoothly even behind buffered proxies
  useEffect(() => {
    if (authLoading || !isAuthenticated || !isRunActive) return;
    const interval = window.setInterval(() => {
      void loadSnapshot();
    }, 2000);
    return () => window.clearInterval(interval);
  }, [authLoading, isAuthenticated, isRunActive, loadSnapshot]);

  // Authenticated SSE stream reader using fetch + ReadableStream with Last-Event-ID replay
  useEffect(() => {
    if (authLoading || !isAuthenticated) return;
    let active = true;
    const controller = new AbortController();

    async function connectSse() {
      while (active) {
        try {
          setStreamStatus('connecting');
          const res = await authFetch(
            `/api/runs/${runId}/events?lastEventId=${lastEventIdRef.current}`,
            {
              headers: {
                Accept: 'text/event-stream',
                'Last-Event-ID': String(lastEventIdRef.current),
              },
              signal: controller.signal,
            }
          );

          if (!res.ok || !res.body) {
            setStreamStatus('stale');
            await new Promise((r) => setTimeout(r, 3000));
            continue;
          }

          setStreamStatus('streaming');
          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          let buffer = '';

          while (active) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const frames = buffer.split('\n\n');
            buffer = frames.pop() ?? '';

            for (const frame of frames) {
              if (!frame.trim() || frame.startsWith(':')) continue;
              const lines = frame.split('\n');
              let eventName = 'message';
              let dataStr = '';
              let idNum = 0;

              for (const line of lines) {
                if (line.startsWith('id:')) idNum = Number.parseInt(line.slice(3).trim(), 10) || 0;
                else if (line.startsWith('event:')) eventName = line.slice(6).trim();
                else if (line.startsWith('data:')) dataStr += line.slice(5).trim();
              }

              if (eventName === 'stream.done') {
                setStreamStatus('completed');
                await loadSnapshot();
                active = false;
                return;
              }

              if (dataStr) {
                try {
                  const parsed = JSON.parse(dataStr) as StreamEventItem;
                  if (idNum > lastEventIdRef.current) lastEventIdRef.current = idNum;
                  setEvents((prev) => [...prev.slice(-99), parsed]);
                  setLastUpdateAt(new Date().toLocaleTimeString());
                  void loadSnapshot();
                } catch {
                  // ignore malformed frames
                }
              }
            }
          }
        } catch {
          if (!active) return;
          setStreamStatus('stale');
          await new Promise((r) => setTimeout(r, 3000));
        }
      }
    }

    void connectSse();
    return () => {
      active = false;
      controller.abort();
    };
  }, [authFetch, authLoading, isAuthenticated, loadSnapshot, runId]);

  const handleCancel = async () => {
    setCancelling(true);
    try {
      await authFetch(`/api/runs/${runId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'cancel' }),
      });
      await loadSnapshot();
    } finally {
      setCancelling(false);
    }
  };

  if (loadError && !snapshot) {
    return (
      <div className="p-6 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 rounded-xl text-sm text-red-800 dark:text-red-200 flex items-center justify-between gap-4">
        <span>{loadError}</span>
        <button
          type="button"
          onClick={() => void loadSnapshot()}
          className="text-xs font-semibold underline whitespace-nowrap"
        >
          Retry
        </button>
      </div>
    );
  }

  if (!snapshot) {
    return (
      <div className="p-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl text-sm text-slate-500">
        Loading run snapshot...
      </div>
    );
  }

  const { run, sources, rateLimits, errors } = snapshot;
  const total = sources.length || run.summaryJson?.sourcesTotal || 0;
  const completed = sources.filter((s) => s.status !== 'queued' && s.status !== 'active').length;
  const pct = total > 0 ? Math.round((completed / total) * 100) : 0;
  const isRunning = run.state === 'running' || run.state === 'queued';

  return (
    <div className="space-y-6">
      {/* Run Status & Controls */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-sm font-mono">
              <span className="font-semibold text-slate-900 dark:text-slate-50">{run.kind}</span>
              <span aria-hidden="true">·</span>
              <span className="text-teal-700 dark:text-teal-400 font-semibold">{run.state}</span>
              <span aria-hidden="true">·</span>
              <span className="text-slate-500">trigger: {run.trigger}</span>
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 font-mono mt-1">
              Run ID: {run.id} · Stream: {streamStatus}
              {lastUpdateAt ? ` · Last update: ${lastUpdateAt}` : ''}
              {isRunning && completed < 3 ? ' · ETA: insufficient data' : ''}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!isRunning && (
              <Link
                href={run.kind === 'baseline' ? '/jobs/baseline' : '/jobs/new'}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 dark:bg-teal-500 dark:hover:bg-teal-400 text-white dark:text-slate-950 text-xs font-semibold"
              >
                {run.kind === 'baseline' ? 'Browse Baseline Jobs' : 'View New Jobs'}
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            )}
            <button
              type="button"
              onClick={() => void loadSnapshot()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Reconcile
            </button>
            {isRunning && (
              <button
                type="button"
                onClick={handleCancel}
                disabled={cancelling}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold disabled:opacity-50"
              >
                <Square className="w-3.5 h-3.5" />
                {cancelling ? 'Cancelling...' : 'Cancel Run'}
              </button>
            )}
          </div>
        </div>

        {/* Accessible throttled status region */}
        <div role="status" aria-live="polite" className="space-y-1.5">
          <div className="flex justify-between text-xs font-mono text-slate-600 dark:text-slate-400">
            <span>
              Sources completed: {completed} / {total} ({pct}%)
            </span>
            <span>
              Raw: {run.summaryJson?.jobsRaw ?? 0} · Matched: {run.summaryJson?.jobsMatched ?? 0} ·
              New: {run.summaryJson?.jobsNew ?? 0} · 429s: {run.summaryJson?.rateLimit429Count ?? 0}
            </span>
          </div>
          <div className="h-2 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
            <div
              className="h-full bg-teal-600 dark:bg-teal-400 transition-all duration-300"
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>
      </div>

      {/* Pre-Run Deterministic Preflight Checks (W-07) */}
      {run.preflightDetails?.checks && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">
            Pre-Run Deterministic Preflight Regression ({run.preflightStatus})
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {run.preflightDetails.checks.map((c) => (
              <div
                key={c.id}
                className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 text-xs space-y-1"
              >
                <div className="flex items-center justify-between font-medium">
                  <span className="text-slate-900 dark:text-slate-100">{c.label}</span>
                  {c.passed ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  ) : (
                    <AlertCircle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0" />
                  )}
                </div>
                <div className="text-slate-500 dark:text-slate-400 font-mono">{c.detail}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Per-Source Progress Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 text-sm font-semibold">
          Per-Source Execution ({sources.length})
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="px-4 py-2.5 font-medium">Company</th>
                <th className="px-4 py-2.5 font-medium">Adapter</th>
                <th className="px-4 py-2.5 font-medium">Status</th>
                <th className="px-4 py-2.5 font-medium">Outcome</th>
                <th className="px-4 py-2.5 font-medium text-right">Raw</th>
                <th className="px-4 py-2.5 font-medium text-right">Matched</th>
                <th className="px-4 py-2.5 font-medium text-right">New</th>
                <th className="px-4 py-2.5 font-medium text-right">Dup</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
              {sources.map((s) => (
                <tr key={s.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="px-4 py-2.5 font-sans font-medium text-slate-900 dark:text-slate-100">
                    {s.companyName}
                  </td>
                  <td className="px-4 py-2.5 text-slate-600 dark:text-slate-400">{s.atsFamily}</td>
                  <td className="px-4 py-2.5">{s.status}</td>
                  <td className="px-4 py-2.5 text-slate-600 dark:text-slate-400">
                    {s.outcomeClass ?? '—'} {s.httpStatus ? `(${s.httpStatus})` : ''}
                  </td>
                  <td className="px-4 py-2.5 text-right">{s.jobsRaw}</td>
                  <td className="px-4 py-2.5 text-right">{s.jobsMatched}</td>
                  <td className="px-4 py-2.5 text-right text-teal-700 dark:text-teal-400 font-semibold">
                    {s.jobsNew}
                  </td>
                  <td className="px-4 py-2.5 text-right">{s.jobsDuplicate}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Live Event Stream & Rate Limits */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <h3 className="text-sm font-semibold mb-3">Persisted SSE Stream Events</h3>
          {events.length === 0 ? (
            <p className="text-xs text-slate-500">No new stream frames received yet.</p>
          ) : (
            <div className="space-y-2 max-h-72 overflow-y-auto font-mono text-xs">
              {events.map((ev) => (
                <div
                  key={ev.id}
                  className="pb-2 border-b border-slate-100 dark:border-slate-800 flex justify-between gap-2"
                >
                  <span className="text-teal-700 dark:text-teal-400">
                    #{ev.id} {ev.eventType}
                  </span>
                  <span className="text-slate-500 truncate">
                    {String(ev.payload?.companyName ?? ev.stage)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <h3 className="text-sm font-semibold mb-3">
            Run 429s ({rateLimits.length}) &amp; Errors ({errors.length})
          </h3>
          {rateLimits.length === 0 && errors.length === 0 ? (
            <p className="text-xs text-slate-500">Zero rate-limit events or errors recorded for this run.</p>
          ) : (
            <div className="space-y-2 max-h-72 overflow-y-auto text-xs font-mono">
              {rateLimits.map((rl) => (
                <div key={rl.id} className="text-amber-700 dark:text-amber-400">
                  429 {rl.host} · Retry-After: {rl.retryAfterRaw ?? 'absent'} · delay {rl.computedDelayMs}ms
                </div>
              ))}
              {errors.map((err) => (
                <div key={err.id} className="text-red-700 dark:text-red-400">
                  {err.publicCode}: {err.safeMessage}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
