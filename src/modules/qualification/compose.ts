import type {
  EligibilityDecision,
  GeographyClass,
  VerbatimEligibilityTag,
} from '../../contracts/index.ts';
import { ZADLOOP_POLICY_VERSION, ZADLOOP_RELEVANCE_VERSION } from '../../config/env.ts';
import { resolvePugetSoundGeography } from '../geo/resolver.ts';
import {
  detectStaffingSignals,
  evaluateExperience,
  evaluateJobTitle,
  extractVerbatimEligibilityTags,
} from './titles.ts';

export interface QualificationInput {
  titleRaw: string;
  descriptionText: string;
  locationsRaw: string[];
  workplaceType: string;
  employmentType: string;
  postedAtConfidence: 'high' | 'medium' | 'low' | 'none';
  companyHqState?: string | null;
  companyIsStaffing?: boolean;
  companyRule?: 'block' | 'allow' | 'watch' | null;
  settings?: {
    adjacentFamiliesEnabled?: boolean;
    extendedRingEnabled?: boolean;
    staffingDefault?: 'review' | 'normal' | 'hide';
  };
}

export interface ComposedQualification {
  policyVersion: string;
  titleNormalized: string;
  titleDecision: EligibilityDecision;
  matchedVariantId: string | null;
  matchedGrammarTokens: string[];
  experienceMinYears: number | null;
  experienceMaxYears: number | null;
  experienceEvidence: string | null;
  geographyClass: GeographyClass;
  corridorTags: string[];
  derivedCorridorNote: string | null;
  multiLocation: boolean;
  remoteNonWaHq: boolean;
  ferryRequired: boolean;
  eligibilityTags: VerbatimEligibilityTag[];
  eligibilitySpans: Record<string, string>;
  staffingFlag: boolean;
  staffingEvidence: string | null;
  eligibility: EligibilityDecision;
  reasonCodes: string[];
  confidence: 'high' | 'medium' | 'low';
  relevanceScore: number;
  relevanceComponents: Record<string, number>;
  relevanceVersion: string;
}

/**
 * Computes rel_v1 (0-100) deterministically — orders results ONLY, NEVER alters eligibility (INV-12).
 */
export function computeDeterministicRelevance(params: {
  titleDecision: EligibilityDecision;
  geographyClass: GeographyClass;
  postedAtConfidence: 'high' | 'medium' | 'low' | 'none';
  expClass: 'early' | 'ambiguous' | 'senior_exclude' | 'not_stated';
  isWatchedCompany: boolean;
}): { score: number; components: Record<string, number> } {
  const titlePts =
    params.titleDecision === 'MATCH'
      ? 40
      : params.titleDecision === 'MATCH_E'
        ? 30
        : params.titleDecision === 'REVIEW' || params.titleDecision === 'INTERN'
          ? 15
          : 0;

  const geoPts =
    params.geographyClass === 'EXACT_CITY'
      ? 25
      : params.geographyClass === 'TRANSIT_CORRIDOR'
        ? 22
        : params.geographyClass === 'NEAR_CITY'
          ? 18
          : params.geographyClass === 'HYBRID_REGION'
            ? 15
            : params.geographyClass === 'REMOTE_ELIGIBLE'
              ? 12
              : params.geographyClass === 'UNKNOWN'
                ? 5
                : 0;

  const datePts =
    params.postedAtConfidence === 'high' ? 15 : params.postedAtConfidence === 'medium' ? 8 : 0;

  const expPts =
    params.expClass === 'early' ? 10 : params.expClass === 'not_stated' ? 5 : params.expClass === 'ambiguous' ? 3 : 0;

  const watchPts = params.isWatchedCompany ? 10 : 0;

  const components = {
    title: titlePts,
    geography: geoPts,
    date_confidence: datePts,
    experience_fit: expPts,
    watched_company: watchPts,
  };
  const score = Math.min(100, titlePts + geoPts + datePts + expPts + watchPts);
  return { score, components };
}

