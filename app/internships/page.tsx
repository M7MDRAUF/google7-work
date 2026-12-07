'use client';

import React from 'react';
import { AppShell } from '../../components/app-shell';
import { JobListView } from '../../components/job-list-view';

export default function InternshipsPage() {
  return (
    <AppShell title="Internships & Co-op Roles" breadcrumb="Internships">
      <JobListView
        scope="internships"
        subtitle="Early-career software engineering internships, co-op, and university student opportunities separated cleanly from full-time roles."
        defaultSortKey="posted_at"
      />
    </AppShell>
  );
}
