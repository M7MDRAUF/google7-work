import { NextRequest, NextResponse } from 'next/server';
import { desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../../src/db/index.ts';
import { notificationSettings, settingsAudit } from '../../../src/db/schema.ts';
import { ensureCorporaSeeded } from '../../../src/db/seed.ts';
import { requireAuthenticatedUser } from '../../../src/lib/auth-server.ts';
import { handleRouteError } from '../../../src/lib/api-helpers.ts';
import { getDbNowUtc } from '../../../src/modules/scheduler/engine.ts';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    await requireAuthenticatedUser(req);
    await ensureCorporaSeeded();

    const [settingsRows, auditRows] = await Promise.all([
      db.select().from(notificationSettings).limit(1),
      db.select().from(settingsAudit).orderBy(desc(settingsAudit.at)).limit(50),
    ]);

    return NextResponse.json({
      settings: settingsRows[0] ?? null,
      audit: auditRows,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

const UpdateSettingsSchema = z.object({
  quietStartPt: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  quietEndPt: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  maxPerHour: z.number().int().min(1).max(100).optional(),
  maxPerDay: z.number().int().min(1).max(500).optional(),
  notifyReopened: z.boolean().optional(),
  notifyReposts: z.boolean().optional(),
  notifyNewlyEligible: z.boolean().optional(),
  adjacentFamiliesEnabled: z.boolean().optional(),
  extendedRingEnabled: z.boolean().optional(),
  staffingDefault: z.enum(['review', 'normal', 'hide']).optional(),
  closingSoonDays: z.number().int().min(1).max(60).optional(),
  payPublishedOnly: z.boolean().optional(),
  reason: z.string().max(300).optional(),
});

export async function PATCH(req: NextRequest) {
  try {
    const user = await requireAuthenticatedUser(req);
    await ensureCorporaSeeded();
    const body = UpdateSettingsSchema.parse(await req.json());
    const dbNow = await getDbNowUtc();

    const prev = (await db.select().from(notificationSettings).limit(1))[0] ?? null;
    const { reason, ...patch } = body;

    const [updated] = await db
      .update(notificationSettings)
      .set({
        ...patch,
        updatedAt: dbNow,
      })
      .where(eq(notificationSettings.id, 1))
      .returning();

    await db.insert(settingsAudit).values({
      actor: user.email,
      settingKey: 'notification_settings',
      oldValue: prev,
      newValue: updated,
      reason: reason ?? 'Owner updated policy/notification settings',
    });

    return NextResponse.json({ settings: updated });
  } catch (err) {
    return handleRouteError(err);
  }
}
