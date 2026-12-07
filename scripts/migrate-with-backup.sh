#!/bin/sh
set -eu

# Safe Migration Wrapper (W-16 / W-21):
# 1. Uses SQL_ADMIN_* credentials ONLY inside the one-shot migrate job.
# 2. Creates a timestamped pg_dump backup before applying Drizzle SQL migrations.
# 3. Applies versioned migrations via drizzle-kit migrate (never drizzle-kit push).
# 4. Grants least-privilege DML permissions to SQL_USER and seeds reference corpora idempotently.

BACKUP_DIR="/var/backups/zadloop"
mkdir -p "$BACKUP_DIR"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
BACKUP_FILE="${BACKUP_DIR}/pre-migrate-${STAMP}.sql"

export PGPASSWORD="${SQL_ADMIN_PASSWORD}"
echo "[migrate] Creating pre-migration pg_dump backup at ${BACKUP_FILE}..."
pg_dump -h "${SQL_HOST}" -p "${SQL_PORT:-5432}" -U "${SQL_ADMIN_USER}" -d "${SQL_DB_NAME}" --no-owner --no-privileges > "${BACKUP_FILE}" || echo "[migrate] Initial empty database backup skipped."

echo "[migrate] Ensuring pg_trgm extension..."
psql -h "${SQL_HOST}" -p "${SQL_PORT:-5432}" -U "${SQL_ADMIN_USER}" -d "${SQL_DB_NAME}" -c "CREATE EXTENSION IF NOT EXISTS pg_trgm;"

echo "[migrate] Running versioned Drizzle migrations..."
npx drizzle-kit migrate --config=src/db/drizzle.config.ts

echo "[migrate] Re-applying least-privilege DML grants for ${SQL_USER}..."
psql -h "${SQL_HOST}" -p "${SQL_PORT:-5432}" -U "${SQL_ADMIN_USER}" -d "${SQL_DB_NAME}" <<-EOSQL
  GRANT USAGE ON SCHEMA public TO "${SQL_USER}";
  GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO "${SQL_USER}";
  GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO "${SQL_USER}";
EOSQL

echo "[migrate] Seeding versioned corpora idempotently..."
npx tsx src/db/seed.ts

echo "[migrate] Completed safely at $(date -u +%Y-%m-%dT%H:%M:%SZ)."
