'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Play, RefreshCw } from 'lucide-react';
import { AppShell } from '../../components/app-shell';
import { useAuth } from '../../components/providers';

interface RunRow {
  id: string;
  kind: string;
  trigger: string;
  state: string;
  preflightStatus: string;
  startedAt: string | null;
  completedAt: string | null;
  summaryJson: Record<string, number> | null;
}

export default function RunsPage() {
  const { authFetch, loading: authLoading, isAuthenticated } = useAuth();
  const router = useRouter();
  const [runs, setRuns] = useState<RunRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!isAuthenticated) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await authFetch('/api/runs?limit=50');
      if (res.ok) {
        const data = (await res.json()) as { runs: RunRow[] };
        setRuns(data.runs ?? []);
      } else {
        const errBody = (await res.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        setErrorMsg(errBody?.error?.message ?? `Failed to load runs (HTTP ${res.status}).`);
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Network error loading runs.');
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

  const startRun = async (action: 'manual' | 'baseline' | 'drill') => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await authFetch('/api/runs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      if (res.ok) {
        const data = (await res.json()) as { runId?: string };
        if (data.runId) {
          router.push(`/runs/${data.runId}/live`);
          return;
        }
        await load();
      } else {
        const errBody = (await res.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        setErrorMsg(errBody?.error?.message ?? `Could not start run (HTTP ${res.status}).`);
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Network error starting run.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AppShell
      title="Discovery Runs & Live Console"
      breadcrumb="Runs"
      actions={
        <>
          <button
            type="button"
            disabled={busy}
            onClick={() => void startRun('manual')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold disabled:opacity-60"
          >
            <Play className="w-3.5 h-3.5" />
            {busy ? 'Starting...' : 'Manual Discovery Run'}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void startRun('drill')}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium disabled:opacity-60"
          >
            5h Catch-Up Drill
          </button>
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
        </>
      }
    >
      {errorMsg && (
        <div className="mb-4 p-3.5 rounded-xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 text-xs text-red-800 dark:text-red-200">
          {errorMsg}
        </div>
      )}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-6 text-xs text-slate-500">Loading runs...</div>
        ) : runs.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            No discovery runs executed yet. Start a manual or baseline run above.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="px-4 py-2.5">Kind</th>
                  <th className="px-4 py-2.5">State</th>
                  <th className="px-4 py-2.5">Preflight</th>
                  <th className="px-4 py-2.5">Started</th>
                  <th className="px-4 py-2.5 text-right">Sources</th>
                  <th className="px-4 py-2.5 text-right">Raw</th>
                  <th className="px-4 py-2.5 text-right">Matched</th>
                  <th className="px-4 py-2.5 text-right">New</th>
                  <th className="px-4 py-2.5 text-right">429s</th>
                  <th className="px-4 py-2.5">Console</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
                {runs.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-2.5 font-sans font-medium">{r.kind}</td>
                    <td className="px-4 py-2.5 text-teal-700 dark:text-teal-400 font-semibold">
                      {r.state}
                    </td>
                    <td className="px-4 py-2.5">{r.preflightStatus}</td>
                    <td className="px-4 py-2.5">
                      {r.startedAt ? new Date(r.startedAt).toLocaleString() : '—'}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      {r.summaryJson?.sourcesCompleted ?? 0}/{r.summaryJson?.sourcesTotal ?? 0}
                    </td>
                    <td className="px-4 py-2.5 text-right">{r.summaryJson?.jobsRaw ?? 0}</td>
                    <td className="px-4 py-2.5 text-right">{r.summaryJson?.jobsMatched ?? 0}</td>
                    <td className="px-4 py-2.5 text-right font-semibold">
                      {r.summaryJson?.jobsNew ?? 0}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      {r.summaryJson?.rateLimit429Count ?? 0}
                    </td>
                    <td className="px-4 py-2.5 font-sans">
                      <Link
                        href={`/runs/${r.id}/live`}
                        className="text-teal-700 dark:text-teal-400 font-medium hover:underline"
                      >
                        Open Live →
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </AppShell>
  );
}
