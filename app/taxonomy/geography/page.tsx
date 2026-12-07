'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { AppShell } from '../../../components/app-shell';
import { useAuth } from '../../../components/providers';

interface GeoPlaceRow {
  id: number;
  code: string;
  name: string;
  county: string;
  placeKind: string;
  geoClass: string;
  corridorTag: string | null;
  status: string;
  ferryRequired: boolean;
  extendedRing: boolean;
  sourceRef: string;
  asOfDate: string;
}

export default function GeographyTaxonomyPage() {
  const { authFetch } = useAuth();
  const [places, setPlaces] = useState<GeoPlaceRow[]>([]);
  const [county, setCounty] = useState('all');

  const load = useCallback(async () => {
    const res = await authFetch('/api/taxonomy');
    if (res.ok) {
      const data = (await res.json()) as { geoPlaces: GeoPlaceRow[] };
      setPlaces(data.geoPlaces ?? []);
    }
  }, [authFetch]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const visible = county === 'all' ? places : places.filter((p) => p.county === county);

  return (
    <AppShell title="Versioned Puget Sound & Sound Transit GTFS Geography" breadcrumb="Geography">
      <div className="space-y-5">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 text-xs text-slate-600 dark:text-slate-300 space-y-1.5">
          <div className="font-semibold text-slate-900 dark:text-slate-100">
            Versioned Geographic Policy (DEC-GEO-02 / W-11 / W-12)
          </div>
          <p>
            Includes active 1 Line Federal Way Extension stations (Dec 6, 2025: Kent Des Moines,
            Star Lake, Federal Way Downtown) and 2 Line Crosslake Connection stations (Mar 28,
            2026: Mercer Island, Judkins Park). Future stations (Pinehurst, Stride S1–S3) are tagged{' '}
            <code className="font-mono">future</code> and never upgrade geography class.
          </p>
          <p>
            False-positive guards reject Perth WA (Australia), Vancouver WA (Clark County),
            Vancouver BC, Washington D.C., Bellevue NE, Redmond OR, Everett MA, and Kent OH.
            Multi-location postings containing a Puget Sound hub are included with{' '}
            <code className="font-mono">multi_location</code>; Remote-US postings with non-WA HQ
            route to Review Queue.
          </p>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          {['all', 'King', 'Snohomish', 'Pierce', 'Kitsap', 'Extended'].map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setCounty(c)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium border ${
                county === c
                  ? 'bg-teal-700 text-white border-teal-700 dark:bg-teal-500 dark:text-slate-950'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
              }`}
            >
              {c === 'all' ? `All (${places.length})` : c}
            </button>
          ))}
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="px-4 py-2.5">Place / Station</th>
                  <th className="px-4 py-2.5">County</th>
                  <th className="px-4 py-2.5">Kind</th>
                  <th className="px-4 py-2.5">Class</th>
                  <th className="px-4 py-2.5">Status / Flags</th>
                  <th className="px-4 py-2.5">Source &amp; As-Of Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {visible.map((p) => (
                  <tr key={p.id}>
                    <td className="px-4 py-2 font-medium">{p.name}</td>
                    <td className="px-4 py-2">{p.county}</td>
                    <td className="px-4 py-2 font-mono text-slate-500">{p.placeKind}</td>
                    <td className="px-4 py-2 font-mono">{p.geoClass}</td>
                    <td className="px-4 py-2 font-mono">
                      {p.status}
                      {p.ferryRequired ? ' · ferry' : ''}
                      {p.extendedRing ? ' · extended_ring' : ''}
                    </td>
                    <td className="px-4 py-2 font-mono text-slate-500">
                      {p.sourceRef} ({p.asOfDate})
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
