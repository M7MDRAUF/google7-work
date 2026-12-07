'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Columns3, ExternalLink, List } from 'lucide-react';
import { AppShell } from '../../components/app-shell';
import { useAuth } from '../../components/providers';

interface TrackedJob {
  id: string;
  titleRaw: string;
  companyName: string;
  locationsRaw: string[];
  detailUrl: string;
  state: string;
  userState: {
    applicationStatus: string;
    applicationStatusAt: string | null;
    notes: string | null;
  };
}

interface AppEvent {
  id: number;
  jobId: string;
  fromStatus: string;
  toStatus: string;
  note: string | null;
  at: string;
}

const STAGES = ['saved', 'applied', 'interviewing', 'offer', 'rejected', 'withdrawn'] as const;

export default function TrackerPage() {
  const { authFetch } = useAuth();
  const [items, setItems] = useState<TrackedJob[]>([]);
  const [events, setEvents] = useState<AppEvent[]>([]);
  const [viewMode, setViewMode] = useState<'table' | 'board'>('board');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await authFetch('/api/tracker');
      if (res.ok) {
        const data = (await res.json()) as { items: TrackedJob[]; events: AppEvent[] };
        setItems(data.items ?? []);
        setEvents(data.events ?? []);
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

  const moveStage = async (jobId: string, applicationStatus: string) => {
    const res = await authFetch('/api/jobs', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jobId, applicationStatus }),
    });
    if (res.ok) await load();
  };

  return (
    <AppShell
      title="Application Tracker"
      breadcrumb="Tracker"
      actions={
        <div className="inline-flex items-center p-1 rounded-lg bg-slate-200/70 dark:bg-slate-800 text-xs">
          <button
            type="button"
            onClick={() => setViewMode('board')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-medium transition-colors ${
              viewMode === 'board'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <Columns3 className="w-3.5 h-3.5" />
            Board
          </button>
          <button
            type="button"
            onClick={() => setViewMode('table')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-medium transition-colors ${
              viewMode === 'table'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <List className="w-3.5 h-3.5" />
            Table
          </button>
        </div>
      }
    >
      <div className="space-y-6">
        {loading ? (
          <div className="p-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl text-xs text-slate-500">
            Loading tracked applications...
          </div>
        ) : items.length === 0 ? (
          <div className="p-10 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl text-center space-y-2">
            <div className="text-sm font-semibold">No tracked applications yet</div>
            <p className="text-xs text-slate-500">
              Mark any job as Saved or Applied from New Jobs, Baseline, or All Jobs to track it here.
            </p>
          </div>
        ) : viewMode === 'board' ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
            {STAGES.map((stage) => {
              const stageItems = items.filter((i) => i.userState.applicationStatus === stage);
              return (
                <div
                  key={stage}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 flex flex-col gap-3"
                >
                  <div className="flex items-center justify-between text-xs font-semibold border-b border-slate-100 dark:border-slate-800 pb-2">
                    <span className="capitalize">{stage}</span>
                    <span className="font-mono text-slate-500">{stageItems.length}</span>
                  </div>
                  <div className="space-y-2.5">
                    {stageItems.map((job) => (
                      <div
                        key={job.id}
                        className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 space-y-2"
                      >
                        <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 leading-snug">
                          {job.titleRaw}
                        </div>
                        <div className="text-xs text-slate-500">
                          {job.companyName}
                          {job.state === 'closed' ? ' · closed' : ''}
                        </div>
                        <div className="flex items-center justify-between gap-2 pt-1">
                          <select
                            value={job.userState.applicationStatus}
                            onChange={(e) => void moveStage(job.id, e.target.value)}
                            className="text-xs px-1.5 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 w-full"
                          >
                            {STAGES.map((s) => (
                              <option key={s} value={s}>
                                {s}
                              </option>
                            ))}
                            <option value="none">remove</option>
                          </select>
                          <a
                            href={job.detailUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-teal-700 dark:text-teal-400 shrink-0"
                            title="Open official job link"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="px-4 py-2.5">Role</th>
                  <th className="px-4 py-2.5">Company</th>
                  <th className="px-4 py-2.5">Location</th>
                  <th className="px-4 py-2.5">Posting State</th>
                  <th className="px-4 py-2.5">Stage</th>
                  <th className="px-4 py-2.5">Link</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {items.map((job) => (
                  <tr key={job.id}>
                    <td className="px-4 py-2.5 font-medium">{job.titleRaw}</td>
                    <td className="px-4 py-2.5">{job.companyName}</td>
                    <td className="px-4 py-2.5 text-slate-500">{job.locationsRaw.join('; ')}</td>
                    <td className="px-4 py-2.5 font-mono">{job.state}</td>
                    <td className="px-4 py-2.5">
                      <select
                        value={job.userState.applicationStatus}
                        onChange={(e) => void moveStage(job.id, e.target.value)}
                        className="text-xs px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                      >
                        {STAGES.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                        <option value="none">remove</option>
                      </select>
                    </td>
                    <td className="px-4 py-2.5">
                      <a
                        href={job.detailUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-teal-700 dark:text-teal-400 hover:underline"
                      >
                        Official
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Transition Audit History */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <h2 className="text-sm font-semibold mb-3">
            Application Transition Audit Log ({events.length})
          </h2>
          {events.length === 0 ? (
            <p className="text-xs text-slate-500">No stage transitions logged yet.</p>
          ) : (
            <div className="space-y-1.5 text-xs font-mono">
              {events.slice(0, 20).map((ev) => (
                <div key={ev.id} className="flex justify-between text-slate-600 dark:text-slate-400">
                  <span>
                    {ev.fromStatus} → <strong className="text-slate-900 dark:text-slate-100">{ev.toStatus}</strong>
                  </span>
                  <span>{new Date(ev.at).toLocaleString()}</span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </AppShell>
  );
}
