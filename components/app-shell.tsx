'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { motion } from 'motion/react';
import {
  Activity,
  AlertTriangle,
  Archive,
  Bell,
  Bookmark,
  Briefcase,
  CheckCircle2,
  Clock,
  Compass,
  FileCheck2,
  FolderKanban,
  Gauge,
  Globe,
  GraduationCap,
  History,
  Inbox,
  LayoutDashboard,
  ListChecks,
  LogIn,
  LogOut,
  MapPin,
  Menu,
  Moon,
  Play,
  PlusCircle,
  Settings,
  ShieldAlert,
  SlidersHorizontal,
  Sun,
  Tag,
  X,
} from 'lucide-react';
import { useAuth, useTheme } from './providers';

interface NavGroup {
  label: string;
  items: Array<{
    href: string;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }>;
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Discover',
    items: [
      { href: '/', label: 'Dashboard', icon: LayoutDashboard },
      { href: '/jobs/new', label: 'New Jobs', icon: Compass },
      { href: '/jobs/baseline', label: 'Baseline (Not Notified)', icon: Archive },
      { href: '/jobs', label: 'All Jobs', icon: Briefcase },
      { href: '/jobs/review', label: 'Review Queue', icon: Inbox },
      { href: '/internships', label: 'Internships', icon: GraduationCap },
      { href: '/missed', label: 'Missed While Offline', icon: History },
    ],
  },
  {
    label: 'Track',
    items: [
      { href: '/tracker', label: 'Application Tracker', icon: FolderKanban },
      { href: '/jobs/add', label: 'Add URL & Recall Audit', icon: PlusCircle },
      { href: '/views', label: 'Saved Views & Closing', icon: Bookmark },
      { href: '/notifications', label: 'Notifications', icon: Bell },
    ],
  },
  {
    label: 'Operations',
    items: [
      { href: '/runs', label: 'Runs & Live Console', icon: Activity },
      { href: '/sources', label: 'Sources Registry', icon: Globe },
      { href: '/sources/suggestions', label: 'Source Suggestions', icon: ListChecks },
      { href: '/scheduler', label: 'Scheduler & Catch-Up', icon: Clock },
      { href: '/rate-limits', label: 'Rate Limits (429)', icon: Gauge },
      { href: '/errors', label: 'Error Ledger', icon: AlertTriangle },
      { href: '/health', label: 'System Health', icon: ShieldAlert },
    ],
  },
  {
    label: 'Reference',
    items: [
      { href: '/taxonomy/titles', label: 'Title Taxonomy', icon: Tag },
      { href: '/taxonomy/geography', label: 'Puget Sound Geography', icon: MapPin },
      { href: '/evidence', label: 'Evidence & Preflight', icon: FileCheck2 },
      { href: '/progress', label: 'Verification Progress', icon: CheckCircle2 },
      { href: '/settings', label: 'Settings & Audit', icon: Settings },
    ],
  },
];

