import type { EligibilityDecision, VerbatimEligibilityTag } from '../../contracts/index.ts';
import { normalizeTextKey, TITLE_CORPUS } from '../../data/corpora.ts';

export interface TitleEvaluation {
  titleNormalized: string;
  decision: EligibilityDecision;
  matchedVariantId: string | null;
  matchedGrammarTokens: string[];
  reasonCodes: string[];
  hasExplicitEarlyCareerModifier: boolean;
}

const CATALOGUE_BY_NORM = new Map(
  TITLE_CORPUS.filter((t) => !t.isSearchExpressionOnly && t.disposition !== 'duplicate').map((t) => [
    normalizeTextKey(t.titleText),
    t,
  ])
);

function expandTitleAbbreviations(norm: string): string {
  return norm
    .replace(/\bswe\b/g, 'software engineer')
    .replace(/\bsde\b/g, 'software development engineer')
    .replace(/\bsdet\b/g, 'software development engineer in test')
    .replace(/\bamts\b/g, 'associate member of technical staff')
    .replace(/\bmts\b/g, 'member of technical staff')
    .replace(/\bjr\.?\b/g, 'junior')
    .replace(/\bsr\.?\b/g, 'senior')
    .replace(/\bassoc\.?\b/g, 'associate')
    .replace(/\beng\.?\b/g, 'engineer')
    .replace(/\bdev\.?\b/g, 'developer');
}

export function evaluateJobTitle(
  titleRaw: string,
  options: { adjacentFamiliesEnabled?: boolean } = {}
): TitleEvaluation {
  const norm = normalizeTextKey(titleRaw);
  const expanded = expandTitleAbbreviations(norm);
  const tokens: string[] = [];
  const reasons: string[] = [];

  const earlyMod =
    /\b(new grad|university grad|university graduate|entry[\s-]*level|early[\s-]*career|junior|associate|campus|college grad|graduate program|rotational|recent grad)\b/.test(
      expanded
    );

  // Step 0: Exact catalogue lookup first (O-07 / §18.8)
  const cat = CATALOGUE_BY_NORM.get(norm);
  if (cat && cat.expectedDecision !== 'DATA_ONLY') {
    reasons.push(`CATALOGUE:${cat.code}`);
    let decision: EligibilityDecision = cat.expectedDecision;
    if (decision === 'ADJ' && !options.adjacentFamiliesEnabled) {
      decision = 'EXCLUDE';
      reasons.push('ADJ_OFF_BY_DEFAULT');
    }
    return {
      titleNormalized: norm,
      decision,
      matchedVariantId: cat.code,
      matchedGrammarTokens: [cat.family],
      reasonCodes: reasons,
      hasExplicitEarlyCareerModifier: earlyMod,
    };
  }

  // Step 2: Internship / Co-op isolation
  if (/\b(intern|internship|co-?op)\b/.test(expanded)) {
    tokens.push('INTERN');
    reasons.push('GRAMMAR:INTERN_PIPELINE');
    return {
      titleNormalized: norm,
      decision: 'INTERN',
      matchedVariantId: null,
      matchedGrammarTokens: tokens,
      reasonCodes: reasons,
      hasExplicitEarlyCareerModifier: true,
    };
  }

  // Step 3: Hard negatives (senior / staff / principal / III / IV / manager / director)
  if (
    /\b(senior|staff|principal|distinguished|fellow|lead|manager|director|vp|vice president|chief|architect|iii|iv|v|3|4|5)\b/.test(
      expanded
    ) &&
    !earlyMod
  ) {
    tokens.push('HARD_NEGATIVE');
    reasons.push('GRAMMAR:HARD_NEGATIVE_SENIORITY');
    return {
      titleNormalized: norm,
      decision: 'EXCLUDE',
      matchedVariantId: null,
      matchedGrammarTokens: tokens,
      reasonCodes: reasons,
      hasExplicitEarlyCareerModifier: false,
    };
  }

  // Step 4: Role check vs Adjacent families
  const isAdjacentRole =
    /\b(data analyst|business intelligence|bi analyst|it support|help desk|sales engineer|solutions consultant|developer advocate|developer relations|devrel|technical recruiter|product manager|program manager|project manager)\b/.test(
      expanded
    );
  const isCoreTechRole =
    /\b(software|developer|backend|back-end|frontend|front-end|full[\s-]*stack|systems engineer|cloud engineer|devops|site reliability|sre|platform engineer|embedded|firmware|mobile|ios|android|machine learning|ml engineer|ai engineer|data engineer|security engineer|infrastructure engineer|member of technical staff|engineer in test|qa automation)\b/.test(
      expanded
    );

  if (!isCoreTechRole) {
    if (isAdjacentRole) {
      tokens.push('ADJACENT_FAMILY');
      reasons.push(options.adjacentFamiliesEnabled ? 'GRAMMAR:ADJ_ENABLED' : 'GRAMMAR:ADJ_OFF_DEFAULT');
      return {
        titleNormalized: norm,
        decision: options.adjacentFamiliesEnabled ? 'ADJ' : 'EXCLUDE',
        matchedVariantId: null,
        matchedGrammarTokens: tokens,
        reasonCodes: reasons,
        hasExplicitEarlyCareerModifier: earlyMod,
      };
    }
    reasons.push('GRAMMAR:NO_TECH_ROLE');
    return {
      titleNormalized: norm,
      decision: 'EXCLUDE',
      matchedVariantId: null,
      matchedGrammarTokens: ['NON_TECH'],
      reasonCodes: reasons,
      hasExplicitEarlyCareerModifier: false,
    };
  }

  tokens.push('CORE_TECH_ROLE');

  const hasLevelI = /(?:^|[\s,\-/])(i|1)(?:$|[\s,\-/])/.test(expanded);
  const hasLevelII = /(?:^|[\s,\-/])(ii|2)(?:$|[\s,\-/])/.test(expanded);
  const hasRangeIII = /\b(i\/ii|1\/2|i\s*-\s*ii|1\s*-\s*2)\b/.test(expanded);

  // Step 5: Explicit early-career modifier overrides Level II (DEC-CONFLICT-TITLE-01)
  if (earlyMod) {
    tokens.push('EARLY_CAREER_MODIFIER');
    reasons.push(hasLevelII ? 'DEC-CONFLICT-TITLE-01:EARLY_MOD_OVERRIDES_II' : 'GRAMMAR:EARLY_MOD_MATCH');
    return {
      titleNormalized: norm,
      decision: 'MATCH',
      matchedVariantId: null,
      matchedGrammarTokens: tokens,
      reasonCodes: reasons,
      hasExplicitEarlyCareerModifier: true,
    };
  }

  // Step 5a: I/II ranges → REVIEW
  if (hasRangeIII) {
    tokens.push('LEVEL_I_II_RANGE');
    reasons.push('GRAMMAR:LEVEL_RANGE_REVIEW');
    return {
      titleNormalized: norm,
      decision: 'REVIEW',
      matchedVariantId: null,
      matchedGrammarTokens: tokens,
      reasonCodes: reasons,
      hasExplicitEarlyCareerModifier: false,
    };
  }

  // Step 6: Level I → MATCH
  if (hasLevelI) {
    tokens.push('LEVEL_I');
    reasons.push('GRAMMAR:LEVEL_I_MATCH');
    return {
      titleNormalized: norm,
      decision: 'MATCH',
      matchedVariantId: null,
      matchedGrammarTokens: tokens,
      reasonCodes: reasons,
      hasExplicitEarlyCareerModifier: false,
    };
  }

  // Step 8: Bare Level II → REVIEW (DEC-CONFLICT-TITLE-01)
  if (hasLevelII) {
    tokens.push('LEVEL_II_BARE');
    reasons.push('DEC-CONFLICT-TITLE-01:BARE_II_REVIEW');
    return {
      titleNormalized: norm,
      decision: 'REVIEW',
      matchedVariantId: null,
      matchedGrammarTokens: tokens,
      reasonCodes: reasons,
      hasExplicitEarlyCareerModifier: false,
    };
  }

  // Step 9: Bare core tech role → REVIEW (verified against description experience)
  tokens.push('BARE_ROLE');
  reasons.push('GRAMMAR:BARE_ROLE_REVIEW');
  return {
    titleNormalized: norm,
    decision: 'REVIEW',
    matchedVariantId: null,
    matchedGrammarTokens: tokens,
    reasonCodes: reasons,
    hasExplicitEarlyCareerModifier: false,
  };
}

