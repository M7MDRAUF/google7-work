import { NextRequest, NextResponse } from 'next/server';
import { desc, eq } from 'drizzle-orm';
import { db } from '../../../src/db/index.ts';
import { rateLimitEvents, ratePolicies, retryQueue } from '../../../src/db/schema.ts';
import { ensureCorporaSeeded } from '../../../src/db/seed.ts';
import { requireAuthenticatedUser } from '../../../src/lib/auth-server.ts';
import { handleRouteError } from '../../../src/lib/api-helpers.ts';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    await requireAuthenticatedUser(req);
    await ensureCorporaSeeded();
    const hostFilter = req.nextUrl.searchParams.get('host');

    const [events, policies, retries] = await Promise.all([
      hostFilter
        ? db
            .select()
            .from(rateLimitEvents)
            .where(eq(rateLimitEvents.host, hostFilter))
            .orderBy(desc(rateLimitEvents.createdAt))
            .limit(100)
        : db.select().from(rateLimitEvents).orderBy(desc(rateLimitEvents.createdAt)).limit(100),
      db.select().from(ratePolicies),
      db.select().from(retryQueue).orderBy(desc(retryQueue.createdAt)).limit(50),
    ]);

    return NextResponse.json({
      events,
      policies,
      retryQueue: retries,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
