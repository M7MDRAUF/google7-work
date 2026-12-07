import { createHash } from 'crypto';
import { and, gte, sql } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import { notificationOutbox, notificationSettings } from '../../db/schema.ts';
import type { NotificationPayload, VerbatimEligibilityTag } from '../../contracts/index.ts';
import { ZADLOOP_TIMEZONE } from '../../config/env.ts';

export function buildNotificationIdempotencyKey(
  jobId: string,
  channel = 'in_app',
  destinationRef = 'owner_inbox'
): string {
  return createHash('sha256')
    .update(`${jobId}|${channel}|${destinationRef}`)
    .digest('hex');
}

export function isWithinQuietHoursPt(
  nowUtc: Date,
  quietStartPt = '22:00',
  quietEndPt = '07:00'
): boolean {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: ZADLOOP_TIMEZONE,
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
  });
  const parts = formatter.formatToParts(nowUtc);
  const hh = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
  const mm = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
  const curMin = hh * 60 + mm;

  const [sh, sm] = quietStartPt.split(':').map(Number);
  const [eh, em] = quietEndPt.split(':').map(Number);
  const startMin = sh * 60 + sm;
  const endMin = eh * 60 + em;

  if (startMin > endMin) {
    // Overnight window e.g. 22:00 -> 07:00
    return curMin >= startMin || curMin < endMin;
  }
  return curMin >= startMin && curMin < endMin;
}

export function formatCompensationLabel(job: {
  compensationRaw?: string | null;
  compensationMin?: number | null;
  compensationMax?: number | null;
  compensationPeriod?: string | null;
}): string {
  if (job.compensationRaw) return job.compensationRaw;
  if (job.compensationMin != null && job.compensationMax != null && job.compensationPeriod) {
    return `$${job.compensationMin.toLocaleString()}–$${job.compensationMax.toLocaleString()} / ${job.compensationPeriod}`;
  }
  return 'Pay not published';
}

export interface JobNotificationInput {
  jobId: string;
  title: string;
  company: string;
  locationLabel: string;
  geoClass: string;
  postedAt: Date | null;
  postedAtConfidence: string | null;
  firstSeenAt: Date;
  compensationRaw: string | null;
  compensationMin: number | null;
  compensationMax: number | null;
  compensationPeriod: string | null;
  payRangeMissing: boolean;
  eligibilityTags: VerbatimEligibilityTag[];
  officialUrl: string | null;
  linkState: string;
}

/**
 * Enqueues structured notification rows per W-14 / NT-02..NT-08.
 * Never drops an event: quiet hours and rate caps defer to digest while keeping one outbox row per job.
 */
export async function enqueueJobNotifications(params: {
  jobs: JobNotificationInput[];
  kind: 'single_job' | 'catch_up_digest';
  nowUtc: Date;
  digestBatchId?: string | null;
  windowLabel?: string | null;
}): Promise<{ delivered: number; deferredQuiet: number; deferredCap: number }> {
  if (params.jobs.length === 0) {
    return { delivered: 0, deferredQuiet: 0, deferredCap: 0 };
  }

  const settingsRows = await db.select().from(notificationSettings).limit(1);
  const settings = settingsRows[0] ?? {
    channel: 'in_app',
    quietStartPt: '22:00',
    quietEndPt: '07:00',
    maxPerHour: 10,
    maxPerDay: 50,
  };

  const inQuiet = isWithinQuietHoursPt(params.nowUtc, settings.quietStartPt, settings.quietEndPt);

  const oneHourAgo = new Date(params.nowUtc.getTime() - 3600_000);
  const oneDayAgo = new Date(params.nowUtc.getTime() - 86_400_000);

  const hourRows = await db
    .select({ cnt: sql<number>`count(*)::int` })
    .from(notificationOutbox)
    .where(and(gte(notificationOutbox.createdAt, oneHourAgo)));
  const dayRows = await db
    .select({ cnt: sql<number>`count(*)::int` })
    .from(notificationOutbox)
    .where(and(gte(notificationOutbox.createdAt, oneDayAgo)));

  let hourCount = hourRows[0]?.cnt ?? 0;
  let dayCount = dayRows[0]?.cnt ?? 0;

  let delivered = 0;
  let deferredQuiet = 0;
  let deferredCap = 0;

  for (const j of params.jobs) {
    const idempotencyKey = buildNotificationIdempotencyKey(
      j.jobId,
      settings.channel,
      'owner_inbox'
    );

    let state: 'delivered' | 'deferred_quiet' | 'deferred_cap' = 'delivered';
    if (inQuiet) {
      state = 'deferred_quiet';
      deferredQuiet++;
    } else if (hourCount >= settings.maxPerHour || dayCount >= settings.maxPerDay) {
      state = 'deferred_cap';
      deferredCap++;
    } else {
      hourCount++;
      dayCount++;
      delivered++;
    }

    const payload: NotificationPayload = {
      kind: inQuiet ? 'quiet_hours_digest' : params.kind,
      title:
        params.kind === 'catch_up_digest'
          ? `Catch-up Digest${params.windowLabel ? ` (${params.windowLabel})` : ''}: ${j.title} at ${j.company}`
          : `New Match: ${j.title} — ${j.company}`,
      summary: `${j.locationLabel} · ${formatCompensationLabel(j)} · Eligibility: ${j.eligibilityTags.join(', ')}`,
      items: [
        {
          jobId: j.jobId,
          title: j.title,
          company: j.company,
          locationLabel: j.locationLabel,
          geoClass: j.geoClass,
          postedAt: j.postedAt ? j.postedAt.toISOString() : null,
          postedAtConfidence: j.postedAtConfidence,
          firstSeenAt: j.firstSeenAt.toISOString(),
          compensationLabel: formatCompensationLabel(j),
          payRangeMissingWaNote: j.payRangeMissing,
          eligibilityTags: j.eligibilityTags,
          officialUrl: j.officialUrl,
          linkState: j.linkState,
        },
      ],
    };

    await db
      .insert(notificationOutbox)
      .values({
        jobId: j.jobId,
        channel: settings.channel,
        destinationRef: 'owner_inbox',
        idempotencyKey,
        state,
        digestBatchId: params.digestBatchId ?? null,
        payloadJson: payload,
      })
      .onConflictDoNothing();
  }

  return { delivered, deferredQuiet, deferredCap };
}
