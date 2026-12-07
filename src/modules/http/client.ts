import { buildHonestUserAgent } from '../../config/env.ts';
import type { HttpOutcomeClass } from '../../contracts/index.ts';
import { parseRetryAfterHeader, type ParsedRetryAfter } from './retryAfter.ts';
import { redactUrlForLogs, validateOutboundUrl } from './safety.ts';

const MAX_REDIRECTS = 3;
const MAX_BODY_BYTES = 10 * 1024 * 1024; // 10 MB post-decompression cap
const DEFAULT_TIMEOUT_MS = 12_000;

export interface GovernedFetchOptions {
  method?: 'GET' | 'HEAD' | 'POST';
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
  expectJson?: boolean;
}

export interface GovernedFetchResult {
  ok: boolean;
  status: number | null;
  finalUrl: string;
  redirectChain: string[];
  bodyText: string;
  bytesAfterDecompression: number;
  contentType: string;
  outcomeClass: HttpOutcomeClass;
  retryable: boolean;
  retryAfter: ParsedRetryAfter;
  durationMs: number;
  urlRedacted: string;
  errorMessage?: string;
}

export function classifyHttpResponse(params: {
  status: number;
  bodyText: string;
  contentType: string;
  expectJson?: boolean;
}): { outcomeClass: HttpOutcomeClass; retryable: boolean } {
  const { status, bodyText, contentType, expectJson } = params;

  if (status === 304) return { outcomeClass: 'HTTP_304_NOT_MODIFIED', retryable: false };
  if (status === 429) return { outcomeClass: 'HTTP_429', retryable: true };
  if (status === 403) return { outcomeClass: 'HTTP_403', retryable: false };
  if (status === 404) return { outcomeClass: 'HTTP_404', retryable: false };
  if (status === 410) return { outcomeClass: 'HTTP_410', retryable: false };
  if (status >= 500) return { outcomeClass: 'HTTP_5XX', retryable: true };
  if (status < 200 || status >= 300) return { outcomeClass: 'INVALID_SCHEMA', retryable: false };

  const trimmed = bodyText.trim();
  if (trimmed.length === 0) {
    return { outcomeClass: 'EMPTY_200', retryable: true };
  }

  const lower = trimmed.slice(0, 6000).toLowerCase();

  // Detect challenge / login / consent walls / soft 404s (AH-05: never silently empty!)
  if (
    lower.includes('cf-challenge') ||
    lower.includes('attention required! | cloudflare') ||
    lower.includes('verify you are human') ||
    lower.includes('captcha-delivery')
  ) {
    return { outcomeClass: 'CHALLENGE', retryable: false };
  }
  if (
    (lower.includes('sign in to continue') || lower.includes('log in to view')) &&
    !contentType.includes('application/json')
  ) {
    return { outcomeClass: 'LOGIN_REQUIRED', retryable: false };
  }
  if (
    (lower.includes('page not found') ||
      lower.includes('job you are looking for is no longer available') ||
      lower.includes('this position has been filled')) &&
    !contentType.includes('application/json')
  ) {
    return { outcomeClass: 'SOFT_404', retryable: false };
  }

  if (expectJson) {
    try {
      JSON.parse(trimmed);
    } catch {
      return { outcomeClass: 'INVALID_SCHEMA', retryable: false };
    }
  }

  return { outcomeClass: 'SUCCESS', retryable: false };
}

