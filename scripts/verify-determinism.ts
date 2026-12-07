import assert from 'node:assert/strict';
import { runDeterministicPreflight } from '../src/modules/scheduler/preflight.ts';
import { evaluateJobTitle } from '../src/modules/qualification/titles.ts';
import { resolvePugetSoundGeography } from '../src/modules/geo/resolver.ts';
import { composeQualification } from '../src/modules/qualification/compose.ts';
import {
  buildJobIdentityKeys,
  canonicalizeJobUrl,
  computeSimHashHex,
  simHashHammingDistance,
} from '../src/modules/dedupe/url.ts';
import {
  computeFullJitterDelayMs,
  parseRetryAfterHeader,
} from '../src/modules/http/retryAfter.ts';
import { evaluateRobotsTxt } from '../src/modules/http/robots.ts';
import { redactRecruiterPii } from '../src/modules/sources/normalize.ts';
import { isWithinQuietHoursPt } from '../src/modules/notifications/outbox.ts';

function runTest(id: string, name: string, fn: () => void) {
  try {
    fn();
    console.log(`PASS [${id}] ${name}`);
  } catch (err) {
    console.error(`FAIL [${id}] ${name}:`, err);
    process.exitCode = 1;
  }
}

runTest('T-01', 'Pre-run deterministic preflight passes cleanly', () => {
  const pre = runDeterministicPreflight();
  assert.equal(pre.passed, true, JSON.stringify(pre.checks));
});

runTest('T-02', 'Title matrix: New Grad MATCH, Level II REVIEW, Senior EXCLUDE, Intern INTERN', () => {
  assert.equal(evaluateJobTitle('Software Engineer I').decision, 'MATCH');
  assert.equal(evaluateJobTitle('Software Engineer New Grad').decision, 'MATCH');
  assert.equal(evaluateJobTitle('Software Engineer II').decision, 'REVIEW');
  assert.equal(evaluateJobTitle('Senior Software Engineer').decision, 'EXCLUDE');
  assert.equal(evaluateJobTitle('Software Engineering Intern').decision, 'INTERN');
});

runTest('T-03', 'W-11 Sound Transit GTFS: FWLE Dec 2025 & Crosslake Mar 2026 active; future Pinehurst does not upgrade', () => {
  const fwle = resolvePugetSoundGeography({ locationsRaw: ['Star Lake Station, WA'], workplaceType: 'onsite' });
  assert.equal(fwle.geographyClass, 'TRANSIT_CORRIDOR');
  assert.ok(fwle.corridorTags.some((t) => t.includes('Federal Way Ext')));
  assert.ok(fwle.derivedCorridorNote?.includes('Derived'));

  const crosslake = resolvePugetSoundGeography({ locationsRaw: ['Judkins Park Station, WA'], workplaceType: 'onsite' });
  assert.equal(crosslake.geographyClass, 'TRANSIT_CORRIDOR');
  assert.ok(crosslake.corridorTags.some((t) => t.includes('Crosslake')));

  const future = resolvePugetSoundGeography({ locationsRaw: ['Pinehurst Station (Infill)'], workplaceType: 'onsite' });
  assert.notEqual(future.geographyClass, 'TRANSIT_CORRIDOR');
});

runTest('T-04', 'W-12 Geography false-positive guards reject Perth WA, Vancouver WA, DC, Bellevue NE', () => {
  assert.equal(resolvePugetSoundGeography({ locationsRaw: ['Perth, WA'], workplaceType: 'onsite' }).geographyClass, 'OUTSIDE_REGION');
  assert.equal(resolvePugetSoundGeography({ locationsRaw: ['Vancouver, WA'], workplaceType: 'onsite' }).geographyClass, 'OUTSIDE_REGION');
  assert.equal(resolvePugetSoundGeography({ locationsRaw: ['Vancouver, BC'], workplaceType: 'onsite' }).geographyClass, 'OUTSIDE_REGION');
  assert.equal(resolvePugetSoundGeography({ locationsRaw: ['Washington, D.C.'], workplaceType: 'onsite' }).geographyClass, 'OUTSIDE_REGION');
  assert.equal(resolvePugetSoundGeography({ locationsRaw: ['Bellevue, NE'], workplaceType: 'onsite' }).geographyClass, 'OUTSIDE_REGION');
  assert.equal(resolvePugetSoundGeography({ locationsRaw: ['Redmond, OR'], workplaceType: 'onsite' }).geographyClass, 'OUTSIDE_REGION');
  assert.equal(resolvePugetSoundGeography({ locationsRaw: ['Washington'], workplaceType: 'onsite' }).geographyClass, 'UNKNOWN');
});

