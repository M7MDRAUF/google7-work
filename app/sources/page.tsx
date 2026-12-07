'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Plus, RefreshCw } from 'lucide-react';
import { AppShell } from '../../components/app-shell';
import { useAuth } from '../../components/providers';

interface SourceRow {
  id: string;
  code: string;
  origin: string;
  companyName: string;
  rawUrl: string;
  host: string;
  atsFamily: string;
  accessMethod: string;
  disposition: string;
  dispositionReason: string;
  robotsState: string;
  tosState: string;
  tosNotes: string | null;
  supportsClosedOfflineHistory: boolean;
  health: string;
  lastSuccessAt: string | null;
  lastSuccessJobCount: number;
}

export default function SourcesPage() {
  const { authFetch } = useAuth();
  const [sources, setSources] = useState<SourceRow[]>([]);
  const [counts, setCounts] = useState<Array<{ disposition: string; count: number }>>([]);
  const [filterDisp, setFilterDisp] = useState('all');
  const [loading, setLoading] = useState(true);

  const [companyName, setCompanyName] = useState('');
  const [rawUrl, setRawUrl] = useState('');
  const [atsFamily, setAtsFamily] = useState('html_structured');
  const [adding, setAdding] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await authFetch('/api/sources');
      if (res.ok) {
        const data = (await res.json()) as {
          sources: SourceRow[];
          dispositionCounts: Array<{ disposition: string; count: number }>;
        };
        setSources(data.sources ?? []);
        setCounts(data.dispositionCounts ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, [authFetch]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdding(true);
    try {
      const res = await authFetch('/api/sources', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          companyName: companyName.trim(),
          rawUrl: rawUrl.trim(),
          atsFamily,
          disposition: 'pending_probe',
          dispositionReason: 'Added by owner via Sources Registry',
        }),
      });
      if (res.ok) {
        setCompanyName('');
        setRawUrl('');
        await load();
      }
    } finally {
      setAdding(false);
    }
  };

  const toggleDisposition = async (src: SourceRow, nextDisp: string) => {
    await authFetch('/api/sources', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: src.id,
        disposition: nextDisp,
        dispositionReason: `Owner changed disposition from ${src.disposition} to ${nextDisp}`,
      }),
    });
    await load();
  };

  const visible =
    filterDisp === 'all' ? sources : sources.filter((s) => s.disposition === filterDisp);

  return (
    <AppShell
      title="Career URLs & Sources Registry"
      breadcrumb="Sources Registry"
      actions={
        <button
          type="button"
          onClick={() => void load()}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Refresh
        </button>
      }
    >
      <div className="space-y-6">
        {/* Disposition Filter Bar (100% accounting, zero silent drops) */}
        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={() => setFilterDisp('all')}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium border ${
              filterDisp === 'all'
                ? 'bg-teal-700 text-white border-teal-700 dark:bg-teal-500 dark:text-slate-950'
                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
            }`}
          >
            All ({sources.length})
          </button>
          {counts.map((c) => (
            <button
              key={c.disposition}
              type="button"
              onClick={() => setFilterDisp(c.disposition)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium border ${
                filterDisp === c.disposition
                  ? 'bg-teal-700 text-white border-teal-700 dark:bg-teal-500 dark:text-slate-950'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
              }`}
            >
              {c.disposition} ({c.count})
            </button>
          ))}
        </div>

        {/* Add Custom Source Form */}
        <form
          onSubmit={handleAdd}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
        >
          <div>
            <label className="block text-xs font-medium mb-1">Company Name</label>
            <input
              type="text"
              required
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
              placeholder="e.g. Figma"
              className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Public Career / ATS URL</label>
            <input
              type="url"
              required
              value={rawUrl}
              onChange={(e) => setRawUrl(e.target.value)}
              placeholder="https://boards.greenhouse.io/..."
              className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Adapter Family</label>
            <select
              value={atsFamily}
              onChange={(e) => setAtsFamily(e.target.value)}
              className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            >
              <option value="greenhouse">greenhouse</option>
              <option value="lever">lever</option>
              <option value="ashby">ashby</option>
              <option value="smartrecruiters">smartrecruiters</option>
              <option value="workday">workday</option>
              <option value="html_structured">html_structured</option>
              <option value="jsonld">jsonld</option>
              <option value="manual">manual</option>
            </select>
          </div>
          <button
            type="submit"
            disabled={adding}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Source
          </button>
        </form>

        {/* Sources Table */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          {loading ? (
            <div className="p-6 text-xs text-slate-500">Loading registry...</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="px-4 py-2.5">Code / Company</th>
                    <th className="px-4 py-2.5">Host &amp; Adapter</th>
                    <th className="px-4 py-2.5">Disposition</th>
                    <th className="px-4 py-2.5">Compliance (robots / ToS)</th>
                    <th className="px-4 py-2.5">Closed Offline</th>
                    <th className="px-4 py-2.5">Health / Last Count</th>
                    <th className="px-4 py-2.5">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {visible.map((s) => (
                    <tr key={s.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="px-4 py-2.5">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          {s.companyName}
                        </div>
                        <div className="font-mono text-[11px] text-slate-500">
                          {s.code} · {s.origin}
                        </div>
                      </td>
                      <td className="px-4 py-2.5 font-mono">
                        <div>{s.host}</div>
                        <div className="text-[11px] text-slate-500">
                          {s.atsFamily} ({s.accessMethod})
                        </div>
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="font-mono font-semibold">{s.disposition}</div>
                        <div className="text-[11px] text-slate-500 max-w-xs">
                          {s.dispositionReason}
                        </div>
                      </td>
                      <td className="px-4 py-2.5 font-mono text-[11px]">
                        <div>robots: {s.robotsState}</div>
                        <div className="text-slate-500">tos: {s.tosState}</div>
                      </td>
                      <td className="px-4 py-2.5 text-[11px] font-mono">
                        {s.supportsClosedOfflineHistory ? 'Supported' : 'Not detectable'}
                      </td>
                      <td className="px-4 py-2.5 font-mono tabular-nums">
                        <div>{s.health}</div>
                        <div className="text-[11px] text-slate-500">
                          {s.lastSuccessJobCount} jobs
                        </div>
                      </td>
                      <td className="px-4 py-2.5">
                        {s.tosState === 'restricted_manual' ? (
                          <span className="text-[11px] text-slate-400">Manual-only</span>
                        ) : s.disposition === 'enabled' ? (
                          <button
                            type="button"
                            onClick={() => void toggleDisposition(s, 'disabled')}
                            className="text-xs text-red-700 dark:text-red-400 hover:underline"
                          >
                            Disable
                          </button>
                        ) : ['disabled', 'pending_probe'].includes(s.disposition) ? (
                          <button
                            type="button"
                            onClick={() => void toggleDisposition(s, 'enabled')}
                            className="text-xs text-teal-700 dark:text-teal-400 hover:underline"
                          >
                            Enable
                          </button>
                        ) : (
                          <span className="text-[11px] text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </AppShell>
  );
}
