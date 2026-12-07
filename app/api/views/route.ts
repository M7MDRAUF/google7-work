import { NextRequest, NextResponse } from 'next/server';
import { and, asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../../src/db/index.ts';
import { savedViews } from '../../../src/db/schema.ts';
import { ensureCorporaSeeded } from '../../../src/db/seed.ts';
import { requireAuthenticatedUser } from '../../../src/lib/auth-server.ts';
import { handleRouteError } from '../../../src/lib/api-helpers.ts';

export const dynamic = 'force-dynamic';

const SYSTEM_DEFAULT_VIEWS = [
  {
    name: 'Posted ≤ 2h (Freshly Published)',
    filterStateJson: { postedWithinHours: 2, decision: ['MATCH', 'MATCH_E'] },
    sortKey: 'posted_at',
    sortDir: 'desc',
  },
  {
    name: 'Baseline (Not Notified)',
    filterStateJson: { scope: 'baseline' },
    sortKey: 'posted_at',
    sortDir: 'desc',
  },
  {
    name: 'Puget Sound Light Rail Corridor Matches',
    filterStateJson: { decision: ['MATCH', 'MATCH_E'], geoClass: ['EXACT_CITY', 'TRANSIT_CORRIDOR'] },
    sortKey: 'relevance',
    sortDir: 'desc',
  },
  {
    name: 'Pay Published Only (WA Transparency)',
    filterStateJson: { payPublished: 'yes', decision: ['MATCH', 'MATCH_E'] },
    sortKey: 'relevance',
    sortDir: 'desc',
  },
];

async function ensureDefaultViewsForUser(userUid: string) {
  for (const v of SYSTEM_DEFAULT_VIEWS) {
    await db
      .insert(savedViews)
      .values({
        userUid,
        name: v.name,
        filterStateJson: v.filterStateJson,
        sortKey: v.sortKey,
        sortDir: v.sortDir,
        isSystemDefault: true,
      })
      .onConflictDoNothing();
  }
}

export async function GET(req: NextRequest) {
  try {
    const user = await requireAuthenticatedUser(req);
    await ensureCorporaSeeded();
    await ensureDefaultViewsForUser(user.uid);

    const views = await db
      .select()
      .from(savedViews)
      .where(eq(savedViews.userUid, user.uid))
      .orderBy(asc(savedViews.createdAt));
    return NextResponse.json({ views });
  } catch (err) {
    return handleRouteError(err);
  }
}

const CreateViewSchema = z.object({
  name: z.string().min(2).max(120),
  filterStateJson: z.record(z.string(), z.unknown()),
  sortKey: z.enum(['relevance', 'first_seen', 'posted_at', 'title', 'company']).default('first_seen'),
  sortDir: z.enum(['asc', 'desc']).default('desc'),
});

export async function POST(req: NextRequest) {
  try {
    const user = await requireAuthenticatedUser(req);
    const body = CreateViewSchema.parse(await req.json());

    const [created] = await db
      .insert(savedViews)
      .values({
        userUid: user.uid,
        name: body.name.trim(),
        filterStateJson: body.filterStateJson,
        sortKey: body.sortKey,
        sortDir: body.sortDir,
        isSystemDefault: false,
      })
      .onConflictDoUpdate({
        target: [savedViews.userUid, savedViews.name],
        set: {
          filterStateJson: body.filterStateJson,
          sortKey: body.sortKey,
          sortDir: body.sortDir,
        },
      })
      .returning();

    return NextResponse.json({ view: created }, { status: 201 });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const user = await requireAuthenticatedUser(req);
    const id = req.nextUrl.searchParams.get('id');
    if (!id) {
      return NextResponse.json({ error: 'Missing id query parameter.' }, { status: 400 });
    }
    await db
      .delete(savedViews)
      .where(and(eq(savedViews.id, id), eq(savedViews.userUid, user.uid)));
    return NextResponse.json({ deleted: true });
  } catch (err) {
    return handleRouteError(err);
  }
}
