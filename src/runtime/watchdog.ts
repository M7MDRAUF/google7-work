import 'dotenv/config';
import { runWatchdogChecks } from '../modules/watchdog/checks.ts';

const CHECK_INTERVAL_MS = 5 * 60_000; // Every 5 minutes
let timer: NodeJS.Timeout | null = null;

async function check() {
  try {
    const res = await runWatchdogChecks();
    console.log(
      `[watchdog] ${res.checkedAt} openIncidents=${res.openIncidents}`
    );
  } catch (error) {
    console.error('[watchdog] Health evaluation failed:', error);
  }
}

async function main() {
  console.log('[watchdog] Starting independent ZadLoop Watchdog loop (5m interval)');
  await check();
  timer = setInterval(() => {
    void check();
  }, CHECK_INTERVAL_MS);
}

function shutdown(sig: string) {
  console.log(`[watchdog] Received ${sig}; exiting.`);
  if (timer) clearInterval(timer);
  process.exit(0);
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

void main();
