'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { CheckCheck, Clock, Info, RefreshCw } from 'lucide-react';
import { AppShell } from '../../components/app-shell';
import { useAuth } from '../../components/providers';

interface MissedData {
  downtimeWindows: Array<{
    id: string;
    gapStart: string;
    gapEnd: string;
    gapSeconds: number;
    missedSlots: number;
    detectionReason: string;
    catchUpRunId: string | null;
    recoveredNewCount: number;
    closedOfflineCount: number;
  }>;
  catchUpJobs: Array<{
    event: { id: number; kind: string; createdAt: string };
    job: {
      id: string;
      titleRaw: string;
      companyName: string;
      locationsRaw: string[];
      detailUrl: string;
    };
  }>;
  closedWhileOffline: {
    items: Array<{
      job: {
        id: string;
        titleRaw: string;
        companyName: string;
        closedAt: string | null;
      };
    }>;
    detectableSources: Array<{ code: string; companyName: string; atsFamily: string }>;
    notDetectableSourcesCount: number;
    disclaimer: string;
  };
  sinceLastVisit: {
    lastAcknowledgedEventId: number;
    latestEventId: number;
    items: Array<{
      event: { id: number; kind: string; createdAt: string };
      job: {
        id: string;
        titleRaw: string;
        companyName: string;
        locationsRaw: string[];
        detailUrl: string;
      };
    }>;
  };
}

export default function MissedPage() {
  const { authFetch } = useAuth();
  const [data, setData] = useState<MissedData | null>(null);
  const [loading, setLoading] = useState(true);
  const [marking, setMarking] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await authFetch('/api/missed');
      if (res.ok) setData((await res.json()) as MissedData);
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

  const markAllSeen = async () => {
    setMarking(true);
    try {
      const res = await authFetch('/api/missed', { method: 'POST' });
      if (res.ok) await load();
    } finally {
      setMarking(false);
    }
  };

  return (
    <AppShell
      title="Missed While Offline & Since Last Visit"
      breadcrumb="Missed While Offline"
      actions={
        <>
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
          <button
            type="button"
            disabled={marking || (data?.sinceLastVisit.items.length ?? 0) === 0}
            onClick={markAllSeen}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 dark:bg-teal-500 dark:hover:bg-teal-400 text-white dark:text-slate-950 text-xs font-semibold disabled:opacity-50"
          >
            <CheckCheck className="w-3.5 h-3.5" />
            {marking ? 'Updating cursor...' : 'Mark all as seen'}
          </button>
        </>
      }
    >
      <div className="space-y-6">
        {/* Since Your Last Visit (Cursor NEVER auto-advances on GET) */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold">
                Since Your Last Visit ({data?.sinceLastVisit.items.length ?? 0} unseen events)
              </h2>
              <p className="text-xs text-slate-500 font-mono mt-0.5">
                Cursor ID: #{data?.sinceLastVisit.lastAcknowledgedEventId ?? 0} · Latest Event: #
                {data?.sinceLastVisit.latestEventId ?? 0} (read-only until you click Mark all as seen)
              </p>
            </div>
          </div>

          {loading ? (
            <div className="p-6 text-xs text-slate-500">Loading unseen events...</div>
          ) : (data?.sinceLastVisit.items.length ?? 0) === 0 ? (
            <div className="p-6 text-xs text-slate-500">
              You are caught up — zero unacknowledged new-job events since your last cursor update.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {data!.sinceLastVisit.items.map((item) => (
                <div key={item.event.id} className="px-5 py-3 flex items-center justify-between gap-4">
                  <div>
                    <div className="text-sm font-medium">{item.job.titleRaw}</div>
                    <div className="text-xs text-slate-500">
                      {item.job.companyName} · {item.job.locationsRaw.join('; ')} ·{' '}
                      <span className="font-mono">{item.event.kind}</span>
                    </div>
                  </div>
                  <a
                    href={item.job.detailUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline whitespace-nowrap"
                  >
                    Open Official →
                  </a>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Downtime Windows */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2">
            <Clock className="w-4 h-4 text-slate-500" />
            <h2 className="text-sm font-semibold">
              Downtime Catch-Up Windows ({data?.downtimeWindows.length ?? 0})
            </h2>
          </div>

          {(data?.downtimeWindows.length ?? 0) === 0 ? (
            <div className="p-6 text-xs text-slate-500">
              No downtime gaps exceeding 2h + 5m recorded yet. Run the 5h Catch-Up Drill from the
              Dashboard or Scheduler page to verify catch-up recovery.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="px-4 py-2.5">Reason</th>
                    <th className="px-4 py-2.5">Gap Duration</th>
                    <th className="px-4 py-2.5">Missed 2h Slots</th>
                    <th className="px-4 py-2.5">Recovered New</th>
                    <th className="px-4 py-2.5">Closed Offline</th>
                    <th className="px-4 py-2.5">Window End</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
                  {data!.downtimeWindows.map((w) => (
                    <tr key={w.id}>
                      <td className="px-4 py-2.5 font-sans">{w.detectionReason}</td>
                      <td className="px-4 py-2.5">{(w.gapSeconds / 3600).toFixed(1)}h</td>
                      <td className="px-4 py-2.5">{w.missedSlots}</td>
                      <td className="px-4 py-2.5 text-teal-700 dark:text-teal-400 font-semibold">
                        {w.recoveredNewCount}
                      </td>
                      <td className="px-4 py-2.5">{w.closedOfflineCount}</td>
                      <td className="px-4 py-2.5">{new Date(w.gapEnd).toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Closed While Offline (Honest W-18 Capability Boundary) */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
          <div className="flex items-start gap-2.5">
            <Info className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
            <div>
              <h2 className="text-sm font-semibold">
                Closed While You Were Offline (Informational)
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
                {data?.closedWhileOffline.disclaimer}
              </p>
            </div>
          </div>

          <div className="text-xs font-mono text-slate-600 dark:text-slate-400 pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap gap-x-4 gap-y-1">
            <span>
              Detectable archive sources:{' '}
              {data?.closedWhileOffline.detectableSources.map((s) => s.companyName).join(', ') ||
                'None'}
            </span>
            <span>·</span>
            <span>
              Live-only boards (&ldquo;Not detectable for this source&rdquo;):{' '}
              {data?.closedWhileOffline.notDetectableSourcesCount ?? 0}
            </span>
          </div>

          {(data?.closedWhileOffline.items.length ?? 0) === 0 ? (
            <p className="text-xs text-slate-500">
              No archived closed-while-offline postings recorded yet.
            </p>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {data!.closedWhileOffline.items.map((row) => (
                <li key={row.job.id} className="py-2 flex justify-between">
                  <span>
                    {row.job.titleRaw} — {row.job.companyName}
                  </span>
                  <span className="font-mono text-slate-500">
                    closed {row.job.closedAt ? new Date(row.job.closedAt).toLocaleDateString() : 'offline'}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </AppShell>
  );
}
