'use client';

import React from 'react';
import { AppShell } from '../../../components/app-shell';
import { JobListView } from '../../../components/job-list-view';

export default function BaselineJobsPage() {
  return (
    <AppShell title="Baseline (Not Notified)" breadcrumb="Baseline (Not Notified)">
      <JobListView
        scope="baseline"
        subtitle="Initial silent baseline snapshot sorted descending by published posting date. Zero notifications were fired for these listings during first-run activation."
        defaultSortKey="posted_at"
      />
    </AppShell>
  );
}
