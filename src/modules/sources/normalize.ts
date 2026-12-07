import * as cheerio from 'cheerio';
import { createHash } from 'crypto';
import type { EmploymentType, LinkState } from '../../contracts/index.ts';
import { governedFetch } from '../http/client.ts';

export function stripHtmlToSafeText(raw: string | null | undefined): string {
  if (!raw) return '';
  if (!raw.includes('<') && !raw.includes('&')) {
    return raw.replace(/\s+/g, ' ').trim();
  }
  const $ = cheerio.load(raw);
  $('script, style, noscript').remove();
  return $.text().replace(/\s+/g, ' ').trim();
}

/**
 * Redacts recruiter personal emails & direct phone numbers while keeping employer links (P11-T05 / H-8).
 */
export function redactRecruiterPii(text: string): string {
  let clean = text;
  // Redact email addresses
  clean = clean.replace(
    /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
    '[redacted-email]'
  );
  // Redact US phone numbers
  clean = clean.replace(
    /(?:\+?1[-.\s]?)?(?:\(\d{3}\)|\d{3})[-.\s]\d{3}[-.\s]\d{4}\b/g,
    '[redacted-phone]'
  );
  return clean;
}

export function normalizeEmploymentType(rawType?: string | null, title?: string): EmploymentType {
  const combined = `${rawType ?? ''} ${title ?? ''}`.toLowerCase();
  if (/\b(intern|internship|co-op|coop)\b/.test(combined)) return 'internship';
  if (/\bcontract[\s-]*to[\s-]*hire\b/.test(combined)) return 'contract_to_hire';
  if (/\b(contractor|contract|c2c|w2 contract)\b/.test(combined)) return 'contract';
  if (/\bpart[\s-]*time\b/.test(combined)) return 'part_time';
  if (/\b(temporary|temp)\b/.test(combined)) return 'temporary';
  if (/\bseasonal\b/.test(combined)) return 'seasonal';
  if (/\b(full[\s-]*time|regular|permanent|fte)\b/.test(combined)) return 'full_time';
  return 'unknown';
}

export function normalizeWorkplaceType(
  rawWorkplace?: string | null,
  locations: string[] = [],
  description = ''
): 'onsite' | 'hybrid' | 'remote' | 'unknown' {
  const blob = `${rawWorkplace ?? ''} ${locations.join(' ')}`.toLowerCase();
  if (/\bhybrid\b/.test(blob)) return 'hybrid';
  if (/\b(remote|work from home|wfh|distributed)\b/.test(blob)) return 'remote';
  if (/\b(on-?site|in-?office|in person)\b/.test(blob)) return 'onsite';
  const descSlice = description.slice(0, 1500).toLowerCase();
  if (/\bhybrid\b/.test(descSlice)) return 'hybrid';
  if (/\b100%\s*remote\b|\bfully\s*remote\b/.test(descSlice)) return 'remote';
  if (/\bon-?site\b|\bin-?office\b/.test(descSlice)) return 'onsite';
  return 'unknown';
}

export interface ParsedCompensation {
  min: number | null;
  max: number | null;
  currency: string | null;
  period: 'hour' | 'day' | 'week' | 'month' | 'year' | null;
  raw: string | null;
  source: string | null;
}

/**
 * Extracts ONLY source-published compensation spans — NEVER estimates pay (INV-12 / NG-07).
 */
export function parsePublishedCompensation(
  explicitRaw: string | null | undefined,
  descriptionText: string
): ParsedCompensation {
  const candidates = [
    ...(explicitRaw ? [{ text: explicitRaw, source: 'structured_field' }] : []),
    { text: descriptionText, source: 'description_verbatim' },
  ];

  const rangeRe =
    /\$\s*(\d{2,3}(?:,\d{3})+(?:\.\d{1,2})?|\d{2,3}(?:\.\d{1,2})?)\s*(?:k|K)?\s*(?:-|–|—|to)\s*\$?\s*(\d{2,3}(?:,\d{3})+(?:\.\d{1,2})?|\d{2,3}(?:\.\d{1,2})?)\s*(?:k|K)?\s*(?:per\s+(year|yr|hour|hr|month|mo|week|day)|\/(yr|year|hr|hour|mo|month))?/i;

  for (const cand of candidates) {
    const m = rangeRe.exec(cand.text);
    if (!m) continue;

    const rawSpan = m[0].trim();
    const parseNum = (s: string, full: string) => {
      const n = Number(s.replace(/,/g, ''));
      if (Number.isNaN(n)) return null;
      if (/\dk\b/i.test(full) && n < 1000) return Math.round(n * 1000);
      return Math.round(n);
    };

    const min = parseNum(m[1], rawSpan);
    const max = parseNum(m[2], rawSpan);
    if (min == null || max == null || min <= 0 || max < min) continue;

    const unitRaw = (m[3] || m[4] || '').toLowerCase();
    let period: ParsedCompensation['period'] = null;
    if (unitRaw.startsWith('h')) period = 'hour';
    else if (unitRaw.startsWith('m')) period = 'month';
    else if (unitRaw.startsWith('w')) period = 'week';
    else if (unitRaw.startsWith('d')) period = 'day';
    else if (unitRaw.startsWith('y') || min >= 25000) period = 'year';
    else if (min >= 15 && max <= 250) period = 'hour';

    if (!period) continue;

    return {
      min,
      max,
      currency: 'USD',
      period,
      raw: rawSpan,
      source: cand.source,
    };
  }

  return { min: null, max: null, currency: null, period: null, raw: null, source: null };
}