runTest('T-05', 'W-12 DEC-GEO-02: Seattle multi-location included; Remote-US non-WA HQ routed to REVIEW', () => {
  const multi = resolvePugetSoundGeography({ locationsRaw: ['Seattle, WA; New York, NY'], workplaceType: 'hybrid' });
  assert.equal(multi.geographyClass, 'EXACT_CITY');
  assert.equal(multi.multiLocation, true);

  const remoteCa = composeQualification({
    titleRaw: 'Software Engineer I',
    descriptionText: 'Build web services.',
    locationsRaw: ['Remote - US'],
    workplaceType: 'remote',
    employmentType: 'full_time',
    postedAtConfidence: 'high',
    companyHqState: 'CA',
    companyIsStaffing: false,
    companyRule: null,
  });
  assert.equal(remoteCa.remoteNonWaHq, true);
  assert.equal(remoteCa.eligibility, 'REVIEW');
});

runTest('T-06', 'W-13 Verbatim citizenship, clearance, and sponsorship tags + exact spans', () => {
  const res = composeQualification({
    titleRaw: 'Software Engineer I',
    descriptionText: 'Must be a U.S. Citizen. Active Secret clearance required. Unable to sponsor work visas.',
    locationsRaw: ['Seattle, WA'],
    workplaceType: 'onsite',
    employmentType: 'full_time',
    postedAtConfidence: 'high',
    companyHqState: 'WA',
    companyIsStaffing: false,
    companyRule: null,
  });
  assert.ok(res.eligibilityTags.includes('CITIZENSHIP_REQUIRED'));
  assert.ok(res.eligibilityTags.includes('CLEARANCE_REQUIRED'));
  assert.ok(res.eligibilityTags.includes('NO_SPONSORSHIP'));
  assert.ok(Object.keys(res.eligibilitySpans).length >= 3);
});

runTest('T-07', 'Canonical URL strips tracking params and keeps native/req precedence', () => {
  const c1 = canonicalizeJobUrl('HTTPS://Boards.Greenhouse.IO/acme/jobs/123?utm_source=x&gh_src=y#top');
  const c2 = canonicalizeJobUrl('https://boards.greenhouse.io/acme/jobs/123');
  assert.equal(c1.canonicalUrl, c2.canonicalUrl);

  const keys = buildJobIdentityKeys({
    atsFamily: 'greenhouse',
    tenant: 'acme',
    nativeId: '123',
    companyName: 'Acme',
    requisitionId: 'REQ-9',
    canonicalUrl: c1.canonicalUrl,
    titleNormalized: 'software engineer i',
    primaryLocation: 'Seattle, WA',
  });
  assert.equal(keys.primaryIdentityKey, 'native:greenhouse:acme:123');
  assert.ok(keys.keys.some((k) => k.keyKind === 'fingerprint_v1'));
});

runTest('T-08', 'RFC 9110 Retry-After seconds + HTTP-date + full-jitter bounds', () => {
  const now = Date.parse('2026-12-06T18:00:00Z');
  const sec = parseRetryAfterHeader('120', now);
  assert.equal(sec.kind, 'seconds');
  assert.equal(sec.delayMs, 120_000);

  const dt = parseRetryAfterHeader('Sun, 06 Dec 2026 18:02:00 GMT', now);
  assert.equal(dt.kind, 'http_date');
  assert.equal(dt.delayMs, 120_000);

  const jit = computeFullJitterDelayMs({ attemptNo: 1, retryAfterMs: 45_000 });
  assert.ok(jit.computedDelayMs >= 45_000);
});

runTest('T-09', 'RFC 9309 robots.txt longest-match Allow beats shorter Disallow', () => {
  const body = `
User-agent: *
Disallow: /jobs/
Allow: /jobs/public/
`;
  assert.equal(evaluateRobotsTxt(body, '/jobs/private/1').allowed, false);
  assert.equal(evaluateRobotsTxt(body, '/jobs/public/1').allowed, true);
});

runTest('T-10', 'Recruiter PII redaction masks emails and phone numbers', () => {
  const clean = redactRecruiterPii('Contact recruiter jane.doe@company.com or 206-555-0199 today.');
  assert.ok(!clean.includes('jane.doe@company.com'));
  assert.ok(!clean.includes('206-555-0199'));
  assert.ok(clean.includes('[redacted-email]'));
  assert.ok(clean.includes('[redacted-phone]'));
});

runTest('T-11', '64-bit SimHash repost Hamming distance is 0 for identical text', () => {
  const a = computeSimHashHex('Software Engineer I Seattle WA build distributed services');
  const b = computeSimHashHex('Software Engineer I Seattle WA build distributed services');
  assert.equal(simHashHammingDistance(a, b), 0);
});

runTest('T-12', 'Quiet hours PT correctly flags 23:30 PT and allows 14:00 PT', () => {
  assert.equal(isWithinQuietHoursPt(new Date('2026-12-07T07:30:00Z')), true);
  assert.equal(isWithinQuietHoursPt(new Date('2026-12-06T22:00:00Z')), false);
});

if (!process.exitCode) {
  console.log('\nAll 12 deterministic verification checks passed (Zero-LLM).');
}
