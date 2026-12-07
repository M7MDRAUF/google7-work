import type { GeographyClass } from '../../contracts/index.ts';
import { GEO_ALIASES, GEO_CORPUS, normalizeTextKey } from '../../data/corpora.ts';

export interface GeoResolution {
  geographyClass: GeographyClass;
  corridorTags: string[];
  derivedCorridorNote: string | null;
  multiLocation: boolean;
  remoteNonWaHq: boolean;
  ferryRequired: boolean;
  reasonCodes: string[];
  matchedPlaces: string[];
}

// Explicit false-positive rejection guards (W-12)
const OUT_OF_STATE_GUARDS: Array<{ re: RegExp; code: string }> = [
  { re: /\bperth\s*,?\s*wa\b|\bwestern\s+australia\b|\baustralia\b/i, code: 'GUARD:PERTH_WESTERN_AUSTRALIA' },
  { re: /\bvancouver\s*,?\s*wa\b/i, code: 'GUARD:VANCOUVER_WA_CLARK_COUNTY_OUTSIDE_PUGET_SOUND' },
  { re: /\bvancouver\s*,?\s*(?:bc|british\s+columbia|canada)\b/i, code: 'GUARD:VANCOUVER_BC_CANADA' },
  { re: /\bbellevue\s*,?\s*(?:ne|nebraska|ky|kentucky|oh|ohio|ia|iowa)\b/i, code: 'GUARD:SAME_NAME_BELLEVUE_NON_WA' },
  { re: /\bredmond\s*,?\s*(?:or|oregon|ut|utah)\b/i, code: 'GUARD:SAME_NAME_REDMOND_NON_WA' },
  { re: /\beverett\s*,?\s*(?:ma|massachusetts|pa|pennsylvania)\b/i, code: 'GUARD:SAME_NAME_EVERETT_NON_WA' },
  { re: /\bkent\s*,?\s*(?:oh|ohio|ct|connecticut|uk|england)\b/i, code: 'GUARD:SAME_NAME_KENT_NON_WA' },
  { re: /\b(?:washington\s*,?\s*d\.?c\.?|district\s+of\s+columbia|d\.c\.)\b/i, code: 'GUARD:WASHINGTON_DC' },
  { re: /\b(?:spokane|yakima|tri-cities|kennewick|richland|pasco|walla\s+walla|wenatchee|pullman)\s*,?\s*wa\b/i, code: 'GUARD:WA_OUTSIDE_PUGET_SOUND' },
];

const ACTIVE_PLACES = GEO_CORPUS.filter((g) => g.status === 'active');
const PLACE_BY_CODE = new Map(GEO_CORPUS.map((g) => [g.code, g]));

function splitLocationSegments(locationsRaw: string[]): string[] {
  const out: string[] = [];
  for (const raw of locationsRaw) {
    const parts = raw
      .split(/[;|•\n]/)
      .map((p) => p.trim())
      .filter(Boolean);
    out.push(...parts);
  }
  return out;
}

