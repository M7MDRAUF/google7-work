export interface ParsedRetryAfter {
  raw: string | null;
  kind: 'seconds' | 'http_date' | 'absent' | 'invalid';
  delayMs: number | null;
}

export function parseRetryAfterHeader(
  headerValue: string | null | undefined,
  nowMs: number = Date.now()
): ParsedRetryAfter {
  if (headerValue == null || headerValue.trim() === '') {
    return { raw: null, kind: 'absent', delayMs: null };
  }

  const raw = headerValue.trim();

  // Delta-seconds (RFC 9110 §10.2.3): non-negative integer digits
  if (/^\d+$/.test(raw)) {
    const sec = Number(raw);
    if (!Number.isSafeInteger(sec) || sec < 0) {
      return { raw, kind: 'invalid', delayMs: null };
    }
    return { raw, kind: 'seconds', delayMs: sec * 1000 };
  }

  // Negative numbers explicitly invalid
  if (/^-\d+$/.test(raw)) {
    return { raw, kind: 'invalid', delayMs: null };
  }

  // HTTP-date format
  const parsedDate = Date.parse(raw);
  if (!Number.isNaN(parsedDate)) {
    const diff = Math.max(0, parsedDate - nowMs);
    return { raw, kind: 'http_date', delayMs: diff };
  }

  return { raw, kind: 'invalid', delayMs: null };
}

export function computeFullJitterDelayMs(params: {
  attemptNo: number;
  retryAfterMs: number | null;
  policyFloorMs?: number;
  baseDelayMs?: number;
  capMs?: number;
  maxDelayMs?: number;
  rng?: () => number;
}): { computedDelayMs: number; jitterMs: number; policyFloorMs: number } {
  const policyFloorMs = params.policyFloorMs ?? 5_000;
  const baseDelayMs = params.baseDelayMs ?? 15_000;
  const capMs = params.capMs ?? 900_000; // 15m cap
  const maxDelayMs = params.maxDelayMs ?? 3_600_000; // 60m hard ceiling
  const rng = params.rng ?? Math.random;

  const expCap = Math.min(capMs, baseDelayMs * Math.pow(2, Math.max(0, params.attemptNo - 1)));
  const backoffMs = Math.floor(rng() * expCap);
  const serverMs = params.retryAfterMs ?? 0;

  const rawDelay = Math.max(serverMs, policyFloorMs, backoffMs);
  const computedDelayMs = Math.min(Math.max(0, rawDelay), maxDelayMs);

  return {
    computedDelayMs,
    jitterMs: backoffMs,
    policyFloorMs,
  };
}
