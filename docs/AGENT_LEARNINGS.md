# ZadLoop Agent Learnings & Recall Findings

Recorded engineering lessons from audit hardening and deterministic test verification:

1. **WSL2 Sleep Clock Drift (`W-15`)**: Never trust container wall clock (`Date.now()`) for 2-hour cadence or downtime gap arithmetic on Windows/WSL2. Use PostgreSQL `NOW()` (UTC) as the single authoritative clock.
2. **Session Advisory Locks + `pg.Pool` (`W-17`)**: Never acquire `pg_try_advisory_lock` on a pooled connection—when the connection returns to the pool, another query inherits or leaks the session lock. Use an atomic `scheduler_leases` row with `expires_at`, `heartbeat_at`, and a monotonically increasing `fencing_token`.
3. **Silent Zero-Job Blackouts (`W-07`)**: Per-source suspicious-zero checks alone cannot detect global qualification or migration regressions. Every run executes a preflight regression check (corpus checksum, schema migration readiness, golden qualification & geo checks) before polling, and `/jobs/add` runs an automated Recall Audit whenever the owner pastes a manually discovered posting.
4. **Baseline Burial (`W-08`)**: Silent initial activation and `source_onboarding` runs prevent notification storms, but same-day jobs must remain discoverable immediately in the dedicated `Baseline (not notified)` view sorted descending by posting date.
5. **Same-Name & International WA False Positives (`W-12`)**: Always guard against `Perth, WA` (Western Australia), `Vancouver, WA` (Clark County outside Puget Sound), `Vancouver, BC`, `Bellevue, NE`, `Redmond, OR`, `Everett, MA`, `Kent, OH`, Washington, D.C., and bare `"Washington"`.
6. **Honest Adapter Capabilities (`W-18`)**: Most ATS endpoints expose only currently open postings. Expose `supportsClosedOfflineHistory` per adapter and display `"Not detectable for this source"` honestly on `/missed`.
