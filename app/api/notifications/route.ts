import { NextRequest, NextResponse } from 'next/server';
import { desc, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../../src/db/index.ts';
import { notificationOutbox, notificationRules } from '../../../src/db/schema.ts';
import { ensureCorporaSeeded } from '../../../src/db/seed.ts';
import { requireAuthenticatedUser } from '../../../src/lib/auth-server.ts';
import { handleRouteError } from '../../../src/lib/api-helpers.ts';
import { getDbNowUtc } from '../../../src/modules/scheduler/engine.ts';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    await requireAuthenticatedUser(req);
    await ensureCorporaSeeded();

    const [outbox, rules] = await Promise.all([
      db.select().from(notificationOutbox).orderBy(desc(notificationOutbox.createdAt)).limit(100),
      db.select().from(notificationRules).orderBy(notificationRules.priority),
    ]);

    return NextResponse.json({
      notifications: outbox,
      rules,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

const PatchNotificationSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('mark_read'),
    id: z.string().uuid().optional(),
    markAll: z.boolean().optional(),
  }),
  z.object({
    action: z.literal('toggle_rule'),
    ruleId: z.string().uuid(),
    enabled: z.boolean(),
  }),
]);

export async function PATCH(req: NextRequest) {
  try {
    await requireAuthenticatedUser(req);
    const body = PatchNotificationSchema.parse(await req.json());
    const dbNow = await getDbNowUtc();

    if (body.action === 'mark_read') {
      if (body.markAll) {
        await db
          .update(notificationOutbox)
          .set({ readAt: dbNow })
          .where(isNull(notificationOutbox.readAt));
      } else if (body.id) {
        await db
          .update(notificationOutbox)
          .set({ readAt: dbNow })
          .where(eq(notificationOutbox.id, body.id));
      }
      return NextResponse.json({ updated: true });
    }

    const [rule] = await db
      .update(notificationRules)
      .set({ enabled: body.enabled })
      .where(eq(notificationRules.id, body.ruleId))
      .returning();

    return NextResponse.json({ rule });
  } catch (err) {
    return handleRouteError(err);
  }
}
