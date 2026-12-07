import { NextRequest } from 'next/server';
import { and, asc, eq, gt } from 'drizzle-orm';
import { db } from '../../../../../src/db/index.ts';
import { searchRuns, systemEvents } from '../../../../../src/db/schema.ts';
import { requireAuthenticatedUser } from '../../../../../src/lib/auth-server.ts';
import { handleRouteError } from '../../../../../src/lib/api-helpers.ts';

export const dynamic = 'force-dynamic';

/**
 * Persisted SSE stream for Live Run Console (O-06):
 * - Last-Event-ID replay from PostgreSQL system_events
 * - X-Accel-Buffering: no for reverse proxies
 * - retry: 3000ms + periodic heartbeat comments
 */
export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await requireAuthenticatedUser(req);
    const { id: runId } = await context.params;
    const lastEventHeader =
      req.headers.get('last-event-id') || req.nextUrl.searchParams.get('lastEventId') || '0';
    let lastId = Number.parseInt(lastEventHeader, 10);
    if (Number.isNaN(lastId) || lastId < 0) lastId = 0;

    const encoder = new TextEncoder();

    const stream = new ReadableStream({
      async start(controller) {
        const writeRaw = (chunk: string) => {
          try {
            controller.enqueue(encoder.encode(chunk));
          } catch {
            // Stream closed by client
          }
        };

        writeRaw('retry: 3000\n\n');

        let ticks = 0;
        const maxTicks = 25; // Keep serverless/dev connections bounded; client auto-reconnects with Last-Event-ID

        while (!req.signal.aborted && ticks < maxTicks) {
          ticks++;
          const events = await db
            .select()
            .from(systemEvents)
            .where(and(eq(systemEvents.runId, runId), gt(systemEvents.id, lastId)))
            .orderBy(asc(systemEvents.id))
            .limit(100);

          for (const ev of events) {
            lastId = ev.id;
            const payload = JSON.stringify({
              id: ev.id,
              eventType: ev.eventType,
              stage: ev.stage,
              payload: ev.payloadJson,
              createdAt: ev.createdAt.toISOString(),
            });
            writeRaw(`id: ${ev.id}\nevent: ${ev.eventType}\ndata: ${payload}\n\n`);
          }

          const runRows = await db
            .select({ state: searchRuns.state })
            .from(searchRuns)
            .where(eq(searchRuns.id, runId))
            .limit(1);

          const st = runRows[0]?.state;
          if (
            st &&
            ['succeeded', 'partial', 'failed', 'failed_offline', 'interrupted', 'cancelled'].includes(st)
          ) {
            writeRaw(`event: stream.done\ndata: ${JSON.stringify({ runId, state: st })}\n\n`);
            break;
          }

          writeRaw(`: heartbeat ${new Date().toISOString()}\n\n`);
          await new Promise((resolve) => setTimeout(resolve, 1500));
        }

        try {
          controller.close();
        } catch {
          // already closed
        }
      },
    });

    return new Response(stream, {
      headers: {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      },
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
