# ZadLoop V3.1 Local Docker Compose & Resumption Runbook

## Starting Locally on Any Machine (macOS / Linux / Windows)

1. Ensure this repository sits **outside OneDrive / iCloud Drive** to prevent volume or `.env` sync corruption (`W-15`).
2. On Windows, enable **Docker Desktop → Settings → General → Start Docker Desktop when you sign in to your computer** so `restart: unless-stopped` triggers automatic `startup_catch_up` after reboot or shutdown.
3. Copy `.env.example` to `.env` (gitignored) and populate strong unique values for `SQL_ADMIN_PASSWORD` and `SQL_PASSWORD`. Never commit `.env`.
4. Start the full stack:
   ```bash
   docker compose up -d --build
   ```
5. Verify health endpoints:
   - `GET http://127.0.0.1:3000/api/health/live`
   - `GET http://127.0.0.1:3000/api/health/ready`
   - `GET http://127.0.0.1:3000/api/health/scheduler`

## Resumption Checklist (After Any Crash, Outage, or Session Handover)

1. Inspect `/health` and `/scheduler` to confirm `scheduler_leases` fencing token, last tick (`< 3m`), and last successful run (`< cadence + grace`).
2. Check `/missed` for any detected `downtime_windows` and confirm exactly one `startup_catch_up` or `offline_catch_up` run was enqueued.
3. Verify `/evidence` and preflight status confirm expected corpus checksums and golden qualification checks are green.
4. Before any schema change, generate SQL via `npx drizzle-kit generate --config=src/db/drizzle.config.ts` and apply via `./scripts/migrate-with-backup.sh` (which runs `pg_dump` first).
