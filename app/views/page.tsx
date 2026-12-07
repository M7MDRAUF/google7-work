'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Bookmark, Trash2 } from 'lucide-react';
import { AppShell } from '../../components/app-shell';
import { JobListView } from '../../components/job-list-view';
import { useAuth } from '../../components/providers';

interface SavedViewItem {
  id: string;
  name: string;
  filterStateJson: Record<string, unknown>;
  sortKey: string;
  sortDir: string;
  isSystemDefault: boolean;
}

export default function ViewsPage() {
  const { authFetch } = useAuth();
  const [views, setViews] = useState<SavedViewItem[]>([]);
  const [newName, setNewName] = useState('');
  const [creating, setCreating] = useState(false);

  const loadViews = useCallback(async () => {
    const res = await authFetch('/api/views');
    if (res.ok) {
      const data = (await res.json()) as { views: SavedViewItem[] };
      setViews(data.views ?? []);
    }
  }, [authFetch]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadViews();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadViews]);

  const createCustomView = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    setCreating(true);
    try {
      await authFetch('/api/views', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: newName.trim(),
          filterStateJson: { decision: ['MATCH', 'MATCH_E'], payPublished: 'yes' },
          sortKey: 'posted_at',
          sortDir: 'desc',
        }),
      });
      setNewName('');
      await loadViews();
    } finally {
      setCreating(false);
    }
  };

  const deleteView = async (id: string) => {
    await authFetch(`/api/views?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
    await loadViews();
  };

  return (
    <AppShell title="Saved Views & Closing Soon" breadcrumb="Saved Views">
      <div className="space-y-8">
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold">Saved Filter Views</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Includes built-in &ldquo;Posted ≤ 2h&rdquo; and &ldquo;Baseline (Not Notified)&rdquo; presets.
              </p>
            </div>
            <form onSubmit={createCustomView} className="flex items-center gap-2">
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Save new view name..."
                className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
              <button
                type="submit"
                disabled={creating}
                className="px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold whitespace-nowrap"
              >
                Save View
              </button>
            </form>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {views.map((v) => (
              <div
                key={v.id}
                className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3"
              >
                <div>
                  <div className="flex items-center gap-2 text-sm font-medium">
                    <Bookmark className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
                    <span>{v.name}</span>
                  </div>
                  <div className="text-xs font-mono text-slate-500 mt-1">
                    sort: {v.sortKey} ({v.sortDir}) · {JSON.stringify(v.filterStateJson)}
                  </div>
                </div>
                {!v.isSystemDefault && (
                  <button
                    type="button"
                    onClick={() => void deleteView(v.id)}
                    className="p-1.5 text-slate-400 hover:text-red-600"
                    aria-label="Delete saved view"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>

        <section className="space-y-3">
          <h2 className="text-base font-semibold">Closing Soon (Next 7 Days)</h2>
          <JobListView
            scope="closing_soon"
            subtitle="Open postings publishing an explicit application deadline within the next 7 days."
            defaultSortKey="posted_at"
          />
        </section>
      </div>
    </AppShell>
  );
}