export function composeQualification(input: QualificationInput): ComposedQualification {
  const titleEval = evaluateJobTitle(input.titleRaw, {
    adjacentFamiliesEnabled: input.settings?.adjacentFamiliesEnabled ?? false,
  });
  const expEval = evaluateExperience(input.descriptionText);
  const geoEval = resolvePugetSoundGeography({
    locationsRaw: input.locationsRaw,
    workplaceType: input.workplaceType,
    companyHqState: input.companyHqState,
    extendedRingEnabled: input.settings?.extendedRingEnabled ?? false,
  });
  const eligFacts = extractVerbatimEligibilityTags(input.descriptionText);
  const staffing = detectStaffingSignals(
    Boolean(input.companyIsStaffing),
    input.descriptionText
  );

  const reasons = [...titleEval.reasonCodes, ...geoEval.reasonCodes];
  let finalDecision: EligibilityDecision = titleEval.decision;

  // Experience gate (§18.2 / §18.8 step 10)
  if (finalDecision === 'MATCH' || finalDecision === 'MATCH_E' || finalDecision === 'REVIEW') {
    if (expEval.classification === 'senior_exclude') {
      if (titleEval.hasExplicitEarlyCareerModifier) {
        finalDecision = 'REVIEW';
        reasons.push('EXP:TITLE_DESC_CONTRADICTION_REVIEW');
      } else {
        finalDecision = 'EXCLUDE';
        reasons.push('EXP:MIN_3_PLUS_YEARS_EXCLUDE');
      }
    } else if (finalDecision === 'REVIEW' && expEval.classification === 'early' && !expEval.hasSeniorSignal) {
      finalDecision = 'MATCH';
      reasons.push('EXP:EARLY_CAREER_PROMOTED_REVIEW_TO_MATCH');
    } else if (expEval.hasSeniorSignal && finalDecision === 'MATCH') {
      finalDecision = 'REVIEW';
      reasons.push('EXP:DESC_SENIOR_SIGNAL_REVIEW');
    }
  }

  // Geography gate (O-08 / W-12)
  if (finalDecision !== 'EXCLUDE') {
    if (geoEval.geographyClass === 'OUTSIDE_REGION') {
      finalDecision = 'EXCLUDE';
      reasons.push('GEO:OUTSIDE_REGION_EXCLUDE');
    } else if (geoEval.geographyClass === 'UNKNOWN') {
      if (finalDecision === 'MATCH' || finalDecision === 'MATCH_E') {
        finalDecision = 'REVIEW';
        reasons.push('GEO:UNKNOWN_LOCATION_REVIEW');
      }
    } else if (geoEval.ferryRequired) {
      if (finalDecision === 'MATCH' || finalDecision === 'MATCH_E') {
        finalDecision = 'REVIEW';
        reasons.push('GEO:KITSAP_FERRY_REVIEW');
      }
    } else if (geoEval.remoteNonWaHq) {
      if (finalDecision === 'MATCH' || finalDecision === 'MATCH_E') {
        finalDecision = 'REVIEW';
        reasons.push('GEO:REMOTE_NON_WA_HQ_REVIEW');
      }
    }
  }

  // Staffing agency routing (DEC-POL-06: default REVIEW, allow overrides staffing)
  const staffingDefault = input.settings?.staffingDefault ?? 'review';
  if (staffing.staffingFlag && input.companyRule !== 'allow') {
    reasons.push('STAFFING:FLAGGED');
    if (staffingDefault === 'review' && (finalDecision === 'MATCH' || finalDecision === 'MATCH_E')) {
      finalDecision = 'REVIEW';
      reasons.push('DEC-POL-06:STAFFING_TO_REVIEW');
    } else if (staffingDefault === 'hide') {
      finalDecision = 'EXCLUDE';
      reasons.push('STAFFING:HIDDEN_BY_SETTING');
    }
  }

  const { score, components } = computeDeterministicRelevance({
    titleDecision: titleEval.decision,
    geographyClass: geoEval.geographyClass,
    postedAtConfidence: input.postedAtConfidence,
    expClass: expEval.classification,
    isWatchedCompany: input.companyRule === 'watch',
  });

  const confidence: 'high' | 'medium' | 'low' =
    finalDecision === 'MATCH' && geoEval.geographyClass === 'EXACT_CITY'
      ? 'high'
      : finalDecision === 'REVIEW' || geoEval.geographyClass === 'UNKNOWN'
        ? 'low'
        : 'medium';

  return {
    policyVersion: ZADLOOP_POLICY_VERSION,
    titleNormalized: titleEval.titleNormalized,
    titleDecision: titleEval.decision,
    matchedVariantId: titleEval.matchedVariantId,
    matchedGrammarTokens: titleEval.matchedGrammarTokens,
    experienceMinYears: expEval.minYears,
    experienceMaxYears: expEval.maxYears,
    experienceEvidence: expEval.evidence,
    geographyClass: geoEval.geographyClass,
    corridorTags: geoEval.corridorTags,
    derivedCorridorNote: geoEval.derivedCorridorNote,
    multiLocation: geoEval.multiLocation,
    remoteNonWaHq: geoEval.remoteNonWaHq,
    ferryRequired: geoEval.ferryRequired,
    eligibilityTags: eligFacts.tags,
    eligibilitySpans: eligFacts.spans,
    staffingFlag: staffing.staffingFlag,
    staffingEvidence: staffing.staffingEvidence,
    eligibility: finalDecision,
    reasonCodes: Array.from(new Set(reasons)),
    confidence,
    relevanceScore: score,
    relevanceComponents: components,
    relevanceVersion: ZADLOOP_RELEVANCE_VERSION,
  };
}