export interface ExperienceEvaluation {
  minYears: number | null;
  maxYears: number | null;
  evidence: string | null;
  classification: 'early' | 'ambiguous' | 'senior_exclude' | 'not_stated';
  hasSeniorSignal: boolean;
}

export function evaluateExperience(descriptionText: string): ExperienceEvaluation {
  const text = descriptionText || '';

  // Graduation window detection
  const gradMatch =
    /(graduating\s+(?:between|in)\s+[^.;]{3,50}|class\s+of\s+202[5-8]|graduated\s+within\s+the\s+last\s+(?:12|18|24)\s+months)/i.exec(
      text
    );
  if (gradMatch) {
    return {
      minYears: 0,
      maxYears: 1,
      evidence: gradMatch[0].trim(),
      classification: 'early',
      hasSeniorSignal: false,
    };
  }

  const seniorSignal =
    /\b(lead a team of|manage a team|mentor junior engineers|own the architecture|set technical direction)\b/i.test(
      text
    );

  // Range: "0-2 years", "1-2 years", "0 to 2 years"
  const rangeMatch =
    /(\d{1,2})\s*(?:-|–|—|to)\s*(\d{1,2})\s*\+?\s*years?(?:\s+of)?(?:\s+[a-z\s]{0,25})?\s+experience/i.exec(
      text
    );
  if (rangeMatch) {
    const min = Number(rangeMatch[1]);
    const max = Number(rangeMatch[2]);
    if (min <= 1 || (min <= 2 && max <= 2)) {
      return {
        minYears: min,
        maxYears: max,
        evidence: rangeMatch[0].trim(),
        classification: 'early',
        hasSeniorSignal: seniorSignal,
      };
    }
    if (min >= 3) {
      return {
        minYears: min,
        maxYears: max,
        evidence: rangeMatch[0].trim(),
        classification: 'senior_exclude',
        hasSeniorSignal: seniorSignal,
      };
    }
    return {
      minYears: min,
      maxYears: max,
      evidence: rangeMatch[0].trim(),
      classification: 'ambiguous',
      hasSeniorSignal: seniorSignal,
    };
  }

  // Minimum / Plus: "1+ years", "2+ years", "3+ years", "minimum of 3 years", "at least 2 years"
  const minMatch =
    /(?:minimum\s+of\s+|at\s+least\s+)?(\d{1,2})\s*(?:\+|or\s+more)?\s*years?(?:\s+of)?(?:\s+[a-z\s]{0,25})?\s+experience/i.exec(
      text
    );
  if (minMatch) {
    const min = Number(minMatch[1]);
    if (min <= 1) {
      return {
        minYears: min,
        maxYears: null,
        evidence: minMatch[0].trim(),
        classification: 'early',
        hasSeniorSignal: seniorSignal,
      };
    }
    if (min === 2) {
      return {
        minYears: 2,
        maxYears: null,
        evidence: minMatch[0].trim(),
        classification: 'ambiguous',
        hasSeniorSignal: seniorSignal,
      };
    }
    return {
      minYears: min,
      maxYears: null,
      evidence: minMatch[0].trim(),
      classification: 'senior_exclude',
      hasSeniorSignal: seniorSignal,
    };
  }

  return {
    minYears: null,
    maxYears: null,
    evidence: null,
    classification: seniorSignal ? 'ambiguous' : 'not_stated',
    hasSeniorSignal: seniorSignal,
  };
}