export function AppShell({
  title,
  breadcrumb,
  actions,
  children,
}: {
  title: string;
  breadcrumb?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, loading, localOwnerMode, authError, signInWithGoogle, logout, authFetch } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [runningManual, setRunningManual] = useState(false);
  const [quickRunError, setQuickRunError] = useState<string | null>(null);

  const isAuthenticated = Boolean(user || localOwnerMode);

  const handleQuickRun = async () => {
    setRunningManual(true);
    setQuickRunError(null);
    try {
      const res = await authFetch('/api/runs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'manual' }),
      });
      if (res.ok) {
        const data = (await res.json()) as { runId?: string };
        if (data.runId) {
          router.push(`/runs/${data.runId}/live`);
          return;
        }
        setQuickRunError('Run started, but no run identifier was returned.');
      } else {
        const errBody = (await res.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        setQuickRunError(
          errBody?.error?.message ?? `Could not start discovery run (HTTP ${res.status}).`
        );
      }
    } catch (err: unknown) {
      setQuickRunError(
        err instanceof Error ? err.message : 'Network error while starting discovery run.'
      );
    } finally {
      setRunningManual(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-[#0B1120]">
        <div className="text-sm text-slate-500 dark:text-slate-400">Loading ZadLoop workspace...</div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-[#0B1120] text-slate-900 dark:text-slate-100">
        <header className="flex items-center justify-between gap-8 px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <span className="text-lg font-bold tracking-tight whitespace-nowrap shrink-0">ZadLoop</span>
          <div className="flex items-center gap-4 shrink-0">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle light or dark mode"
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
            </button>
          </div>
        </header>

        <main className="flex-1 flex items-center justify-center px-6 py-16">
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.25 }}
            className="w-full max-w-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8"
          >
            <p className="text-xs font-medium text-teal-700 dark:text-teal-400 mb-2">
              Greater Seattle &amp; Puget Sound · Deterministic Discovery
            </p>
            <h1 className="text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-50 mb-3">
              Zero-LLM Early-Career Job Discovery
            </h1>
            <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300 mb-6">
              ZadLoop polls public ATS boards and Seattle employer career endpoints every 2 hours using
              deterministic title matching, versioned Sound Transit GTFS geography, verbatim
              citizenship/sponsorship extraction, and PostgreSQL-backed catch-up recovery.
            </p>

            <div className="border-t border-slate-200 dark:border-slate-800 pt-5 mb-6 text-xs text-slate-600 dark:text-slate-400 space-y-2">
              <div>Every 2 hours · 36+ registered sources · Full robots.txt &amp; Retry-After governance</div>
              <div>Local Docker Compose primary runtime · Cloud SQL PostgreSQL preview</div>
            </div>

            {authError && (
              <div className="mb-4 p-3 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300">
                {authError}
              </div>
            )}

            <button
              type="button"
              onClick={signInWithGoogle}
              className="w-full flex items-center justify-center gap-2 px-5 py-3 rounded-lg bg-teal-700 hover:bg-teal-800 dark:bg-teal-500 dark:hover:bg-teal-400 text-white dark:text-slate-950 font-semibold text-sm transition-colors whitespace-nowrap"
            >
              <LogIn className="w-4 h-4" />
              Sign in with Google to open workspace
            </button>
          </motion.div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-[#0B1120] text-slate-900 dark:text-slate-100">
      {/* Desktop Sidebar (256px) */}
      <aside className="hidden lg:flex lg:flex-col w-64 shrink-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="h-14 px-5 flex items-center justify-between border-b border-slate-200 dark:border-slate-800">
          <Link
            href="/"
            className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-50 whitespace-nowrap"
          >
            ZadLoop
          </Link>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-6">
          {NAV_GROUPS.map((group) => (
            <div key={group.label}>
              <div className="px-2 mb-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400">
                {group.label}
              </div>
              <ul className="space-y-0.5">
                {group.items.map((item) => {
                  const active =
                    item.href === '/'
                      ? pathname === '/'
                      : pathname === item.href ||
                        (item.href !== '/jobs' && pathname.startsWith(`${item.href}/`));
                  const Icon = item.icon;
                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        className={`flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-sm transition-colors whitespace-nowrap ${
                          active
                            ? 'bg-teal-50 dark:bg-teal-950/60 text-teal-800 dark:text-teal-300 font-semibold'
                            : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
                        }`}
                      >
                        <Icon className="w-4 h-4 shrink-0" />
                        <span className="truncate">{item.label}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>

        <div className="p-4 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
          <div className="truncate font-medium text-slate-700 dark:text-slate-300">
            {user?.email ?? 'Local Docker Owner'}
          </div>
          <div className="mt-0.5">Zero-LLM · 2h Puget Sound Cadence</div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/50"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 w-72 max-w-[85vw] bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 flex flex-col">
            <div className="h-14 px-4 flex items-center justify-between border-b border-slate-200 dark:border-slate-800">
              <span className="text-lg font-bold tracking-tight">ZadLoop</span>
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
                aria-label="Close navigation"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
              {NAV_GROUPS.map((group) => (
                <div key={group.label}>
                  <div className="px-2 mb-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400">
                    {group.label}
                  </div>
                  <ul className="space-y-0.5">
                    {group.items.map((item) => {
                      const Icon = item.icon;
                      return (
                        <li key={item.href}>
                          <Link
                            href={item.href}
                            onClick={() => setMobileOpen(false)}
                            className="flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-sm text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            <Icon className="w-4 h-4 shrink-0" />
                            <span>{item.label}</span>
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-14 px-4 sm:px-6 flex items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 sticky top-0 z-20">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
              aria-label="Open navigation"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="text-sm text-slate-500 dark:text-slate-400 truncate">
              <Link href="/" className="hover:text-slate-900 dark:hover:text-slate-100">
                ZadLoop
              </Link>
              <span className="mx-2">/</span>
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                {breadcrumb ?? title}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={handleQuickRun}
              disabled={runningManual}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 dark:bg-teal-500 dark:hover:bg-teal-400 text-white dark:text-slate-950 text-xs font-semibold transition-colors whitespace-nowrap disabled:opacity-60"
            >
              <Play className="w-3.5 h-3.5" />
              {runningManual ? 'Running...' : 'Run Discovery'}
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle light or dark theme"
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
            </button>

            {user && (
              <button
                type="button"
                onClick={logout}
                aria-label="Sign out"
                title={`Sign out (${user.email ?? ''})`}
                className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                <LogOut className="w-4 h-4" />
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-6 max-w-[1440px] w-full mx-auto">
          {quickRunError && (
            <div className="mb-4 p-3.5 rounded-xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 text-xs text-red-800 dark:text-red-200 flex items-center justify-between gap-3">
              <span>{quickRunError}</span>
              <button
                type="button"
                onClick={() => setQuickRunError(null)}
                className="text-red-700 dark:text-red-300 font-semibold hover:underline whitespace-nowrap"
              >
                Dismiss
              </button>
            </div>
          )}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6">
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
                {title}
              </h1>
            </div>
            {actions && <div className="flex items-center gap-2 flex-wrap">{actions}</div>}
          </div>

          <motion.div
            key={pathname}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18 }}
          >
            {children}
          </motion.div>
        </main>
      </div>
    </div>
  );
}
