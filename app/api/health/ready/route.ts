import { NextResponse } from 'next/server';
import { sql } from 'drizzle-orm';
import { db } from '../../../../src/db/index.ts';
import { schedulerState } from '../../../../src/db/schema.ts';
import { computeCorpusChecksum } from '../../../../src/data/corpora.ts';
import { ZADLOOP_POLICY_VERSION, ZADLOOP_VERSION } from '../../../../src/config/env.ts';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const ping = await db.execute(sql`SELECT NOW() AT TIME ZONE 'UTC' AS db_now, 1 AS ok`);
    const schedRows = await db.select().from(schedulerState).limit(1);
    const sched = schedRows[0];
    const expectedCorpusSha = computeCorpusChecksum();

    return NextResponse.json({
      status: 'ready',
      database: 'connected',
      dbClockUtc: ping.rows[0]?.db_now ?? null,
      version: ZADLOOP_VERSION,
      policyVersion: sched?.policyVersion ?? ZADLOOP_POLICY_VERSION,
      migrationVersion: sched?.migrationVersion ?? '0000_zadloop_v3_1',
      corpusSha256: sched?.corpusSha256 ?? expectedCorpusSha,
      corpusMatchesCode: !sched?.corpusSha256 || sched.corpusSha256 === expectedCorpusSha,
      llmEnabled: false,
    });
  } catch (error) {
    console.error('Readiness check failed:', error);
    return NextResponse.json(
      {
        status: 'not_ready',
        database: 'disconnected',
        error: 'Database readiness probe failed.',
      },
      { status: 503 }
    );
  }
}
