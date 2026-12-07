'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Save } from 'lucide-react';
import { AppShell } from '../../components/app-shell';
import { useAuth } from '../../components/providers';

interface SettingsState {
  quietStartPt: string;
  quietEndPt: string;
  maxPerHour: number;
  maxPerDay: number;
  notifyReopened: boolean;
  notifyReposts: boolean;
  notifyNewlyEligible: boolean;
  adjacentFamiliesEnabled: boolean;
  extendedRingEnabled: boolean;
  staffingDefault: 'review' | 'normal' | 'hide';
  closingSoonDays: number;
  payPublishedOnly: boolean;
}

interface AuditRow {
  id: number;
  at: string;
  actor: string;
  settingKey: string;
  reason: string | null;
}

export default function SettingsPage() {
  const { authFetch } = useAuth();
  const [settings, setSettings] = useState<SettingsState | null>(null);
  const [audit, setAudit] = useState<AuditRow[]>([]);
  const [saving, setSaving] = useState(false);
  const [reevalMsg, setReevalMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await authFetch('/api/settings');
    if (res.ok) {
      const data = (await res.json()) as { settings: SettingsState; audit: AuditRow[] };
      setSettings(data.settings);
      setAudit(data.audit ?? []);
    }
  }, [authFetch]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    setSaving(true);
    try {
      const res = await authFetch('/api/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(settings),
      });
      if (res.ok) await load();
    } finally {
      setSaving(false);
    }
  };

  const handleReevaluate = async () => {
    setReevalMsg('Re-evaluating all indexed jobs...');
    const res = await authFetch('/api/runs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'reevaluate' }),
    });
    if (res.ok) {
      const json = (await res.json()) as { evaluated: number; newlyEligible: number };
      setReevalMsg(
        `Re-evaluated ${json.evaluated} jobs deterministically (${json.newlyEligible} newly eligible events recorded).`
      );
    }
  };

  return (
    <AppShell
      title="Policy, Notifications & Settings Audit"
      breadcrumb="Settings"
      actions={
        <button
          type="button"
          onClick={handleReevaluate}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Re-evaluate Indexed Jobs
        </button>
      }
    >
      <div className="space-y-6">
        {reevalMsg && (
          <div className="p-3 rounded-lg border border-teal-200 dark:border-teal-800 bg-teal-50 dark:bg-teal-950/40 text-xs text-teal-800 dark:text-teal-200">
            {reevalMsg}
          </div>
        )}

        {settings && (
          <form
            onSubmit={handleSave}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5 max-w-3xl"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium mb-1">Quiet Hours Start (PT)</label>
                <input
                  type="text"
                  value={settings.quietStartPt}
                  onChange={(e) => setSettings({ ...settings, quietStartPt: e.target.value })}
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Quiet Hours End (PT)</label>
                <input
                  type="text"
                  value={settings.quietEndPt}
                  onChange={(e) => setSettings({ ...settings, quietEndPt: e.target.value })}
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Max Notifications / Hour</label>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={settings.maxPerHour}
                  onChange={(e) => setSettings({ ...settings, maxPerHour: Number(e.target.value) })}
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Max Notifications / Day</label>
                <input
                  type="number"
                  min={1}
                  max={500}
                  value={settings.maxPerDay}
                  onChange={(e) => setSettings({ ...settings, maxPerDay: Number(e.target.value) })}
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Staffing Agency Default</label>
                <select
                  value={settings.staffingDefault}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      staffingDefault: e.target.value as SettingsState['staffingDefault'],
                    })
                  }
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                >
                  <option value="review">Route to Review Queue (default)</option>
                  <option value="normal">Treat as normal</option>
                  <option value="hide">Exclude / hide</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Closing Soon Window (days)</label>
                <input
                  type="number"
                  min={1}
                  max={60}
                  value={settings.closingSoonDays}
                  onChange={(e) =>
                    setSettings({ ...settings, closingSoonDays: Number(e.target.value) })
                  }
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
              </div>
            </div>

            <div className="space-y-2.5 pt-3 border-t border-slate-100 dark:border-slate-800 text-xs">
              {[
                ['adjacentFamiliesEnabled', 'Include Adjacent Title Families (Security/QA/IT Support) as MATCH'],
                ['extendedRingEnabled', 'Enable Extended Geography Ring (Olympia, Lacey, Tumwater, Marysville)'],
                ['notifyReposts', 'Notify on detected possible reposts'],
                ['notifyReopened', 'Notify when closed postings reopen'],
                ['payPublishedOnly', 'Default filter to pay-published postings only'],
              ].map(([key, label]) => (
                <label key={key} className="flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(settings[key as keyof SettingsState])}
                    onChange={(e) =>
                      setSettings({ ...settings, [key]: e.target.checked })
                    }
                    className="rounded border-slate-300 text-teal-700"
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>

            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold"
            >
              <Save className="w-3.5 h-3.5" />
              {saving ? 'Saving...' : 'Save Settings'}
            </button>
          </form>
        )}

        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <h2 className="text-sm font-semibold mb-3">Settings &amp; Governance Audit Trail ({audit.length})</h2>
          {audit.length === 0 ? (
            <p className="text-xs text-slate-500">No configuration changes audited yet.</p>
          ) : (
            <div className="space-y-2 text-xs font-mono">
              {audit.map((a) => (
                <div key={a.id} className="flex justify-between gap-4 text-slate-600 dark:text-slate-400">
                  <span>
                    {a.settingKey} by {a.actor} {a.reason ? `(${a.reason})` : ''}
                  </span>
                  <span className="shrink-0">{new Date(a.at).toLocaleString()}</span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </AppShell>
  );
}
