'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { AppShell } from '../../components/app-shell';
import { useAuth } from '../../components/providers';

interface ErrorRow {
  id: string;
  publicCode: string;
  safeMessage: string;
  retryable: boolean;
  traceId: string;
  remediation: string | null;
  createdAt: string;
}

export default function ErrorsPage() {
  const { authFetch } = useAuth();
  const [errors, setErrors] = useState<ErrorRow[]>([]);

  const load = useCallback(async () => {
    const res = await authFetch('/api/errors');
    if (res.ok) {
      const data = (await res.json()) as { errors: ErrorRow[] };
      setErrors(data.errors ?? []);
    }
  }, [authFetch]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  return (
    <AppShell title="Error Ledger" breadcrumb="Error Ledger">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        {errors.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            Zero errors logged. Every failed source attempt or preflight halt is recorded here with
            a safe public message, trace ID, and remediation guidance.
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {errors.map((err) => (
              <div key={err.id} className="p-4 space-y-1">
                <div className="flex items-center justify-between gap-2 font-mono">
                  <span className="font-semibold text-red-700 dark:text-red-400">
                    {err.publicCode}
                  </span>
                  <span className="text-slate-500">{new Date(err.createdAt).toLocaleString()}</span>
                </div>
                <div className="text-slate-900 dark:text-slate-100">{err.safeMessage}</div>
                {err.remediation && (
                  <div className="text-slate-500">Remediation: {err.remediation}</div>
                )}
                <div className="font-mono text-[11px] text-slate-400">
                  trace: {err.traceId} · retryable: {String(err.retryable)}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </AppShell>
  );
}
