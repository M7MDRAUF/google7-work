'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Bell, CheckCheck, ExternalLink } from 'lucide-react';
import { AppShell } from '../../components/app-shell';
import { useAuth } from '../../components/providers';

interface NotifRow {
  id: string;
  state: string;
  channel: string;
  readAt: string | null;
  createdAt: string;
  payloadJson: {
    kind: string;
    title: string;
    summary: string;
    items?: Array<{
      title: string;
      company: string;
      locationLabel: string;
      postedAt: string | null;
      firstSeenAt: string;
      compensationLabel: string;
      eligibilityTags: string[];
      officialUrl: string | null;
    }>;
  };
}

interface RuleRow {
  id: string;
  name: string;
  enabled: boolean;
  priority: number;
  matchJson: Record<string, unknown>;
}

export default function NotificationsPage() {
  const { authFetch } = useAuth();
  const [notifs, setNotifs] = useState<NotifRow[]>([]);
  const [rules, setRules] = useState<RuleRow[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await authFetch('/api/notifications');
      if (res.ok) {
        const data = (await res.json()) as { notifications: NotifRow[]; rules: RuleRow[] };
        setNotifs(data.notifications ?? []);
        setRules(data.rules ?? []);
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

  const markAllRead = async () => {
    await authFetch('/api/notifications', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'mark_read', markAll: true }),
    });
    await load();
  };

  const toggleRule = async (ruleId: string, enabled: boolean) => {
    await authFetch('/api/notifications', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'toggle_rule', ruleId, enabled }),
    });
    await load();
  };

  return (
    <AppShell
      title="Notifications & Delivery Rules"
      breadcrumb="Notifications"
      actions={
        <button
          type="button"
          onClick={markAllRead}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium"
        >
          <CheckCheck className="w-3.5 h-3.5" />
          Mark all read
        </button>
      }
    >
      <div className="space-y-6">
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2">
            <Bell className="w-4 h-4 text-teal-700 dark:text-teal-400" />
            <h2 className="text-sm font-semibold">Structured Outbox Inbox ({notifs.length})</h2>
          </div>

          {loading ? (
            <div className="p-6 text-xs text-slate-500">Loading notifications...</div>
          ) : notifs.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              No notifications yet. Baseline activation runs are silent by design; truly new post-baseline matches and watchdog alerts appear here with posting date, pay, and verbatim eligibility tags.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {notifs.map((n) => (
                <div key={n.id} className="p-4 space-y-2">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <div className="text-sm font-semibold">{n.payloadJson.title}</div>
                      <div className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                        {n.payloadJson.summary}
                      </div>
                    </div>
                    <div className="text-xs font-mono text-slate-500 shrink-0 text-right">
                      <div>
                        {n.state} · {n.readAt ? 'read' : 'unread'}
                      </div>
                      <div>{new Date(n.createdAt).toLocaleString()}</div>
                    </div>
                  </div>
                  {n.payloadJson.items && n.payloadJson.items.length > 0 && (
                    <div className="pt-1 space-y-1 text-xs font-mono text-slate-600 dark:text-slate-400">
                      {n.payloadJson.items.map((item, idx) => (
                        <div key={idx} className="flex flex-wrap items-center gap-x-2">
                          <span>Posted: {item.postedAt ? new Date(item.postedAt).toLocaleDateString() : 'Date not published'}</span>
                          <span>·</span>
                          <span>First seen: {new Date(item.firstSeenAt).toLocaleString()}</span>
                          <span>·</span>
                          <span>{item.compensationLabel}</span>
                          <span>·</span>
                          <span>Tags: {item.eligibilityTags.join(', ')}</span>
                          {item.officialUrl && (
                            <a
                              href={item.officialUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-teal-700 dark:text-teal-400 hover:underline"
                            >
                              Apply <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
          <h2 className="text-sm font-semibold">Notification Rules</h2>
          {rules.map((r) => (
            <div
              key={r.id}
              className="flex items-center justify-between gap-4 py-2 border-b border-slate-100 dark:border-slate-800 last:border-b-0 text-xs"
            >
              <div>
                <div className="font-semibold text-slate-900 dark:text-slate-100">{r.name}</div>
                <div className="font-mono text-slate-500">{JSON.stringify(r.matchJson)}</div>
              </div>
              <button
                type="button"
                onClick={() => void toggleRule(r.id, !r.enabled)}
                className={`px-3 py-1 rounded-lg border text-xs font-medium ${
                  r.enabled
                    ? 'border-teal-600 text-teal-700 dark:text-teal-400'
                    : 'border-slate-300 dark:border-slate-700 text-slate-500'
                }`}
              >
                {r.enabled ? 'Enabled' : 'Disabled'}
              </button>
            </div>
          ))}
        </section>
      </div>
    </AppShell>
  );
}