export async function governedFetch(
  initialUrl: string,
  options: GovernedFetchOptions = {}
): Promise<GovernedFetchResult> {
  const startedAt = Date.now();
  const method = options.method ?? 'GET';
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const redirectChain: string[] = [];
  let currentUrl = initialUrl;

  const firstSafety = await validateOutboundUrl(currentUrl, false);
  if (!firstSafety.allowed) {
    return {
      ok: false,
      status: null,
      finalUrl: currentUrl,
      redirectChain,
      bodyText: '',
      bytesAfterDecompression: 0,
      contentType: '',
      outcomeClass: firstSafety.outcomeClass ?? 'DESTINATION_BLOCKED',
      retryable: false,
      retryAfter: { raw: null, kind: 'absent', delayMs: null },
      durationMs: Date.now() - startedAt,
      urlRedacted: redactUrlForLogs(currentUrl),
      errorMessage: firstSafety.reason,
    };
  }

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const onExternalAbort = () => controller.abort();
    options.signal?.addEventListener('abort', onExternalAbort, { once: true });

    try {
      const res = await fetch(currentUrl, {
        method,
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': buildHonestUserAgent(),
          'Accept-Language': 'en-US,en;q=0.9',
          Accept: options.expectJson
            ? 'application/json, text/plain;q=0.8'
            : 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
          ...(options.headers ?? {}),
        },
        ...(options.body ? { body: options.body } : {}),
      });

      clearTimeout(timer);
      options.signal?.removeEventListener('abort', onExternalAbort);

      // Handle redirects manually so EVERY hop is safety-checked
      if ([301, 302, 303, 307, 308].includes(res.status)) {
        const location = res.headers.get('location');
        if (!location || hop === MAX_REDIRECTS) {
          return {
            ok: false,
            status: res.status,
            finalUrl: currentUrl,
            redirectChain,
            bodyText: '',
            bytesAfterDecompression: 0,
            contentType: res.headers.get('content-type') ?? '',
            outcomeClass: 'UNSAFE_REDIRECT',
            retryable: false,
            retryAfter: { raw: null, kind: 'absent', delayMs: null },
            durationMs: Date.now() - startedAt,
            urlRedacted: redactUrlForLogs(currentUrl),
            errorMessage: hop === MAX_REDIRECTS ? 'Exceeded maximum 3 redirects' : 'Missing redirect location',
          };
        }

        const nextUrl = new URL(location, currentUrl).toString();
        const hopSafety = await validateOutboundUrl(nextUrl, true);
        if (!hopSafety.allowed) {
          return {
            ok: false,
            status: res.status,
            finalUrl: nextUrl,
            redirectChain: [...redirectChain, nextUrl],
            bodyText: '',
            bytesAfterDecompression: 0,
            contentType: res.headers.get('content-type') ?? '',
            outcomeClass: 'UNSAFE_REDIRECT',
            retryable: false,
            retryAfter: { raw: null, kind: 'absent', delayMs: null },
            durationMs: Date.now() - startedAt,
            urlRedacted: redactUrlForLogs(nextUrl),
            errorMessage: hopSafety.reason,
          };
        }

        redirectChain.push(nextUrl);
        currentUrl = nextUrl;
        continue;
      }

      // Stream response body with strict 10 MB post-decompression cap
      let bytesRead = 0;
      const chunks: Uint8Array[] = [];
      if (method !== 'HEAD' && res.body) {
        const reader = res.body.getReader();
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) {
            bytesRead += value.byteLength;
            if (bytesRead > MAX_BODY_BYTES) {
              await reader.cancel();
              return {
                ok: false,
                status: res.status,
                finalUrl: currentUrl,
                redirectChain,
                bodyText: '',
                bytesAfterDecompression: bytesRead,
                contentType: res.headers.get('content-type') ?? '',
                outcomeClass: 'OVERSIZED',
                retryable: false,
                retryAfter: { raw: null, kind: 'absent', delayMs: null },
                durationMs: Date.now() - startedAt,
                urlRedacted: redactUrlForLogs(currentUrl),
                errorMessage: `Response exceeded 10 MB post-decompression cap`,
              };
            }
            chunks.push(value);
          }
        }
      }

      const bodyText =
        chunks.length > 0 ? Buffer.concat(chunks.map((c) => Buffer.from(c))).toString('utf8') : '';
      const contentType = res.headers.get('content-type') ?? '';
      const retryAfter = parseRetryAfterHeader(res.headers.get('retry-after'));

      const classification =
        method === 'HEAD' && res.status >= 200 && res.status < 300
          ? { outcomeClass: 'SUCCESS' as HttpOutcomeClass, retryable: false }
          : classifyHttpResponse({
              status: res.status,
              bodyText,
              contentType,
              expectJson: options.expectJson,
            });

      return {
        ok: classification.outcomeClass === 'SUCCESS',
        status: res.status,
        finalUrl: currentUrl,
        redirectChain,
        bodyText,
        bytesAfterDecompression: bytesRead,
        contentType,
        outcomeClass: classification.outcomeClass,
        retryable: classification.retryable,
        retryAfter,
        durationMs: Date.now() - startedAt,
        urlRedacted: redactUrlForLogs(currentUrl),
      };
    } catch (error: unknown) {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', onExternalAbort);

      if (options.signal?.aborted) {
        return {
          ok: false,
          status: null,
          finalUrl: currentUrl,
          redirectChain,
          bodyText: '',
          bytesAfterDecompression: 0,
          contentType: '',
          outcomeClass: 'CANCELLED',
          retryable: false,
          retryAfter: { raw: null, kind: 'absent', delayMs: null },
          durationMs: Date.now() - startedAt,
          urlRedacted: redactUrlForLogs(currentUrl),
          errorMessage: 'Request cancelled via AbortSignal',
        };
      }

      const errMsg = error instanceof Error ? error.message : String(error);
      let outcomeClass: HttpOutcomeClass = 'CONN_RESET';
      if (errMsg.includes('AbortError') || errMsg.toLowerCase().includes('abort')) {
        outcomeClass = 'TIMEOUT';
      } else if (errMsg.includes('ENOTFOUND') || errMsg.includes('EAI_AGAIN')) {
        outcomeClass = 'DNS_ERROR';
      } else if (errMsg.toLowerCase().includes('cert') || errMsg.toLowerCase().includes('tls')) {
        outcomeClass = 'TLS_ERROR';
      }

      return {
        ok: false,
        status: null,
        finalUrl: currentUrl,
        redirectChain,
        bodyText: '',
        bytesAfterDecompression: 0,
        contentType: '',
        outcomeClass,
        retryable: true,
        retryAfter: { raw: null, kind: 'absent', delayMs: null },
        durationMs: Date.now() - startedAt,
        urlRedacted: redactUrlForLogs(currentUrl),
        errorMessage: errMsg.slice(0, 240),
      };
    }
  }

  return {
    ok: false,
    status: null,
    finalUrl: currentUrl,
    redirectChain,
    bodyText: '',
    bytesAfterDecompression: 0,
    contentType: '',
    outcomeClass: 'UNSAFE_REDIRECT',
    retryable: false,
    retryAfter: { raw: null, kind: 'absent', delayMs: null },
    durationMs: Date.now() - startedAt,
    urlRedacted: redactUrlForLogs(currentUrl),
    errorMessage: 'Redirect loop exhausted',
  };
}
