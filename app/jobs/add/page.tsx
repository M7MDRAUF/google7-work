'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, PlusCircle, SearchCheck } from 'lucide-react';
import { AppShell } from '../../../components/app-shell';
import { useAuth } from '../../../components/providers';

interface RecallAuditData {
  audits: Array<{
    id: string;
    submittedUrl: string;
    alreadyFoundBySystem: boolean;
    missReasonCode: string | null;
    missReasonDetail: string;
    createdAt: string;
  }>;
  summary: {
    totalAudited: number;
    alreadyFoundBySystem: number;
    missedBySystem: number;
    recallRatePct: number | null;
  };
}

export default function AddJobPage() {
  const { authFetch } = useAuth();
  const [url, setUrl] = useState('');
  const [titleOverride, setTitleOverride] = useState('');
  const [companyOverride, setCompanyOverride] = useState('');
  const [locationOverride, setLocationOverride] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [resultMsg, setResultMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [auditData, setAuditData] = useState<RecallAuditData | null>(null);

  const loadAudits = useCallback(async () => {
    const res = await authFetch('/api/jobs/add');
    if (res.ok) setAuditData((await res.json()) as RecallAuditData);
  }, [authFetch]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadAudits();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadAudits]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setResultMsg(null);
    setErrorMsg(null);
    try {
      const res = await authFetch('/api/jobs/add', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: url.trim(),
          titleOverride: titleOverride.trim() || undefined,
          companyOverride: companyOverride.trim() || undefined,
          locationOverride: locationOverride.trim() || undefined,
          notes: notes.trim() || undefined,
        }),
      });
      const json = (await res.json()) as {
        alreadyFound?: boolean;
        audit?: { missReasonCode: string; missReasonDetail: string };
        error?: { message: string };
      };
      if (!res.ok) {
        setErrorMsg(json.error?.message ?? 'Submission failed.');
      } else {
        setResultMsg(
          json.alreadyFound
            ? `Recall Audit: Already caught by ZadLoop! (${json.audit?.missReasonDetail ?? ''})`
            : `Submitted & audited (${json.audit?.missReasonCode ?? 'RECORDED'}): ${json.audit?.missReasonDetail ?? ''}`
        );
        setUrl('');
        setTitleOverride('');
        setCompanyOverride('');
        setLocationOverride('');
        setNotes('');
        await loadAudits();
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AppShell title="Add Job by URL & Recall Audit" breadcrumb="Add URL & Recall Audit">
      <div className="space-y-6">
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 max-w-3xl">
          <div className="flex items-start gap-2.5 mb-4">
            <PlusCircle className="w-5 h-5 text-teal-700 dark:text-teal-400 shrink-0 mt-0.5" />
            <div>
              <h2 className="text-base font-semibold">Submit a Job URL</h2>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                Manually-found LinkedIn, Indeed, Glassdoor, Wellfound, Jobright, or Built In links
                are saved without automated scraping. Every submission runs an automatic Recall
                Audit checking whether ZadLoop already caught it and diagnosing why if missed.
              </p>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-medium mb-1">Official Job Posting URL *</label>
              <input
                type="url"
                required
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://boards.greenhouse.io/company/jobs/12345"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Title (optional override)</label>
                <input
                  type="text"
                  value={titleOverride}
                  onChange={(e) => setTitleOverride(e.target.value)}
                  placeholder="Software Engineer I"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Company (optional)</label>
                <input
                  type="text"
                  value={companyOverride}
                  onChange={(e) => setCompanyOverride(e.target.value)}
                  placeholder="e.g. Stripe"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Location (optional)</label>
                <input
                  type="text"
                  value={locationOverride}
                  onChange={(e) => setLocationOverride(e.target.value)}
                  placeholder="Seattle, WA"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">Notes (optional)</label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Where you spotted this posting or referral notes..."
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
            </div>

            {errorMsg && (
              <div className="p-3 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300">
                {errorMsg}
              </div>
            )}
            {resultMsg && (
              <div className="p-3 rounded-lg border border-teal-200 dark:border-teal-900 bg-teal-50 dark:bg-teal-950/40 text-xs text-teal-800 dark:text-teal-200 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{resultMsg}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2.5 rounded-lg bg-teal-700 hover:bg-teal-800 dark:bg-teal-500 dark:hover:bg-teal-400 text-white dark:text-slate-950 text-xs font-semibold disabled:opacity-50"
            >
              {submitting ? 'Validating & Auditing...' : 'Submit URL & Run Recall Audit'}
            </button>
          </form>
        </section>

        {/* Recall Audit Ledger */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <SearchCheck className="w-4 h-4 text-teal-700 dark:text-teal-400" />
              <h2 className="text-sm font-semibold">System Recall Audit Log</h2>
            </div>
            <div className="text-xs font-mono text-slate-600 dark:text-slate-400">
              Audited: {auditData?.summary.totalAudited ?? 0} · Caught:{' '}
              {auditData?.summary.alreadyFoundBySystem ?? 0} · Missed:{' '}
              {auditData?.summary.missedBySystem ?? 0}
              {auditData?.summary.recallRatePct !== null && auditData?.summary.recallRatePct !== undefined
                ? ` · Recall: ${auditData.summary.recallRatePct}%`
                : ''}
            </div>
          </div>

          {(auditData?.audits.length ?? 0) === 0 ? (
            <div className="p-6 text-xs text-slate-500">
              No manual submissions audited yet. Paste any job you discover manually above to track
              system recall and root-cause gaps.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {auditData!.audits.map((a) => (
                <div key={a.id} className="p-4 space-y-1">
                  <div className="flex items-center justify-between gap-3">
                    <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {a.submittedUrl}
                    </span>
                    <span
                      className={`font-mono shrink-0 ${
                        a.alreadyFoundBySystem
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      {a.alreadyFoundBySystem ? 'CAUGHT' : a.missReasonCode ?? 'MISSED'}
                    </span>
                  </div>
                  <div className="text-slate-600 dark:text-slate-400">{a.missReasonDetail}</div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </AppShell>
  );
}