export function computeAnnualizedPayDerived(comp: {
  min: number | null;
  max: number | null;
  period: string | null;
}): { derivedAnnualMin: number | null; derivedAnnualMax: number | null } {
  if (comp.min == null || !comp.period) {
    return { derivedAnnualMin: null, derivedAnnualMax: null };
  }
  const factor =
    comp.period === 'year'
      ? 1
      : comp.period === 'month'
        ? 12
        : comp.period === 'week'
          ? 52
          : comp.period === 'day'
            ? 260
            : comp.period === 'hour'
              ? 2080
              : 1;
  return {
    derivedAnnualMin: Math.round(comp.min * factor),
    derivedAnnualMax: comp.max != null ? Math.round(comp.max * factor) : null,
  };
}

export function mapPostedDateConfidence(atsFamily: string, hasDate: boolean): 'high' | 'medium' | 'low' | 'none' {
  if (!hasDate) return 'none';
  switch (atsFamily) {
    case 'greenhouse':
    case 'smartrecruiters':
    case 'oracle':
    case 'usajobs':
      return 'high';
    case 'lever':
    case 'ashby':
    case 'jsonld':
    case 'amazon':
    case 'google':
    case 'meta':
    case 'apple':
      return 'medium';
    default:
      return 'low';
  }
}

export function sha256Text(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

export async function verifyJobOfficialLink(
  rawUrl: string,
  skipLiveNetwork = false
): Promise<{
  linkState: LinkState;
  linkFinalUrl: string;
  linkRedirectChain: string[];
  linkValidatedAt: Date;
}> {
  const now = new Date();
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return {
      linkState: 'unsafe',
      linkFinalUrl: rawUrl,
      linkRedirectChain: [],
      linkValidatedAt: now,
    };
  }

  if (parsed.protocol !== 'https:') {
    return {
      linkState: 'unsafe',
      linkFinalUrl: rawUrl,
      linkRedirectChain: [],
      linkValidatedAt: now,
    };
  }

  // Generic landing page heuristic (e.g. bare /careers or /jobs without an ID)
  const genericPath = /^\/?(careers|jobs|en\/jobs|open-positions)?\/?$/i.test(parsed.pathname);
  if (genericPath && !parsed.search) {
    return {
      linkState: 'generic_page',
      linkFinalUrl: rawUrl,
      linkRedirectChain: [],
      linkValidatedAt: now,
    };
  }

  if (skipLiveNetwork) {
    return {
      linkState: 'verified',
      linkFinalUrl: rawUrl,
      linkRedirectChain: [],
      linkValidatedAt: now,
    };
  }

  const res = await governedFetch(rawUrl, { method: 'HEAD', timeoutMs: 7000 });
  if (res.outcomeClass === 'DESTINATION_BLOCKED' || res.outcomeClass === 'UNSAFE_REDIRECT') {
    return {
      linkState: 'unsafe',
      linkFinalUrl: res.finalUrl,
      linkRedirectChain: res.redirectChain,
      linkValidatedAt: now,
    };
  }
  if (res.outcomeClass === 'HTTP_404' || res.outcomeClass === 'HTTP_410') {
    return {
      linkState: 'expired',
      linkFinalUrl: res.finalUrl,
      linkRedirectChain: res.redirectChain,
      linkValidatedAt: now,
    };
  }
  if (res.outcomeClass === 'SOFT_404') {
    return {
      linkState: 'soft_404',
      linkFinalUrl: res.finalUrl,
      linkRedirectChain: res.redirectChain,
      linkValidatedAt: now,
    };
  }
  if (res.outcomeClass === 'CHALLENGE' || res.outcomeClass === 'LOGIN_REQUIRED' || res.outcomeClass === 'HTTP_403') {
    return {
      linkState: 'blocked',
      linkFinalUrl: res.finalUrl,
      linkRedirectChain: res.redirectChain,
      linkValidatedAt: now,
    };
  }
  if (res.ok && res.finalUrl.startsWith('https://')) {
    return {
      linkState: res.redirectChain.length > 0 ? 'redirected_ok' : 'verified',
      linkFinalUrl: res.finalUrl,
      linkRedirectChain: res.redirectChain,
      linkValidatedAt: now,
    };
  }

  // Fallback: some ATS endpoints reject HEAD with 405; treat known ATS HTTPS links conservatively
  return {
    linkState: res.status === 405 ? 'verified' : 'blocked',
    linkFinalUrl: res.finalUrl,
    linkRedirectChain: res.redirectChain,
    linkValidatedAt: now,
  };
}
