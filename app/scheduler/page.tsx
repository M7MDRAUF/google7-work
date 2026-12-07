'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Pause, Play, RefreshCw, ShieldAlert, Timer } from 'lucide-react';
import { AppShell } from '../../components/app-shell';
import { useAuth } from '../../components/providers';

interface SchedulerData {
  dbNowUtc: string;
  scheduler: {
    cadenceSeconds: number;
    maxRunDurationSeconds: number;
    paused: boolean;
    pauseReason: string | null;
    lastSuccessStartedAt: string | null;
    lastSuccessCompletedAt: string | null;
    lastTickAt: string | null;
    nextDueAt: string | null;
    consecutiveZeroNewRuns: number;
    policyVersion: string;
    corpusSha256: string | null;
  } | null;
  lease: {
    leaseName: string;
    ownerId: string;
    fencingToken: number;
    heartbeatAt: string;
    expiresAt: string;
  } | null;
  retryQueue: Array<{
    id: string;
    host: string;
    attemptNo: number;
    scheduledRetryAt: string;
    status: string;
    lastError: string | null;
  }>;
  incidents: Array<{
    id: string;
    kind: string;
    status: string;
    openedAt: string;
    closedAt: string | null;
  }>;
}

export default function SchedulerPage() {
  const { authFetch } = useAuth();
  const router = useRouter();
  const [data, setData] = useState<SchedulerData | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await authFetch('/api/scheduler');
    if (res.ok) setData((await res.json()) as SchedulerData);
  }, [authFetch]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const sendAction = async (action: 'tick' | 'pause' | 'resume' | 'drill' | 'watchdog') => {
    setBusy(action);
    setNotice(null);
    try {
      const res = await authFetch('/api/scheduler', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      const json = (await res.json()) as {
        runId?: string;
        result?: { action?: string; runId?: string };
        openIncidents?: number;
      };
      if (json.runId) {
        router.push(`/runs/${json.runId}/live`);
        return;
      }
      if (json.result?.runId) {
        router.push(`/runs/${json.result.runId}/live`);
        return;
      }
      setNotice(
        action === 'watchdog'
          ? `Watchdog check completed (${json.openIncidents ?? 0} open incidents).`
          : `Scheduler action "${action}" completed (${json.result?.action ?? 'ok'}).`
      );
      await load();
    } finally {
      setBusy(null);
    }
  };

  return (
    <AppShell
      title="2-Hour Scheduler, Fencing Lease & Catch-Up"
      breadcrumb="Scheduler"
      actions={
        <>
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void sendAction('tick')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold"
          >
            <Play className="w-3.5 h-3.5" />
            Run Tick Now
          </button>
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void sendAction(data?.scheduler?.paused ? 'resume' : 'pause')}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium"
          >
            <Pause className="w-3.5 h-3.5" />
            {data?.scheduler?.paused ? 'Resume Scheduler' : 'Pause Scheduler'}
          </button>
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void sendAction('drill')}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium"
          >
            <Timer className="w-3.5 h-3.5" />
            5h Catch-Up Drill
          </button>
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void sendAction('watchdog')}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium"
          >
            <ShieldAlert className="w-3.5 h-3.5" />
            Run Watchdog
          </button>
          <button
            type="button"
            onClick={() => void load()}
            className="p-2 rounded-lg border border-slate-200 dark:border-slate-700"
            aria-label="Refresh scheduler"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </>
      }
    >
      <div className="space-y-6">
        {notice && (
          <div className="p-3 rounded-lg border border-teal-200 dark:border-teal-800 bg-teal-50 dark:bg-teal-950/40 text-xs text-teal-800 dark:text-teal-200">
            {notice}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
            <h2 className="text-sm font-semibold">Authoritative DB-Clock Scheduler State</h2>
            <dl className="space-y-2 text-xs font-mono">
              <div className="flex justify-between">
                <dt className="text-slate-500">PostgreSQL UTC Clock</dt>
                <dd>{data?.dbNowUtc ?? '—'}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">Cadence / Run Budget</dt>
                <dd>
                  {(data?.scheduler?.cadenceSeconds ?? 7200) / 3600}h /{' '}
                  {(data?.scheduler?.maxRunDurationSeconds ?? 5400) / 60}m
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">Paused</dt>
                <dd>{data?.scheduler?.paused ? `Yes (${data.scheduler.pauseReason ?? ''})` : 'No'}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">Last Success Started</dt>
                <dd>{data?.scheduler?.lastSuccessStartedAt ?? 'Never'}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">Next Due</dt>
                <dd>{data?.scheduler?.nextDueAt ?? 'On next tick'}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">Consecutive Zero-New Runs</dt>
                <dd>{data?.scheduler?.consecutiveZeroNewRuns ?? 0}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">Corpus SHA-256</dt>
                <dd>{data?.scheduler?.corpusSha256?.slice(0, 16) ?? '—'}</dd>
              </div>
            </dl>
          </section>

          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
            <h2 className="text-sm font-semibold">Pool-Safe Fencing-Token Lease</h2>
            <dl className="space-y-2 text-xs font-mono">
              <div className="flex justify-between">
                <dt className="text-slate-500">Lease Name</dt>
                <dd>{data?.lease?.leaseName ?? 'zadloop_scheduler (unclaimed)'}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">Current Owner</dt>
                <dd>{data?.lease?.ownerId ?? 'None'}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">Fencing Token</dt>
                <dd>{data?.lease?.fencingToken ?? 0}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">Last Heartbeat</dt>
                <dd>{data?.lease?.heartbeatAt ?? '—'}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">Lease Expires</dt>
                <dd>{data?.lease?.expiresAt ?? '—'}</dd>
              </div>
            </dl>
          </section>
        </div>

        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <h2 className="text-sm font-semibold mb-3">
            PostgreSQL Retry Queue ({data?.retryQueue.length ?? 0}) &amp; Watchdog Incidents (
            {data?.incidents.length ?? 0})
          </h2>
          {(data?.retryQueue.length ?? 0) === 0 && (data?.incidents.length ?? 0) === 0 ? (
            <p className="text-xs text-slate-500">No pending retries or watchdog incidents.</p>
          ) : (
            <div className="space-y-2 text-xs font-mono">
              {data?.incidents.map((inc) => (
                <div key={inc.id} className="text-amber-700 dark:text-amber-400">
                  Incident {inc.kind} · {inc.status} · opened {new Date(inc.openedAt).toLocaleString()}
                </div>
              ))}
              {data?.retryQueue.map((rq) => (
                <div key={rq.id} className="text-slate-600 dark:text-slate-400">
                  Retry #{rq.attemptNo} {rq.host} · {rq.status} · due{' '}
                  {new Date(rq.scheduledRetryAt).toLocaleString()}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </AppShell>
  );
}
