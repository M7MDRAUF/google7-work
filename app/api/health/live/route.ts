import { NextResponse } from 'next/server';
import { ZADLOOP_POLICY_VERSION, ZADLOOP_VERSION } from '../../../../src/config/env.ts';

export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json({
    status: 'alive',
    service: 'zadloop-web',
    version: ZADLOOP_VERSION,
    policyVersion: ZADLOOP_POLICY_VERSION,
    llmEnabled: false,
    timestampUtc: new Date().toISOString(),
  });
}
