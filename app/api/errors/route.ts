import { NextRequest, NextResponse } from 'next/server';
import { desc } from 'drizzle-orm';
import { db } from '../../../src/db/index.ts';
import { errorOccurrences } from '../../../src/db/schema.ts';
import { ensureCorporaSeeded } from '../../../src/db/seed.ts';
import { requireAuthenticatedUser } from '../../../src/lib/auth-server.ts';
import { handleRouteError } from '../../../src/lib/api-helpers.ts';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    await requireAuthenticatedUser(req);
    await ensureCorporaSeeded();
    const limit = Math.min(200, Math.max(1, Number(req.nextUrl.searchParams.get('limit') || 100)));
    const errors = await db
      .select()
      .from(errorOccurrences)
      .orderBy(desc(errorOccurrences.createdAt))
      .limit(limit);
    return NextResponse.json({ errors });
  } catch (err) {
    return handleRouteError(err);
  }
}
