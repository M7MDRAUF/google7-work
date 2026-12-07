import { NextRequest, NextResponse } from 'next/server';
import { asc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../../src/db/index.ts';
import { ratePolicies, settingsAudit, sources } from '../../../src/db/schema.ts';
import { ensureCorporaSeeded } from '../../../src/db/seed.ts';
import { SourceDispositionSchema } from '../../../src/contracts/index.ts';
import { requireAuthenticatedUser } from '../../../src/lib/auth-server.ts';
import { errorResponse, handleRouteError } from '../../../src/lib/api-helpers.ts';
import { validateDestinationUrl } from '../../../src/modules/http/safety.ts';
import { getDbNowUtc } from '../../../src/modules/scheduler/engine.ts';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    await requireAuthenticatedUser(req);
    await ensureCorporaSeeded();

    // INV-10: Return ALL rows across ALL dispositions (never hide duplicate/typo/family/generic/manual/disabled)
    const [allSources, dispositionCounts, policies] = await Promise.all([
      db.select().from(sources).orderBy(asc(sources.disposition), asc(sources.companyName)),
      db
        .select({
          disposition: sources.disposition,
          count: sql<number>`count(*)::int`,
        })
        .from(sources)
        .groupBy(sources.disposition),
      db.select().from(ratePolicies),
    ]);

    const policyMap = new Map(policies.map((p) => [p.host, p]));

    return NextResponse.json({
      sources: allSources.map((s) => ({
        ...s,
        ratePolicy: policyMap.get(s.host) ?? null,
      })),
      totalCount: allSources.length,
      dispositionCounts,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

const CreateSourceSchema = z.object({
  companyName: z.string().min(1).max(160),
  rawUrl: z.string().url().max(1000),
  atsFamily: z
    .enum([
      'greenhouse',
      'lever',
      'ashby',
      'smartrecruiters',
      'workday',
      'oracle',
      'eightfold',
      'jsonld',
      'html_structured',
      'manual',
    ])
    .default('html_structured'),
  endpointTemplate: z.string().url().max(1000).optional(),
  disposition: SourceDispositionSchema.default('pending_probe'),
  dispositionReason: z.string().min(3).max(400).default('Added manually by owner for review'),
  tosNotes: z.string().max(400).optional(),
});

export async function POST(req: NextRequest) {
  try {
    const user = await requireAuthenticatedUser(req);
    await ensureCorporaSeeded();
    const body = CreateSourceSchema.parse(await req.json());
    const dbNow = await getDbNowUtc();

    const safety = await validateDestinationUrl(body.rawUrl);
    if (!safety.safe) {
      return errorResponse(400, safety.reasonCode ?? 'UNSAFE_URL', safety.message ?? 'Destination URL blocked.');
    }

    const parsedUrl = new URL(body.rawUrl);
    const host = parsedUrl.hostname.toLowerCase();
    const code = `CUSTOM-${host.replace(/[^a-z0-9]/gi, '').slice(0, 12).toUpperCase()}-${Date.now().toString(36).toUpperCase()}`;

    const [created] = await db
      .insert(sources)
      .values({
        code,
        origin: 'custom',
        companyName: body.companyName,
        rawUrl: body.rawUrl,
        host,
        atsFamily: body.atsFamily,
        endpointTemplate: body.endpointTemplate ?? body.rawUrl,
        accessMethod: body.atsFamily === 'manual' ? 'manual' : body.atsFamily === 'html_structured' ? 'html' : 'api',
        disposition: body.disposition,
        dispositionReason: body.dispositionReason,
        robotsState: 'unchecked',
        tosState: body.atsFamily === 'manual' ? 'restricted_manual' : 'reviewed_public_no_login',
        tosCheckedAt: dbNow,
        tosNotes: body.tosNotes ?? 'Owner-registered public career URL.',
        supportsClosedOfflineHistory: false,
      })
      .returning();

    await db
      .insert(ratePolicies)
      .values({ host })
      .onConflictDoNothing();

    await db.insert(settingsAudit).values({
      actor: user.email,
      settingKey: `source:${created.code}:created`,
      oldValue: null,
      newValue: { companyName: created.companyName, host, disposition: created.disposition },
      reason: body.dispositionReason,
    });

    return NextResponse.json({ source: created }, { status: 201 });
  } catch (err) {
    return handleRouteError(err);
  }
}

const PatchSourceSchema = z.object({
  id: z.string().uuid(),
  disposition: SourceDispositionSchema,
  dispositionReason: z.string().min(3).max(400),
});

export async function PATCH(req: NextRequest) {
  try {
    const user = await requireAuthenticatedUser(req);
    const body = PatchSourceSchema.parse(await req.json());
    const dbNow = await getDbNowUtc();

    const prevRows = await db.select().from(sources).where(eq(sources.id, body.id)).limit(1);
    const prev = prevRows[0];
    if (!prev) {
      return errorResponse(404, 'SOURCE_NOT_FOUND', 'Source not found.');
    }

    // Never allow flipping manual-only restricted ToS sites to enabled
    if (prev.tosState === 'restricted_manual' && body.disposition === 'enabled') {
      return errorResponse(
        400,
        'TOS_RESTRICTED',
        `${prev.companyName} (${prev.host}) is marked ToS restricted_manual and cannot be auto-enabled.`
      );
    }

    const [updated] = await db
      .update(sources)
      .set({
        disposition: body.disposition,
        dispositionReason: body.dispositionReason,
        updatedAt: dbNow,
      })
      .where(eq(sources.id, body.id))
      .returning();

    await db.insert(settingsAudit).values({
      actor: user.email,
      settingKey: `source:${prev.code}:disposition`,
      oldValue: { disposition: prev.disposition, reason: prev.dispositionReason },
      newValue: { disposition: updated.disposition, reason: updated.dispositionReason },
      reason: body.dispositionReason,
    });

    return NextResponse.json({ source: updated });
  } catch (err) {
    return handleRouteError(err);
  }
}