/**
 * Verbatim Eligibility Tags extractor (W-13 / §18.9 / NG-07):
 * Strictly extracts literal spans with ZERO inference.
 */
export function extractVerbatimEligibilityTags(descriptionText: string): {
  tags: VerbatimEligibilityTag[];
  spans: Record<string, string>;
} {
  const text = descriptionText || '';
  const tags: VerbatimEligibilityTag[] = [];
  const spans: Record<string, string> = {};

  const patterns: Array<{ tag: VerbatimEligibilityTag; re: RegExp }> = [
    {
      tag: 'CITIZENSHIP_REQUIRED',
      re: /([^.;\n]{0,40}\b(?:u\.?s\.?\s+citizenship|u\.?s\.?\s+citizen|u\.?s\.?\s+person\s*\(?(?:itar|ear)\)?|itar|export\s+control\s+requirements?)\b[^.;\n]{0,60})/i,
    },
    {
      tag: 'CLEARANCE_REQUIRED',
      re: /([^.;\n]{0,40}\b(?:security\s+clearance|active\s+(?:secret|top\s+secret|ts\/sci)|public\s+trust\s+clearance|polygraph)\b[^.;\n]{0,60})/i,
    },
    {
      tag: 'NO_SPONSORSHIP',
      re: /([^.;\n]{0,40}\b(?:unable\s+to\s+sponsor|will\s+not\s+sponsor|does\s+not\s+sponsor|no\s+visa\s+sponsorship|not\s+offering\s+(?:visa\s+)?sponsorship|without\s+(?:requiring\s+)?(?:current\s+or\s+future\s+)?(?:visa\s+)?sponsorship)\b[^.;\n]{0,60})/i,
    },
    {
      tag: 'SPONSORSHIP_AVAILABLE',
      re: /([^.;\n]{0,40}\b(?:visa\s+sponsorship\s+(?:is\s+)?available|will\s+sponsor\s+(?:h-?1b|visas?|work\s+authorization)|sponsorship\s+provided|h-?1b\s+and\s+stem\s+opt\s+welcome)\b[^.;\n]{0,60})/i,
    },
  ];

  for (const p of patterns) {
    const m = p.re.exec(text);
    if (m) {
      tags.push(p.tag);
      spans[p.tag] = m[1].replace(/\s+/g, ' ').trim();
    }
  }

  if (tags.length === 0) {
    tags.push('NOT_STATED');
  }

  return { tags, spans };
}

export function detectStaffingSignals(
  companyIsKnownStaffing: boolean,
  descriptionText: string
): { staffingFlag: boolean; staffingEvidence: string | null } {
  if (companyIsKnownStaffing) {
    return { staffingFlag: true, staffingEvidence: 'Matched reviewed staffing agency list' };
  }
  const m =
    /\b(on behalf of our client|w2 contract through|our direct client is seeking|staffing partner)\b/i.exec(
      descriptionText
    );
  if (m) {
    return { staffingFlag: true, staffingEvidence: m[0] };
  }
  return { staffingFlag: false, staffingEvidence: null };
}
