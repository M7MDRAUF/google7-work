'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { AppShell } from '../../components/app-shell';

export default function HealthPage() {
  const [live, setLive] = useState<Record<string, unknown> | null>(null);
  const [ready, setReady] = useState<Record<string, unknown> | null>(null);
  const [sched, setSched] = useState<Record<string, unknown> | null>(null);

  const load = useCallback(async () => {
    const [r1, r2, r3] = await Promise.all([
      fetch('/api/health/live').then((r) => r.json()),
      fetch('/api/health/ready').then((r) => r.json()),
      fetch('/api/health/scheduler').then((r) => r.json()),
    ]);
    setLive(r1 as Record<string, unknown>);
    setReady(r2 as Record<string, unknown>);
    setSched(r3 as Record<string, unknown>);
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  return (
    <AppShell
      title="System Health & Docker Compose Runtime"
      breadcrumb="System Health"
      actions={
        <button
          type="button"
          onClick={() => void load()}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Re-probe
        </button>
      }
    >
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <h2 className="text-sm font-semibold mb-3">Process Liveness (/api/health/live)</h2>
          <pre className="text-xs font-mono text-slate-600 dark:text-slate-300 overflow-x-auto">
            {JSON.stringify(live, null, 2)}
          </pre>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <h2 className="text-sm font-semibold mb-3">Database Readiness (/api/health/ready)</h2>
          <pre className="text-xs font-mono text-slate-600 dark:text-slate-300 overflow-x-auto">
            {JSON.stringify(ready, null, 2)}
          </pre>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <h2 className="text-sm font-semibold mb-3">Local Docker Compose Stack</h2>
          <div className="text-xs text-slate-600 dark:text-slate-300 space-y-2 leading-relaxed">
            <p>
              Portable 5-service Docker Compose workflow (<code className="font-mono">postgres:18</code>,{' '}
              <code className="font-mono">migrate</code>, <code className="font-mono">web</code>,{' '}
              <code className="font-mono">worker-scheduler</code>,{' '}
              <code className="font-mono">watchdog</code>).
            </p>
            <p className="font-mono bg-slate-100 dark:bg-slate-950 p-2.5 rounded-lg">
              cp .env.example .env &amp;&amp; docker compose up --build
            </p>
            <p>
              No LLM API keys required. Least-privilege <code className="font-mono">SQL_USER</code>{' '}
              used by runtime containers; <code className="font-mono">SQL_ADMIN_*</code> isolated to
              the one-shot backup + migration job.
            </p>
          </div>
        </div>
      </div>

      <div className="mt-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
        <h2 className="text-sm font-semibold mb-3">Scheduler &amp; Watchdog Probe (/api/health/scheduler)</h2>
        <pre className="text-xs font-mono text-slate-600 dark:text-slate-300 overflow-x-auto max-h-96">
          {JSON.stringify(sched, null, 2)}
        </pre>
      </div>
    </AppShell>
  );
}
