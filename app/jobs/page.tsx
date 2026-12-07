'use client';

import React from 'react';
import { AppShell } from '../../components/app-shell';
import { JobListView } from '../../components/job-list-view';

export default function AllJobsPage() {
  return (
    <AppShell title="All Discovered Jobs" breadcrumb="All Jobs">
      <JobListView
        scope="all"
        subtitle="Complete deduplicated PostgreSQL index across all enabled ATS boards and Seattle employer career endpoints."
        defaultSortKey="first_seen"
      />
    </AppShell>
  );
}
