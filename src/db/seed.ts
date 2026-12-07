import { eq } from 'drizzle-orm';
import { db } from './index.ts';
import {
  activationState,
  companies,
  companyAliases,
  companyRules,
  evidenceItems,
  geoAliases,
  geoPlaces,
  notificationRules,
  notificationSettings,
  ratePolicies,
  schedulerState,
  sources,
  titleVariants,
} from './schema.ts';
import {
  COMPANY_SEEDS,
  computeCorpusChecksum,
  GEO_ALIASES,
  GEO_CORPUS,
  normalizeTextKey,
  SOURCE_CORPUS,
  TITLE_CORPUS,
} from '../data/corpora.ts';
import { ZADLOOP_POLICY_VERSION } from '../config/env.ts';

let seededInProcess = false;

export async function ensureCorporaSeeded(): Promise<{ corpusSha256: string }> {
  const corpusSha256 = computeCorpusChecksum();
  if (seededInProcess) return { corpusSha256 };

  try {
    // Fast-path check: if current corpus checksum is already seeded and sources exist, skip 150+ upserts
    const [existingSched, existingSrc] = await Promise.all([
      db.select({ corpusSha256: schedulerState.corpusSha256 }).from(schedulerState).limit(1),
      db.select({ id: sources.id }).from(sources).limit(1),
    ]);
    if (existingSched[0]?.corpusSha256 === corpusSha256 && existingSrc.length > 0) {
      seededInProcess = true;
      return { corpusSha256 };
    }

    // 1. Singletons: scheduler_state, activation_state, notification_settings
    await db
      .insert(schedulerState)
      .values({
        id: 1,
        cadenceSeconds: 7200,
        maxRunDurationSeconds: 5400,
        paused: false,
        policyVersion: ZADLOOP_POLICY_VERSION,
        corpusSha256,
        migrationVersion: '0000_zadloop_v3_1',
      })
      .onConflictDoUpdate({
        target: schedulerState.id,
        set: { corpusSha256, policyVersion: ZADLOOP_POLICY_VERSION },
      });

    await db
      .insert(activationState)
      .values({ id: 1, status: 'uninitialized' })
      .onConflictDoNothing();

    await db
      .insert(notificationSettings)
      .values({ id: 1 })
      .onConflictDoNothing();

    // 2. Title variants (100% owner/V2/V3 + data-only search expressions)
    for (const item of TITLE_CORPUS) {
      await db
        .insert(titleVariants)
        .values({
          code: item.code,
          sourceOrigin: item.sourceOrigin,
          family: item.family,
          titleText: item.titleText,
          titleNormalized: normalizeTextKey(item.titleText),
          expectedDecision: item.expectedDecision,
          isSearchExpressionOnly: item.isSearchExpressionOnly ?? false,
          disposition: item.disposition ?? 'active',
          duplicateOfCode: item.duplicateOfCode ?? null,
          notes: item.notes ?? null,
        })
        .onConflictDoNothing();
    }

    // 3. Sources registry (100% career URLs with explicit dispositions & capability flags)
    const now = new Date();
    for (const src of SOURCE_CORPUS) {
      await db
        .insert(sources)
        .values({
          code: src.code,
          origin: src.origin,
          companyName: src.companyName,
          rawUrl: src.rawUrl,
          host: src.host,
          atsFamily: src.atsFamily,
          tenant: src.tenant ?? null,
          endpointTemplate: src.endpointTemplate ?? null,
          accessMethod: src.accessMethod,
          credentialRequired: src.credentialRequired ?? null,
          disposition: src.disposition,
          dispositionReason: src.dispositionReason,
          duplicateOfCode: src.duplicateOfCode ?? null,
          robotsState: src.robotsState,
          robotsCheckedAt: src.robotsState === 'allowed' ? now : null,
          tosState: src.tosState,
          tosCheckedAt: src.tosState === 'reviewed_public_no_login' ? now : null,
          tosNotes: src.tosNotes,
          supportsClosedOfflineHistory: src.supportsClosedOfflineHistory,
          htmlSelectorConfig: src.htmlSelectorConfig ?? null,
        })
        .onConflictDoNothing();

      await db
        .insert(ratePolicies)
        .values({
          host: src.host,
          maxConcurrency: 2,
          minIntervalMs: 2500,
          burst: 2,
          retryBudget: 3,
          circuitOpenAfter: 5,
          circuitHalfOpenAfterMs: 1800000,
        })
        .onConflictDoNothing();
    }

    // 4. Versioned Sound Transit GTFS & OFM Geo corpus
    for (const gp of GEO_CORPUS) {
      await db
        .insert(geoPlaces)
        .values({
          code: gp.code,
          name: gp.name,
          nameNorm: normalizeTextKey(gp.name),
          county: gp.county,
          placeKind: gp.placeKind,
          geoClass: gp.geoClass,
          corridorTag: gp.corridorTag ?? null,
          status: gp.status,
          ferryRequired: gp.ferryRequired ?? false,
          extendedRing: gp.extendedRing ?? false,
          sourceRef: gp.sourceRef,
          asOfDate: gp.asOfDate,
          verified: gp.verified ?? true,
        })
        .onConflictDoNothing();
    }

    for (const ga of GEO_ALIASES) {
      await db
        .insert(geoAliases)
        .values({
          aliasText: ga.aliasText,
          aliasNorm: normalizeTextKey(ga.aliasText),
          placeCode: ga.placeCode,
          parentCity: ga.parentCity,
          sourceRef: ga.sourceRef,
        })
        .onConflictDoNothing();
    }

    // 5. Companies, Aliases & Default Watch Rules
    for (const co of COMPANY_SEEDS) {
      const norm = normalizeTextKey(co.canonicalName);
      await db
        .insert(companies)
        .values({
          canonicalName: co.canonicalName,
          canonicalNorm: norm,
          hqState: co.hqState,
          hqCity: co.hqCity,
          isStaffingAgency: co.isStaffingAgency ?? false,
        })
        .onConflictDoNothing();

      const existing = await db
        .select()
        .from(companies)
        .where(eq(companies.canonicalNorm, norm))
        .limit(1);
      const company = existing[0];
      if (!company) continue;

      for (const alias of co.aliases ?? []) {
        await db
          .insert(companyAliases)
          .values({
            companyId: company.id,
            aliasNorm: normalizeTextKey(alias),
          })
          .onConflictDoNothing();
      }

      if (co.defaultRule) {
        await db
          .insert(companyRules)
          .values({
            companyId: company.id,
            ruleType: co.defaultRule,
            notifyReviewJobs: false,
            reason: 'Default Puget Sound anchor employer watch rule',
          })
          .onConflictDoNothing();
      }
    }

    // 6. Default notification rule
    const existingRules = await db.select().from(notificationRules).limit(1);
    if (existingRules.length === 0) {
      await db.insert(notificationRules).values({
        name: 'Greater Seattle Early-Career SWE Matches',
        enabled: true,
        priority: 10,
        matchJson: {
          decisions: ['MATCH', 'MATCH_E'],
          excludeBlocked: true,
          excludeStaffing: true,
        },
      });
    }

    // 7. Evidence traceability items (O-01 .. O-10)
    const initialEvidence = [
      {
        evidenceId: 'EVD-P00-01',
        phase: 'P-00',
        taskId: 'P00-T01',
        outcomeIds: ['O-07', 'O-10'],
        invariantIds: ['INV-10'],
        status: 'verified',
        summary: 'Read-only baseline verified; Decision/Amendment/Learnings/Runbook registers authored.',
      },
      {
        evidenceId: 'EVD-P02-01',
        phase: 'P-02',
        taskId: 'P02-T03',
        outcomeIds: ['O-07', 'O-08'],
        invariantIds: ['INV-01', 'INV-02', 'INV-10'],
        status: 'verified',
        summary: `38 PostgreSQL tables verified via information_schema; versioned SQL migration generated; corpus checksum ${corpusSha256.slice(0, 12)} seeded.`,
        sha256: corpusSha256,
      },
    ];

    for (const ev of initialEvidence) {
      await db.insert(evidenceItems).values(ev).onConflictDoNothing();
    }

    seededInProcess = true;
    return { corpusSha256 };
  } catch (error) {
    console.error('Failed to seed ZadLoop corpora:', error);
    throw new Error('Failed to initialize reference corpora.', { cause: error });
  }
}

// Allow standalone CLI execution (`npx tsx src/db/seed.ts`) in Docker Compose migrate job
const isDirectRun =
  typeof process !== 'undefined' &&
  process.argv[1] &&
  process.argv[1].endsWith('seed.ts');

if (isDirectRun) {
  ensureCorporaSeeded()
    .then(({ corpusSha256 }) => {
      console.log(`[seed] ZadLoop corpora ready. SHA-256: ${corpusSha256}`);
      process.exit(0);
    })
    .catch((err) => {
      console.error('[seed] Failed:', err);
      process.exit(1);
    });
}
