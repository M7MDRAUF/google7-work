'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { AppShell } from '../../../components/app-shell';
import { useAuth } from '../../../components/providers';

interface SuggestionRow {
  id: string;
  companyName: string;
  suggestedUrl: string;
  host: string;
  detectedFamily: string | null;
  status: string;
  rationale: string | null;
  createdAt: string;
}

export default function SourceSuggestionsPage() {
  const { authFetch } = useAuth();
  const [rows, setRows] = useState<SuggestionRow[]>([]);
  const [companyName, setCompanyName] = useState('');
  const [suggestedUrl, setSuggestedUrl] = useState('');
  const [rationale, setRationale] = useState('');

  const load = useCallback(async () => {
    const res = await authFetch('/api/sources/suggestions');
    if (res.ok) {
      const data = (await res.json()) as { suggestions: SuggestionRow[] };
      setRows(data.suggestions ?? []);
    }
  }, [authFetch]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const submitSuggestion = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await authFetch('/api/sources/suggestions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ companyName, suggestedUrl, rationale }),
    });
    if (res.ok) {
      setCompanyName('');
      setSuggestedUrl('');
      setRationale('');
      await load();
    }
  };

  const decide = async (id: string, decision: 'approved' | 'rejected') => {
    await authFetch('/api/sources/suggestions', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, decision }),
    });
    await load();
  };

  return (
    <AppShell title="Source Suggestions Queue" breadcrumb="Source Suggestions">
      <div className="space-y-6">
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Candidate employer career pages are never auto-enabled. Approving a suggestion registers it
          as <code className="font-mono">pending_probe</code> for robots.txt and ToS verification.
        </p>

        <form
          onSubmit={submitSuggestion}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
        >
          <div>
            <label className="block text-xs font-medium mb-1">Company</label>
            <input
              type="text"
              required
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
              placeholder="e.g. Remitly"
              className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Career URL</label>
            <input
              type="url"
              required
              value={suggestedUrl}
              onChange={(e) => setSuggestedUrl(e.target.value)}
              placeholder="https://..."
              className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Rationale</label>
            <input
              type="text"
              value={rationale}
              onChange={(e) => setRationale(e.target.value)}
              placeholder="Seattle HQ SWE hiring"
              className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            />
          </div>
          <button
            type="submit"
            className="px-4 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold"
          >
            Queue Suggestion
          </button>
        </form>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-100 dark:divide-slate-800">
          {rows.length === 0 ? (
            <div className="p-6 text-xs text-slate-500">No source suggestions queued.</div>
          ) : (
            rows.map((r) => (
              <div key={r.id} className="p-4 flex items-center justify-between gap-4 text-xs">
                <div>
                  <div className="font-semibold text-sm">{r.companyName}</div>
                  <div className="font-mono text-slate-500">{r.suggestedUrl}</div>
                  {r.rationale && <div className="text-slate-500 mt-0.5">{r.rationale}</div>}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="font-mono">{r.status}</span>
                  {r.status === 'pending' && (
                    <>
                      <button
                        type="button"
                        onClick={() => void decide(r.id, 'approved')}
                        className="px-2.5 py-1 rounded-lg bg-teal-700 text-white font-medium"
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        onClick={() => void decide(r.id, 'rejected')}
                        className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700"
                      >
                        Reject
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </AppShell>
  );
}