export function resolvePugetSoundGeography(input: {
  locationsRaw: string[];
  workplaceType?: string | null;
  companyHqState?: string | null;
  extendedRingEnabled?: boolean;
}): GeoResolution {
  const segments = splitLocationSegments(input.locationsRaw);
  const reasons: string[] = [];
  const corridors = new Set<string>();
  const matchedPlaces: string[] = [];

  if (segments.length === 0) {
    return {
      geographyClass: 'UNKNOWN',
      corridorTags: [],
      derivedCorridorNote: null,
      multiLocation: false,
      remoteNonWaHq: false,
      ferryRequired: false,
      reasonCodes: ['GEO:EMPTY_LOCATION'],
      matchedPlaces: [],
    };
  }

  let bestClass: GeographyClass | null = null;
  let ferryRequired = false;
  let hasPugetSoundHit = false;
  let hasNonPugetHubHit = false;
  let remoteWaEligible = false;
  let remoteNonWaHq = false;
  let sawBareWashington = false;

  const rank: Record<GeographyClass, number> = {
    EXACT_CITY: 6,
    TRANSIT_CORRIDOR: 5,
    NEAR_CITY: 4,
    HYBRID_REGION: 3,
    REMOTE_ELIGIBLE: 2,
    UNKNOWN: 1,
    OUTSIDE_REGION: 0,
  };

  const promote = (candidate: GeographyClass) => {
    if (!bestClass || rank[candidate] > rank[bestClass]) {
      bestClass = candidate;
    }
  };

  for (const seg of segments) {
    const norm = normalizeTextKey(seg);

    // Check explicit false-positive guards FIRST (W-12)
    let guarded = false;
    for (const guard of OUT_OF_STATE_GUARDS) {
      if (guard.re.test(seg)) {
        reasons.push(guard.code);
        hasNonPugetHubHit = true;
        guarded = true;
        break;
      }
    }
    if (guarded) continue;

    // Bare "Washington" without city/region context → UNKNOWN (W-12)
    if (/^washington(\s*,?\s*(us|usa|united states))?$/i.test(norm)) {
      sawBareWashington = true;
      reasons.push('GUARD:BARE_WASHINGTON_UNKNOWN');
      continue;
    }

    // Check neighborhood/regional aliases
    let matchedInSeg = false;
    for (const alias of GEO_ALIASES) {
      const aliasNorm = normalizeTextKey(alias.aliasText);
      const re = new RegExp(`\\b${aliasNorm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
      if (re.test(norm)) {
        const place = PLACE_BY_CODE.get(alias.placeCode);
        if (place && place.status === 'active') {
          hasPugetSoundHit = true;
          matchedInSeg = true;
          matchedPlaces.push(`${alias.aliasText} (${alias.parentCity})`);
          if (place.corridorTag) corridors.add(place.corridorTag);
          promote(place.geoClass);
          reasons.push(`GEO:ALIAS:${alias.placeCode}`);
        }
      }
    }

    // Check active places & GTFS stations (status='future' NEVER upgrades class — W-11)
    for (const place of ACTIVE_PLACES) {
      if (place.extendedRing && !input.extendedRingEnabled) continue;
      const re = new RegExp(`\\b${normalizeTextKey(place.name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
      if (!re.test(norm)) continue;

      // Same-name cities (Bellevue, Redmond, Everett, Kent, Auburn, Lakewood) require WA context or no conflicting state
      const otherStateMatch = /,\s*(al|ak|az|ar|ca|co|ct|de|fl|ga|hi|id|il|in|ia|ks|ky|la|me|md|ma|mi|mn|ms|mo|mt|ne|nv|nh|nj|nm|ny|nc|nd|oh|ok|or|pa|ri|sc|sd|tn|tx|ut|vt|va|wv|wi|wy|dc|bc|on|ab|uk|au)\b/i.exec(
        seg
      );
      if (otherStateMatch) {
        reasons.push(`GUARD:OTHER_STATE_${otherStateMatch[1].toUpperCase()}`);
        hasNonPugetHubHit = true;
        continue;
      }

      hasPugetSoundHit = true;
      matchedInSeg = true;
      matchedPlaces.push(`${place.name}, WA (${place.asOfDate})`);
      if (place.corridorTag) corridors.add(place.corridorTag);
      if (place.ferryRequired) {
        ferryRequired = true;
        reasons.push(`GEO:KITSAP_FERRY:${place.code}`);
      }
      promote(place.geoClass);
      reasons.push(`GEO:PLACE:${place.code}`);
    }

    // Check Remote clauses (DEC-GEO-02 / W-12)
    if (!matchedInSeg && /\bremote\b/i.test(norm)) {
      const explicitWaRemote = /\b(wa|washington|seattle|puget\s+sound)\b/i.test(norm);
      const isUsRemote = /\b(us|usa|united\s+states|north\s+america)\b/i.test(norm) || norm === 'remote';
      if (explicitWaRemote) {
        remoteWaEligible = true;
        promote('REMOTE_ELIGIBLE');
        reasons.push('GEO:REMOTE_WA_EXPLICIT');
      } else if (isUsRemote) {
        if (input.companyHqState === 'WA') {
          remoteWaEligible = true;
          promote('REMOTE_ELIGIBLE');
          reasons.push('GEO:REMOTE_US_WA_HQ');
        } else {
          // W-12 confirmed rule: Remote - US with non-WA HQ (e.g. SF/NY) routes to REVIEW
          remoteNonWaHq = true;
          promote('REMOTE_ELIGIBLE');
          reasons.push('DEC-GEO-02:REMOTE_US_NON_WA_HQ_REVIEW');
        }
      }
    } else if (!matchedInSeg) {
      hasNonPugetHubHit = true;
    }
  }

  // Hybrid label upgrade when in-region office matched
  if (hasPugetSoundHit && input.workplaceType === 'hybrid' && bestClass === 'NEAR_CITY') {
    bestClass = 'HYBRID_REGION';
  }

  // Multi-location flag: Seattle + another hub (e.g., Seattle; New York) qualifies with tag (W-12)
  const multiLocation = hasPugetSoundHit && (hasNonPugetHubHit || segments.length > 1);
  if (multiLocation) {
    reasons.push('DEC-GEO-02:MULTI_LOCATION_PUGET_SOUND_INCLUDED');
  }

  let finalClass: GeographyClass = bestClass ?? 'OUTSIDE_REGION';
  if (!hasPugetSoundHit && !remoteWaEligible && !remoteNonWaHq) {
    finalClass = sawBareWashington ? 'UNKNOWN' : 'OUTSIDE_REGION';
    if (finalClass === 'OUTSIDE_REGION' && reasons.length === 0) {
      reasons.push('GEO:OUTSIDE_PUGET_SOUND');
    }
  }

  const corridorList = Array.from(corridors);
  const derivedCorridorNote =
    corridorList.length > 0
      ? 'Derived from city/station lookup against Sound Transit GTFS (INV-12); not street-address verified.'
      : null;

  return {
    geographyClass: finalClass,
    corridorTags: corridorList,
    derivedCorridorNote,
    multiLocation,
    remoteNonWaHq: hasPugetSoundHit ? false : remoteNonWaHq,
    ferryRequired: hasPugetSoundHit ? ferryRequired : false,
    reasonCodes: Array.from(new Set(reasons)),
    matchedPlaces: Array.from(new Set(matchedPlaces)),
  };
}
