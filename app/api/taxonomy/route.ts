import { NextRequest, NextResponse } from 'next/server';
import { asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../../src/db/index.ts';
import {
  companies,
  companyRules,
  geoAliases,
  geoPlaces,
  settingsAudit,
  titleVariants,
} from '../../../src/db/schema.ts';
import { ensureCorporaSeeded } from '../../../src/db/seed.ts';
import { normalizeTextKey } from '../../../src/data/corpora.ts';
import { requireAuthenticatedUser } from '../../../src/lib/auth-server.ts';
import { handleRouteError } from '../../../src/lib/api-helpers.ts';
import { getDbNowUtc } from '../../../src/modules/scheduler/engine.ts';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    await requireAuthenticatedUser(req);
    await ensureCorporaSeeded();

    const [titles, places, aliases, companyList, rules] = await Promise.all([
      db.select().from(titleVariants).orderBy(asc(titleVariants.family), asc(titleVariants.code)),
      db.select().from(geoPlaces).orderBy(asc(geoPlaces.county), asc(geoPlaces.name)),
      db.select().from(geoAliases).orderBy(asc(geoAliases.aliasText)),
      db.select().from(companies).orderBy(asc(companies.canonicalName)),
      db.select().from(companyRules),
    ]);

    const ruleMap = new Map(rules.map((r) => [r.companyId, r]));

    return NextResponse.json({
      titleVariants: titles,
      geoPlaces: places,
      geoAliases: aliases,
      companies: companyList.map((c) => ({
        ...c,
        rule: ruleMap.get(c.id) ?? null,
      })),
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

const TaxonomyMutationSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('add_title_variant'),
    titleText: z.string().min(2).max(160),
    family: z.string().min(2).max(60).default('F01_SWE'),
    expectedDecision: z.enum(['MATCH', 'MATCH_E', 'REVIEW', 'INTERN', 'ADJ', 'EXCLUDE']),
    notes: z.string().max(400).optional(),
  }),
  z.object({
    kind: z.literal('set_company_rule'),
    companyId: z.string().uuid(),
    ruleType: z.enum(['block', 'allow', 'watch', 'none']),
    notifyReviewJobs: z.boolean().optional(),
    reason: z.string().max(300).optional(),
  }),
]);

export async function POST(req: NextRequest) {
  try {
    const user = await requireAuthenticatedUser(req);
    await ensureCorporaSeeded();
    const body = TaxonomyMutationSchema.parse(await req.json());
    const dbNow = await getDbNowUtc();

    if (body.kind === 'add_title_variant') {
      const code = `TV-CUSTOM-${Date.now().toString(36).toUpperCase()}`;
      const [created] = await db
        .insert(titleVariants)
        .values({
          code,
          sourceOrigin: 'custom',
          family: body.family,
          titleText: body.titleText.trim(),
          titleNormalized: normalizeTextKey(body.titleText),
          expectedDecision: body.expectedDecision,
          isSearchExpressionOnly: false,
          disposition: 'active',
          notes: body.notes ?? 'Added by owner',
        })
        .returning();

      await db.insert(settingsAudit).values({
        actor: user.email,
        settingKey: `title_variant:${code}`,
        oldValue: null,
        newValue: { titleText: created.titleText, expectedDecision: created.expectedDecision },
        reason: body.notes ?? 'Custom title variant added',
      });

      return NextResponse.json({ titleVariant: created }, { status: 201 });
    }

    if (body.ruleType === 'none') {
      await db.delete(companyRules).where(eq(companyRules.companyId, body.companyId));
    } else {
      await db
        .insert(companyRules)
        .values({
          companyId: body.companyId,
          ruleType: body.ruleType,
          notifyReviewJobs: body.notifyReviewJobs ?? false,
          reason: body.reason ?? 'Updated via Taxonomy Console',
          updatedAt: dbNow,
        })
        .onConflictDoUpdate({
          target: companyRules.companyId,
          set: {
            ruleType: body.ruleType,
            notifyReviewJobs: body.notifyReviewJobs ?? false,
            reason: body.reason ?? 'Updated via Taxonomy Console',
            updatedAt: dbNow,
          },
        });
    }

    await db.insert(settingsAudit).values({
      actor: user.email,
      settingKey: `company_rule:${body.companyId}`,
      oldValue: null,
      newValue: { ruleType: body.ruleType, notifyReviewJobs: body.notifyReviewJobs ?? false },
      reason: body.reason ?? 'Company rule updated',
    });

    return NextResponse.json({ updated: true });
  } catch (err) {
    return handleRouteError(err);
  }
}
