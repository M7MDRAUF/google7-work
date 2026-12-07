'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { AppShell } from '../../../components/app-shell';
import { useAuth } from '../../../components/providers';

interface TitleRow {
  id: number;
  code: string;
  sourceOrigin: string;
  family: string;
  titleText: string;
  expectedDecision: string;
  isSearchExpressionOnly: boolean;
  disposition: string;
  notes: string | null;
}

interface CompanyRow {
  id: string;
  canonicalName: string;
  hqState: string | null;
  hqCity: string | null;
  isStaffingAgency: boolean;
  rule: { ruleType: string; reason: string | null } | null;
}

export default function TitlesTaxonomyPage() {
  const { authFetch } = useAuth();
  const [titles, setTitles] = useState<TitleRow[]>([]);
  const [companies, setCompanies] = useState<CompanyRow[]>([]);
  const [titleText, setTitleText] = useState('');
  const [expectedDecision, setExpectedDecision] = useState('MATCH');

  const load = useCallback(async () => {
    const res = await authFetch('/api/taxonomy');
    if (res.ok) {
      const data = (await res.json()) as { titleVariants: TitleRow[]; companies: CompanyRow[] };
      setTitles(data.titleVariants ?? []);
      setCompanies(data.companies ?? []);
    }
  }, [authFetch]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const addTitle = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await authFetch('/api/taxonomy', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        kind: 'add_title_variant',
        titleText,
        expectedDecision,
      }),
    });
    if (res.ok) {
      setTitleText('');
      await load();
    }
  };

  const setCompanyRule = async (companyId: string, ruleType: string) => {
    await authFetch('/api/taxonomy', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'set_company_rule', companyId, ruleType }),
    });
    await load();
  };

  return (
    <AppShell title="Title Taxonomy & Company Rules" breadcrumb="Title Taxonomy">
      <div className="space-y-6">
        <form
          onSubmit={addTitle}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col sm:flex-row gap-3 items-end"
        >
          <div className="flex-1 w-full">
            <label className="block text-xs font-medium mb-1">Add Custom Title Variant</label>
            <input
              type="text"
              required
              value={titleText}
              onChange={(e) => setTitleText(e.target.value)}
              placeholder="e.g. Associate Platform Engineer"
              className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Expected Decision</label>
            <select
              value={expectedDecision}
              onChange={(e) => setExpectedDecision(e.target.value)}
              className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            >
              <option value="MATCH">MATCH</option>
              <option value="MATCH_E">MATCH_E</option>
              <option value="REVIEW">REVIEW</option>
              <option value="INTERN">INTERN</option>
              <option value="ADJ">ADJ</option>
              <option value="EXCLUDE">EXCLUDE</option>
            </select>
          </div>
          <button
            type="submit"
            className="px-4 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold whitespace-nowrap"
          >
            Add Variant
          </button>
        </form>

        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 text-sm font-semibold">
            Versioned Title Catalogue &amp; Data-Only Search Expressions ({titles.length})
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="px-4 py-2.5">Code</th>
                  <th className="px-4 py-2.5">Title / Expression</th>
                  <th className="px-4 py-2.5">Family</th>
                  <th className="px-4 py-2.5">Decision</th>
                  <th className="px-4 py-2.5">Origin / Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {titles.map((t) => (
                  <tr key={t.id}>
                    <td className="px-4 py-2 font-mono">{t.code}</td>
                    <td className="px-4 py-2 font-medium">{t.titleText}</td>
                    <td className="px-4 py-2 font-mono text-slate-500">{t.family}</td>
                    <td className="px-4 py-2 font-mono font-semibold">{t.expectedDecision}</td>
                    <td className="px-4 py-2 text-slate-500">
                      {t.sourceOrigin}
                      {t.isSearchExpressionOnly ? ' · search_expression_only (data-only)' : ''}
                      {t.notes ? ` · ${t.notes}` : ''}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 text-sm font-semibold">
            Employer Normalization &amp; Allow / Block / Watch Rules ({companies.length})
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="px-4 py-2.5">Employer</th>
                  <th className="px-4 py-2.5">HQ</th>
                  <th className="px-4 py-2.5">Staffing Flag</th>
                  <th className="px-4 py-2.5">Rule</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {companies.map((c) => (
                  <tr key={c.id}>
                    <td className="px-4 py-2 font-medium">{c.canonicalName}</td>
                    <td className="px-4 py-2 font-mono text-slate-500">
                      {[c.hqCity, c.hqState].filter(Boolean).join(', ') || '—'}
                    </td>
                    <td className="px-4 py-2 font-mono">{c.isStaffingAgency ? 'staffing' : 'direct'}</td>
                    <td className="px-4 py-2">
                      <select
                        value={c.rule?.ruleType ?? 'none'}
                        onChange={(e) => void setCompanyRule(c.id, e.target.value)}
                        className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                      >
                        <option value="none">Default</option>
                        <option value="watch">Watch</option>
                        <option value="allow">Allow</option>
                        <option value="block">Block</option>
                      </select>
                    </td>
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
