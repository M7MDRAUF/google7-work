import { randomUUID } from 'crypto';
import { NextResponse } from 'next/server';
import { ZodError } from 'zod';
import { AuthError } from './auth-server.ts';
import type { PublicErrorEnvelope } from '../contracts/index.ts';

export function errorResponse(
  status: number,
  code: string,
  message: string,
  options?: {
    retryable?: boolean;
    retryAt?: string | null;
    remediation?: string;
    evidenceId?: string | null;
  }
) {
  const body: PublicErrorEnvelope = {
    errorId: randomUUID(),
    code,
    message,
    retryable: options?.retryable ?? false,
    retryAt: options?.retryAt ?? null,
    traceId: randomUUID(),
    evidenceId: options?.evidenceId ?? null,
    remediation: options?.remediation,
  };
  return NextResponse.json({ error: body }, { status });
}

export function handleRouteError(err: unknown) {
  if (err instanceof AuthError) {
    return errorResponse(err.status, 'UNAUTHORIZED', err.message, {
      remediation: 'Sign in with Google or enable ZADLOOP_LOCAL_OWNER_MODE in local Docker.',
    });
  }
  if (err instanceof ZodError) {
    return errorResponse(
      400,
      'VALIDATION_ERROR',
      err.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '),
      { remediation: 'Verify request payload fields against the ZadLoop contract.' }
    );
  }
  console.error('[ZadLoop API Error]', err);
  return errorResponse(500, 'INTERNAL_ERROR', 'An unexpected server error occurred.', {
    retryable: true,
    remediation: 'Check /health and server logs for details.',
  });
}

export function csvEscape(value: unknown): string {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}
