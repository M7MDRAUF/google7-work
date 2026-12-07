import { NextRequest, NextResponse } from 'next/server';
import { desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../../../src/db/index.ts';
import { ratePolicies, settingsAudit, sources, sourceSuggestions } from '../../../../src/db/schema.ts';
import { requireAuthenticatedUser } from '../../../../src/lib/auth-server.ts';
import { errorResponse, handleRouteError } from '../../../../src/lib/api-helpers.ts';
import { validateDestinationUrl } from '../../../../src/modules/http/safety.ts';
import { getDbNowUtc } from '../../../../src/modules/scheduler/engine.ts';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    await requireAuthenticatedUser(req);
    const suggestions = await db
      .select()
      .from(sourceSuggestions)
      .orderBy(desc(sourceSuggestions.createdAt))
      .limit(100);
    return NextResponse.json({ suggestions });
  } catch (err) {
    return handleRouteError(err);
  }
}

const CreateSuggestionSchema = z.object({
  companyName: z.string().min(1).max(160),
  suggestedUrl: z.string().url().max(1000),
  detectedFamily: z.string().max(60).optional(),
  rationale: z.string().max(500).optional(),
});

export async function POST(req: NextRequest) {
  try {
    await requireAuthenticatedUser(req);
    const body = CreateSuggestionSchema.parse(await req.json());
    const safety = await validateDestinationUrl(body.suggestedUrl);
    if (!safety.safe) {
      return errorResponse(400, safety.reasonCode ?? 'UNSAFE_URL', safety.message ?? 'Invalid URL.');
    }
    const host = new URL(body.suggestedUrl).hostname.toLowerCase();

    const [created] = await db
      .insert(sourceSuggestions)
      .values({
        companyName: body.companyName,
        suggestedUrl: body.suggestedUrl,
        host,
        detectedFamily: body.detectedFamily ?? 'html_structured',
        status: 'pending',
        rationale: body.rationale ?? 'Queued for manual owner compliance and robots.txt review.',
      })
      .returning();

    return NextResponse.json({ suggestion: created }, { status: 201 });
  } catch (err) {
    return handleRouteError(err);
  }
}

const DecideSuggestionSchema = z.object({
  id: z.string().uuid(),
  decision: z.enum(['approved', 'rejected']),
  reason: z.string().max(400).optional(),
});

export async function PATCH(req: NextRequest) {
  try {
    const user = await requireAuthenticatedUser(req);
    const body = DecideSuggestionSchema.parse(await req.json());
    const dbNow = await getDbNowUtc();

    const existing = await db
      .select()
      .from(sourceSuggestions)
      .where(eq(sourceSuggestions.id, body.id))
      .limit(1);
    const sug = existing[0];
    if (!sug) {
      return errorResponse(404, 'SUGGESTION_NOT_FOUND', 'Suggestion not found.');
    }

    const [updated] = await db
      .update(sourceSuggestions)
      .set({
        status: body.decision,
        decidedBy: user.email,
        decidedAt: dbNow,
      })
      .where(eq(sourceSuggestions.id, body.id))
      .returning();

    // INV-13: Approving adds the source as pending_probe until explicit compliance check & enable
    if (body.decision === 'approved') {
      const code = `SUG-${sug.host.replace(/[^a-z0-9]/gi, '').slice(0, 10).toUpperCase()}-${Date.now().toString(36).toUpperCase()}`;
      await db.insert(sources).values({
        code,
        origin: 'custom',
        companyName: sug.companyName,
        rawUrl: sug.suggestedUrl,
        host: sug.host,
        atsFamily: sug.detectedFamily ?? 'html_structured',
        endpointTemplate: sug.suggestedUrl,
        accessMethod: 'html',
        disposition: 'pending_probe',
        dispositionReason: body.reason ?? 'Approved from suggestions queue; awaiting robots/ToS probe.',
        robotsState: 'unchecked',
        tosState: 'unchecked',
        supportsClosedOfflineHistory: false,
      });
      await db.insert(ratePolicies).values({ host: sug.host }).onConflictDoNothing();
    }

    await db.insert(settingsAudit).values({
      actor: user.email,
      settingKey: `source_suggestion:${sug.id}`,
      oldValue: { status: sug.status },
      newValue: { status: body.decision, host: sug.host },
      reason: body.reason ?? `Owner ${body.decision} source suggestion`,
    });

    return NextResponse.json({ suggestion: updated });
  } catch (err) {
    return handleRouteError(err);
  }
}
