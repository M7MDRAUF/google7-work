'use client';

import React from 'react';
import { AppShell } from '../../../components/app-shell';
import { JobListView } from '../../../components/job-list-view';

export default function NewJobsPage() {
  return (
    <AppShell title="New Jobs" breadcrumb="New Jobs">
      <JobListView
        scope="new"
        subtitle="Identity-based truly new job events discovered after silent baseline activation (excludes reposts and baseline rows). Use the Posted ≤ 2h filter to narrow by publication time."
        defaultSortKey="first_seen"
      />
    </AppShell>
  );
}
