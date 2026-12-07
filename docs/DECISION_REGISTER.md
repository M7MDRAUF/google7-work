# ZadLoop V3.1 Decision, Amendment & Evidence Register

## Formal Plan Amendments (V3.0 → V3.1)

| ID | Change | Rationale / Evidence | Impact |
|---|---|---|---|
| `AMD-001` | Portable Local Docker Compose primary runtime + Cloud SQL Developer Edition free tier for AI Studio preview only (`W-02`, `W-05`). | Replaces Windows-only Task Scheduler + native PG18 while enforcing zero paid cloud spend in V3.1. | Requires PostgreSQL `NOW()` DB clock (WSL2 drift safety), `restart: unless-stopped`, `service_healthy`, and non-OneDrive volumes (`W-15`). |
| `AMD-002` | Remove 5 GB disk budget & disk-size watchdog trigger (`DEC-DISK-01`). | Owner policy decision. | Retention windows remain active (30d snapshots/logs, 90d events, 180d attempts; jobs/seen-set/tracker/audit permanent). |
| `AMD-003` | Strict Zero-LLM architecture. | Owner explicitly prohibited all LLM/AI usage. | 100% deterministic rule-based classification, geography, eligibility tags, and `rel_v1` scoring. |
| `AMD-004` | Redefine `O-01` access policy (`DEC-ACCESS-01`, `W-09`, `W-10`). | Permits public unauthenticated endpoints (ATS JSON, JSON-LD, structured HTML) respecting `robots.txt` (RFC 9309) with dated ToS logs. | Enables Workday CXS, Oracle, Eightfold, Amazon, Google, Meta, Apple, and generic structured HTML adapters; LinkedIn/Indeed/Glassdoor/Wellfound/Jobright/Built In remain `manual`. |
| `AMD-005` | Resolve Identity vs. Posted-Time conflict (`DEC-NEW-01`, `W-20`). | `"New"` is decided strictly by stable job identity (`native` → `requisition` → `canonical_url`); `"Posted ≤ 2h"` is a filter/saved view, never an ingestion gate. | Prevents dateless postings from being dropped or re-alerted while preserving 2-hour freshness filtering. |
| `AMD-006` | Resolve Repost Policy & Safe Migrations (`DEC-DEDUPE-02`, `W-16`, `W-19`). | `fingerprint_v1` never auto-merges canonical rows; `possible_repost` linking (`pg_trgm >= 0.90` within 30d or SimHash Hamming `<= 3`) suppresses duplicate alerts without merging; `drizzle-kit generate + migrate` + `pg_dump` replaces `push`. | Preserves auditability and protects permanent seen-set tables from destructive schema push. |

## Core Policy Decisions (`DEC-*`)

- `DEC-HOST-02`: Local Docker Compose primary; Cloud SQL free tier preview only; always-on hosted runtime deferred to V3.2.
- `DEC-ACCESS-01`: Public no-login endpoints respecting `robots.txt` (RFC 9309) with dated ToS log per source permitted; login/CAPTCHA evasion prohibited.
- `DEC-CONFLICT-TITLE-01`: `II / 2` titles with explicit early-career modifier = `MATCH`; bare `II / 2` = `REVIEW`.
- `DEC-POL-01`: Adjacent families (`ADJ`: Data Analyst, IT Support, Consulting, Sales Eng, DevRel) OFF by default; internships isolated in `/internships`.
- `DEC-GEO-02`: Puget Sound on-site/hybrid + WA-explicit/WA-HQ remote included; multi-location with Puget Sound hub (e.g. `Seattle; New York`) included with `multi_location` tag; `Remote - US` with non-WA HQ routed to `REVIEW` (`REMOTE_NON_WA_HQ`); Kitsap ferry-tagged → `REVIEW`; extended ring OFF by default.
- `DEC-POL-06`: Staffing agencies routed to `REVIEW` by default (never deleted).
- `DEC-POL-07`: Quiet hours `22:00–07:00 America/Los_Angeles` (deferred to morning digest); rate caps `10/hr`, `50/day` (deferred, never dropped).
- `DEC-POL-12`: In-app notification inbox only by default.
