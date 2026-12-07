import 'dotenv/config';
import { randomUUID } from 'crypto';
import { runSchedulerTick } from '../modules/scheduler/engine.ts';

const OWNER_ID = `worker-scheduler-${randomUUID().slice(0, 8)}`;
const TICK_INTERVAL_MS = 60_000;
let shuttingDown = false;
let timer: NodeJS.Timeout | null = null;

async function tick() {
  if (shuttingDown) return;
  try {
    const res = await runSchedulerTick(OWNER_ID);
    console.log(
      `[worker-scheduler] ${new Date().toISOString()} owner=${OWNER_ID} action=${res.action}${res.runId ? ` runId=${res.runId}` : ''}`
    );
  } catch (error) {
    console.error('[worker-scheduler] Tick error:', error);
  }
}

async function main() {
  console.log(`[worker-scheduler] Starting ZadLoop V3.1 2-hour durable scheduler (${OWNER_ID})`);
  await tick();
  timer = setInterval(() => {
    void tick();
  }, TICK_INTERVAL_MS);
}

function handleShutdown(signal: string) {
  console.log(`[worker-scheduler] Received ${signal}; draining cleanly...`);
  shuttingDown = true;
  if (timer) clearInterval(timer);
  setTimeout(() => process.exit(0), 500);
}

process.on('SIGTERM', () => handleShutdown('SIGTERM'));
process.on('SIGINT', () => handleShutdown('SIGINT'));

void main();
