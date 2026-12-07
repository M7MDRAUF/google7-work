'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { AppShell } from '../../components/app-shell';
import { useAuth } from '../../components/providers';

interface RateLimitData {
  events: Array<{
    id: string;
    host: string;
    httpStatus: number;
    retryAfterRaw: string | null;
    retryAfterKind: string;
    policyFloorMs: number;
    computedDelayMs: number;
    jitterMs: number;
    scheduledRetryAt: string | null;
    terminalDisposition: string;
    createdAt: string;
  }>;
  policies: Array<{
    host: string;
    maxConcurrency: number;
    minIntervalMs: number;
    retryBudget: number;
    circuitState: string;
    consecutiveFailures: number;
  }>;
}

export default function RateLimitsPage() {
  const { authFetch } = useAuth();
  const [data, setData] = useState<RateLimitData | null>(null);

  const load = useCallback(async () => {
    const res = await authFetch('/api/rate-limits');
    if (res.ok) setData((await res.json()) as RateLimitData);
  }, [authFetch]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  return (
    <AppShell title="HTTP 429 Rate Limits & Per-Host Policies" breadcrumb="Rate Limits">
      <div className="space-y-6">
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 text-sm font-semibold">
            Recorded HTTP 429 Events ({data?.events.length ?? 0})
          </div>
          {(data?.events.length ?? 0) === 0 ? (
            <div className="p-6 text-xs text-slate-500">
              Zero HTTP 429 rate-limit responses recorded. Every 429 is committed here with
              RFC 9110 Retry-After parsing before any retry is scheduled.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs font-mono tabular-nums">
                <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 border-b border-slate-200 dark:border-slate-800 font-sans">
                  <tr>
                    <th className="px-4 py-2.5">Host</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5">Retry-After</th>
                    <th className="px-4 py-2.5">Computed Delay</th>
                    <th className="px-4 py-2.5">Disposition</th>
                    <th className="px-4 py-2.5">Recorded</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {data!.events.map((e) => (
                    <tr key={e.id}>
                      <td className="px-4 py-2.5">{e.host}</td>
                      <td className="px-4 py-2.5">{e.httpStatus}</td>
                      <td className="px-4 py-2.5">
                        {e.retryAfterRaw ?? 'absent'} ({e.retryAfterKind})
                      </td>
                      <td className="px-4 py-2.5">
                        {e.computedDelayMs}ms (jitter {e.jitterMs}ms)
                      </td>
                      <td className="px-4 py-2.5">{e.terminalDisposition}</td>
                      <td className="px-4 py-2.5">{new Date(e.createdAt).toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 text-sm font-semibold">
            Per-Host Rate &amp; Circuit-Breaker Policies ({data?.policies.length ?? 0})
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs font-mono tabular-nums">
              <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 border-b border-slate-200 dark:border-slate-800 font-sans">
                <tr>
                  <th className="px-4 py-2.5">Host</th>
                  <th className="px-4 py-2.5">Max Concurrency</th>
                  <th className="px-4 py-2.5">Min Interval</th>
                  <th className="px-4 py-2.5">Retry Budget</th>
                  <th className="px-4 py-2.5">Circuit</th>
                  <th className="px-4 py-2.5">Failures</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {(data?.policies ?? []).map((p) => (
                  <tr key={p.host}>
                    <td className="px-4 py-2.5">{p.host}</td>
                    <td className="px-4 py-2.5">{p.maxConcurrency}</td>
                    <td className="px-4 py-2.5">{p.minIntervalMs}ms</td>
                    <td className="px-4 py-2.5">{p.retryBudget}</td>
                    <td className="px-4 py-2.5">{p.circuitState}</td>
                    <td className="px-4 py-2.5">{p.consecutiveFailures}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </AppShell>
  );
}
