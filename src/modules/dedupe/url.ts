import { createHash } from 'crypto';
import { ZADLOOP_CANONICAL_URL_VERSION } from '../../config/env.ts';

const TRACKING_PARAMS = new Set([
  'gclid',
  'fbclid',
  'msclkid',
  'mc_cid',
  'mc_eid',
  'ref',
  'referrer',
  'source',
  'src',
  'gh_src',
  'lever-source',
  'lever-origin',
  'trk',
  'trkcampaign',
  'trkinfo',
]);

export function canonicalizeJobUrl(rawUrl: string): {
  canonicalUrl: string;
  version: string;
} {
  let u: URL;
  try {
    u = new URL(rawUrl.trim());
  } catch {
    return { canonicalUrl: rawUrl.trim(), version: ZADLOOP_CANONICAL_URL_VERSION };
  }

  u.protocol = u.protocol.toLowerCase();
  u.hostname = u.hostname.toLowerCase();
  u.hash = '';

  if (
    (u.protocol === 'https:' && u.port === '443') ||
    (u.protocol === 'http:' && u.port === '80')
  ) {
    u.port = '';
  }

  // Strip tracking parameters while preserving identity parameters & duplicate keys
  const kept: Array<[string, string]> = [];
  for (const [k, v] of u.searchParams.entries()) {
    const kl = k.toLowerCase();
    if (kl.startsWith('utm_') || TRACKING_PARAMS.has(kl)) continue;
    kept.push([k, v]);
  }
  kept.sort((a, b) => (a[0] === b[0] ? a[1].localeCompare(b[1]) : a[0].localeCompare(b[0])));

  u.search = '';
  for (const [k, v] of kept) {
    u.searchParams.append(k, v);
  }

  return {
    canonicalUrl: u.toString(),
    version: ZADLOOP_CANONICAL_URL_VERSION,
  };
}

export interface JobIdentityKeys {
  primaryIdentityKey: string;
  keys: Array<{
    keyKind: 'native' | 'requisition' | 'canonical_url' | 'fingerprint_v1';
    keyValue: string;
  }>;
}

export function buildJobIdentityKeys(input: {
  atsFamily: string;
  tenant: string | null;
  nativeId?: string | null;
  companyName: string;
  requisitionId?: string | null;
  canonicalUrl: string;
  titleNormalized: string;
  primaryLocation: string;
}): JobIdentityKeys {
  const keys: JobIdentityKeys['keys'] = [];

  if (input.nativeId && input.nativeId.trim()) {
    const tenantPart = (input.tenant || input.companyName)
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, '');
    keys.push({
      keyKind: 'native',
      keyValue: `${input.atsFamily}:${tenantPart}:${input.nativeId.trim()}`,
    });
  }

  if (input.requisitionId && input.requisitionId.trim()) {
    const coNorm = input.companyName.trim().toLowerCase().replace(/\s+/g, ' ');
    keys.push({
      keyKind: 'requisition',
      keyValue: `${coNorm}::${input.requisitionId.trim().toLowerCase()}`,
    });
  }

  keys.push({
    keyKind: 'canonical_url',
    keyValue: input.canonicalUrl,
  });

  // Supporting evidence ONLY — NEVER auto-merges two canonical records (DEC-DEDUPE-02 / W-19)
  const fpSource = `${input.companyName.trim().toLowerCase()}|${input.titleNormalized.trim().toLowerCase()}|${input.primaryLocation.trim().toLowerCase()}`;
  const fpHash = createHash('sha256').update(fpSource).digest('hex');
  keys.push({
    keyKind: 'fingerprint_v1',
    keyValue: fpHash,
  });

  // Primary identity precedence: native -> requisition -> canonical_url (NEVER fingerprint_v1)
  const primary = keys.find((k) => k.keyKind !== 'fingerprint_v1')!;
  return {
    primaryIdentityKey: `${primary.keyKind}:${primary.keyValue}`,
    keys,
  };
}

/**
 * Deterministic 64-bit SimHash for possible-repost linking (W-19 / DEC-DEDUPE-02).
 */
export function computeSimHashHex(text: string): string {
  const tokens = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3);

  const weights = new Int32Array(64);
  for (const tok of tokens) {
    const digest = createHash('sha256').update(tok).digest();
    for (let bit = 0; bit < 64; bit++) {
      const byte = digest[Math.floor(bit / 8)];
      const isSet = (byte & (1 << (bit % 8))) !== 0;
      weights[bit] += isSet ? 1 : -1;
    }
  }

  let hash = BigInt(0);
  for (let bit = 0; bit < 64; bit++) {
    if (weights[bit] > 0) {
      hash |= BigInt(1) << BigInt(bit);
    }
  }
  return hash.toString(16).padStart(16, '0');
}

export function simHashHammingDistance(hexA: string, hexB: string): number {
  if (!hexA || !hexB) return 64;
  let xor = BigInt(`0x${hexA}`) ^ BigInt(`0x${hexB}`);
  let count = 0;
  while (xor > BigInt(0)) {
    count += Number(xor & BigInt(1));
    xor >>= BigInt(1);
  }
  return count;
}

export function computeStringSimilarity(a: string, b: string): number {
  const na = a.toLowerCase().trim();
  const nb = b.toLowerCase().trim();
  if (!na || !nb) return 0;
  if (na === nb) return 1;

  const trigrams = (s: string) => {
    const padded = `  ${s} `;
    const set = new Set<string>();
    for (let i = 0; i < padded.length - 2; i++) {
      set.add(padded.slice(i, i + 3));
    }
    return set;
  };

  const setA = trigrams(na);
  const setB = trigrams(nb);
  let overlap = 0;
  for (const t of setA) {
    if (setB.has(t)) overlap++;
  }
  return (2 * overlap) / (setA.size + setB.size);
}
