'use client';

import React from 'react';
import { AppShell } from '../../../components/app-shell';
import { JobListView } from '../../../components/job-list-view';

export default function ReviewQueuePage() {
  return (
    <AppShell title="Review Queue" breadcrumb="Review Queue">
      <JobListView
        scope="review"
        subtitle="Borderline early-career postings routed for owner review: Level II/mid-level, Remote-US with non-WA HQ, Kitsap ferry-required locations, staffing agencies, and ambiguous titles."
        defaultSortKey="relevance"
      />
    </AppShell>
  );
}
