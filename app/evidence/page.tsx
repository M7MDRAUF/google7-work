'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, XCircle } from 'lucide-react';
import { AppShell } from '../../components/app-shell';
import { useAuth } from '../../components/providers';

interface EvidenceData {
  evidenceItems: Array<{
    id: number;
    evidenceId: string;
    phase: string;
    taskId: string;
    outcomeIds: string[];
    invariantIds: string[];
    status: string;
    summary: string;
    sha256: string | null;
    recordedAt: string;
  }>;
  livePreflight: {
    passed: boolean;
    checkedAtUtc: string;
    corpusSha256: string;
    checks: Array<{ id: string; label: string; passed: boolean; detail: string }>;
  };
}

export default function EvidencePage() {
  const { authFetch } = useAuth();
  const [data, setData] = useState<EvidenceData | null>(null);

  const load = useCallback(async () => {
    const res = await authFetch('/api/evidence');
    if (res.ok) setData((await res.json()) as EvidenceData);
  }, [authFetch]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  return (
    <AppShell title="Evidence Register & Live Deterministic Preflight" breadcrumb="Evidence">
      <div className="space-y-6">
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">
              Live Deterministic Preflight Regression ({data?.livePreflight.passed ? 'PASSED' : 'CHECKING'})
            </h2>
            <span className="text-xs font-mono text-slate-500">
              corpus: {data?.livePreflight.corpusSha256.slice(0, 14) ?? '—'}
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {(data?.livePreflight.checks ?? []).map((c) => (
              <div
                key={c.id}
                className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 text-xs space-y-1"
              >
                <div className="flex items-center justify-between font-semibold">
                  <span>{c.label}</span>
                  {c.passed ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <XCircle className="w-4 h-4 text-red-600 dark:text-red-400" />
                  )}
                </div>
                <div className="font-mono text-slate-500">{c.detail}</div>
              </div>
            ))}
          </div>
        </section>

        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 text-sm font-semibold">
            Recorded Evidence Items ({data?.evidenceItems.length ?? 0})
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {(data?.evidenceItems ?? []).map((ev) => (
              <div key={ev.id} className="p-4 space-y-1">
                <div className="flex items-center justify-between font-mono">
                  <span className="font-semibold text-teal-700 dark:text-teal-400">
                    {ev.evidenceId} · {ev.phase} · {ev.taskId}
                  </span>
                  <span>{ev.status}</span>
                </div>
                <div className="text-slate-900 dark:text-slate-100">{ev.summary}</div>
                <div className="font-mono text-slate-500">
                  Outcomes: {ev.outcomeIds.join(', ')} · Invariants: {ev.invariantIds.join(', ')}
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </AppShell>
  );
}
