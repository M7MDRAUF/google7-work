'use client';

import React from 'react';
import { CheckCircle2 } from 'lucide-react';
import { AppShell } from '../../components/app-shell';

const PHASES = [
  {
    id: 'P-00',
    title: 'Baseline Audit & Governance Registers',
    detail: 'Decision Register, Amendments AMD-001..005, Agent Learnings, and Resumption Runbook authored.',
  },
  {
    id: 'P-01',
    title: 'Portable Docker Compose & Least-Privilege Runtime',
    detail: '5-service Docker Compose (postgres:18, migrate, web, worker-scheduler, watchdog) + Cloud SQL preview.',
  },
  {
    id: 'P-02',
    title: '38-Table PostgreSQL Schema & Versioned Migrations',
    detail: 'Verified via information_schema, pg_trgm enabled, drizzle SQL migration + pg_dump backup script.',
  },
  {
    id: 'P-03',
    title: 'Governed HTTP, Robots.txt & Public ATS/Employer Adapters',
    detail: 'SSRF safety, RFC 9110 Retry-After, full-jitter backoff, Greenhouse/Lever/Ashby/SmartRecruiters/Workday/Oracle/Eightfold/Amazon/Google/Meta/Apple/SimplifyJobs.',
  },
  {
    id: 'P-04',
    title: 'Deterministic Qualification, GTFS Geography & Eligibility Tags',
    detail: 'Zero-LLM title matrix, FWLE Dec 2025 + Crosslake Mar 2026 stations, false-positive guards, verbatim citizenship/sponsorship spans, rel_v1 scoring.',
  },
  {
    id: 'P-05',
    title: '2-Hour DB-Clock Scheduler, Fencing Leases, Catch-Up & Preflight',
    detail: 'PostgreSQL NOW() clock, fencing-token leases, 90m run budget, pre-run preflight regression, transactional W-14 notification outbox, independent watchdog.',
  },
  {
    id: 'P-06',
    title: 'Light/Dark Workspace, Persisted SSE & Recall Audit',
    detail: 'All workspace views, Baseline (Not Notified), Posted ≤ 2h filter, /jobs/add Recall Audit, honest W-18 closed-offline attribution.',
  },
];

export default function ProgressPage() {
  return (
    <AppShell title="ZadLoop V3.1 Architecture & Verification Progress" breadcrumb="Progress">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-100 dark:divide-slate-800">
        {PHASES.map((p) => (
          <div key={p.id} className="p-5 flex items-start justify-between gap-4">
            <div className="space-y-1">
              <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                <span className="font-mono text-teal-700 dark:text-teal-400 mr-2">{p.id}</span>
                {p.title}
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400">{p.detail}</p>
            </div>
            <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
          </div>
        ))}
      </div>
    </AppShell>
  );
}
