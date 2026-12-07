import { computeCorpusChecksum } from '../../data/corpora.ts';
import { composeQualification } from '../qualification/compose.ts';
import { canonicalizeJobUrl } from '../dedupe/url.ts';

export interface PreflightCheckItem {
  id: string;
  name: string;
  passed: boolean;
  detail: string;
}

export interface PreflightResult {
  passed: boolean;
  corpusSha256: string;
  checkedAt: string;
  checks: PreflightCheckItem[];
}

/**
 * Deterministic Preflight Regression Suite executed before every discovery run (W-07).
 * Catches silent qualification/geography/corpus regressions before zero-job runs occur.
 */
export function runDeterministicPreflight(expectedCorpusSha256?: string | null): PreflightResult {
  const corpusSha256 = computeCorpusChecksum();
  const checks: PreflightCheckItem[] = [];

  // 1. Corpus integrity checksum
  const checksumOk = !expectedCorpusSha256 || expectedCorpusSha256 === corpusSha256;
  checks.push({
    id: 'PRE-01',
    name: 'Corpus SHA-256 Integrity',
    passed: checksumOk,
    detail: checksumOk
      ? `SHA-256 ${corpusSha256.slice(0, 12)} matches seeded watermark`
      : `Checksum drift detected (${corpusSha256.slice(0, 12)} vs ${expectedCorpusSha256?.slice(0, 12)})`,
  });

  // 2. Golden Title + DEC-CONFLICT-TITLE-01
  const bareII = composeQualification({
    titleRaw: 'Software Engineer II',
    descriptionText: 'Build distributed services in Seattle.',
    locationsRaw: ['Seattle, WA'],
    workplaceType: 'hybrid',
    employmentType: 'full_time',
    postedAtConfidence: 'high',
  });
  const earlyII = composeQualification({
    titleRaw: 'Software Engineer II - Early Career',
    descriptionText: '0-2 years experience building backend systems in Bellevue.',
    locationsRaw: ['Bellevue, WA'],
    workplaceType: 'hybrid',
    employmentType: 'full_time',
    postedAtConfidence: 'high',
  });
  checks.push({
    id: 'PRE-02',
    name: 'Golden Title Policy (DEC-CONFLICT-TITLE-01)',
    passed: bareII.eligibility === 'REVIEW' && earlyII.eligibility === 'MATCH',
    detail: `Bare II=${bareII.eligibility}, Early II=${earlyII.eligibility}`,
  });

  // 3. Golden Geography Guards (W-11 & W-12)
  const perthWa = composeQualification({
    titleRaw: 'Software Engineer I',
    descriptionText: 'Backend developer role.',
    locationsRaw: ['Perth, WA'],
    workplaceType: 'onsite',
    employmentType: 'full_time',
    postedAtConfidence: 'high',
  });
  const dc = composeQualification({
    titleRaw: 'Software Engineer I',
    descriptionText: 'Backend developer role.',
    locationsRaw: ['Washington, D.C.'],
    workplaceType: 'onsite',
    employmentType: 'full_time',
    postedAtConfidence: 'high',
  });
  const vancouverWa = composeQualification({
    titleRaw: 'Software Engineer I',
    descriptionText: 'Backend developer role.',
    locationsRaw: ['Vancouver, WA'],
    workplaceType: 'onsite',
    employmentType: 'full_time',
    postedAtConfidence: 'high',
  });
  const multiHub = composeQualification({
    titleRaw: 'Software Engineer I',
    descriptionText: 'Early career backend role.',
    locationsRaw: ['Seattle, WA; New York, NY'],
    workplaceType: 'hybrid',
    employmentType: 'full_time',
    postedAtConfidence: 'high',
  });
  const remoteNonWaHq = composeQualification({
    titleRaw: 'Software Engineer I',
    descriptionText: 'Distributed systems team.',
    locationsRaw: ['Remote - US'],
    workplaceType: 'remote',
    employmentType: 'full_time',
    postedAtConfidence: 'high',
    companyHqState: 'CA',
  });
  const fwle = composeQualification({
    titleRaw: 'Software Engineer I',
    descriptionText: '0-1 years experience.',
    locationsRaw: ['Federal Way, WA'],
    workplaceType: 'onsite',
    employmentType: 'full_time',
    postedAtConfidence: 'high',
  });
  const geoOk =
    perthWa.eligibility === 'EXCLUDE' &&
    dc.eligibility === 'EXCLUDE' &&
    vancouverWa.eligibility === 'EXCLUDE' &&
    multiHub.eligibility === 'MATCH' &&
    multiHub.multiLocation === true &&
    remoteNonWaHq.eligibility === 'REVIEW' &&
    remoteNonWaHq.remoteNonWaHq === true &&
    fwle.eligibility === 'MATCH' &&
    fwle.corridorTags.some((c) => c.includes('Federal Way'));
  checks.push({
    id: 'PRE-03',
    name: 'Golden Geography Guards & GTFS Extensions (W-11/W-12)',
    passed: geoOk,
    detail: `Perth=${perthWa.eligibility}, DC=${dc.eligibility}, VanWA=${vancouverWa.eligibility}, Multi=${multiHub.eligibility}, RemoteCA=${remoteNonWaHq.eligibility}, FWLE=${fwle.eligibility}`,
  });

  // 4. Golden Verbatim Eligibility Tags (W-13)
  const elig = composeQualification({
    titleRaw: 'Software Engineer I',
    descriptionText: 'Must be a U.S. citizen and we are unable to sponsor visas for this role.',
    locationsRaw: ['Seattle, WA'],
    workplaceType: 'onsite',
    employmentType: 'full_time',
    postedAtConfidence: 'high',
  });
  const tagsOk =
    elig.eligibilityTags.includes('CITIZENSHIP_REQUIRED') &&
    elig.eligibilityTags.includes('NO_SPONSORSHIP');
  checks.push({
    id: 'PRE-04',
    name: 'Verbatim Eligibility Tags Extraction (W-13)',
    passed: tagsOk,
    detail: `Extracted tags: ${elig.eligibilityTags.join(', ')}`,
  });

  // 5. Canonical URL idempotency check
  const u1 = canonicalizeJobUrl('https://boards.greenhouse.io/remitly/jobs/123?utm_source=x&gh_jid=123#top');
  const u2 = canonicalizeJobUrl(u1.canonicalUrl);
  checks.push({
    id: 'PRE-05',
    name: 'Canonical URL Idempotency & Param Preservation',
    passed: u1.canonicalUrl === u2.canonicalUrl && u1.canonicalUrl.includes('gh_jid=123') && !u1.canonicalUrl.includes('utm_source'),
    detail: u1.canonicalUrl,
  });

  return {
    passed: checks.every((c) => c.passed),
    corpusSha256,
    checkedAt: new Date().toISOString(),
    checks,
  };
}
