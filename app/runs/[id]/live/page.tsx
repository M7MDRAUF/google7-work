'use client';

import React, { use } from 'react';
import { AppShell } from '../../../../components/app-shell';
import { LiveRunConsole } from '../../../../components/live-run-console';

export default function LiveRunPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  return (
    <AppShell title="Live Run Console" breadcrumb={`Run ${id.slice(0, 8)}`}>
      <LiveRunConsole runId={id} />
    </AppShell>
  );
}
