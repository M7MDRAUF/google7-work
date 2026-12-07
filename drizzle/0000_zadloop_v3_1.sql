CREATE TABLE "activation_state" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"status" text DEFAULT 'uninitialized' NOT NULL,
	"baseline_run_id" uuid,
	"activated_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "application_events" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_uid" text NOT NULL,
	"job_id" uuid NOT NULL,
	"from_status" text NOT NULL,
	"to_status" text NOT NULL,
	"note" text,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "companies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"canonical_name" text NOT NULL,
	"canonical_norm" text NOT NULL,
	"hq_state" text,
	"hq_city" text,
	"is_staffing_agency" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "companies_canonical_norm_unique" UNIQUE("canonical_norm")
);
--> statement-breakpoint
CREATE TABLE "company_aliases" (
	"id" serial PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"alias_norm" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "company_aliases_alias_norm_unique" UNIQUE("alias_norm")
);
--> statement-breakpoint
CREATE TABLE "company_rules" (
	"id" serial PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"rule_type" text NOT NULL,
	"notify_review_jobs" boolean DEFAULT false NOT NULL,
	"reason" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "company_rules_company_id_unique" UNIQUE("company_id")
);
--> statement-breakpoint
CREATE TABLE "downtime_windows" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"gap_start" timestamp with time zone NOT NULL,
	"gap_end" timestamp with time zone NOT NULL,
	"gap_seconds" integer NOT NULL,
	"missed_slots" integer NOT NULL,
	"detection_reason" text NOT NULL,
	"catch_up_run_id" uuid,
	"recovered_new_count" integer DEFAULT 0 NOT NULL,
	"closed_offline_count" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "error_occurrences" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"run_id" uuid,
	"source_id" uuid,
	"attempt_id" uuid,
	"public_code" text NOT NULL,
	"internal_class" text NOT NULL,
	"safe_message" text NOT NULL,
	"retryable" boolean DEFAULT false NOT NULL,
	"retry_at" timestamp with time zone,
	"trace_id" text NOT NULL,
	"evidence_id" text,
	"remediation" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "evidence_items" (
	"id" serial PRIMARY KEY NOT NULL,
	"evidence_id" text NOT NULL,
	"phase" text NOT NULL,
	"task_id" text NOT NULL,
	"outcome_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"invariant_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"summary" text NOT NULL,
	"sha256" text,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "evidence_items_evidence_id_unique" UNIQUE("evidence_id")
);
--> statement-breakpoint
CREATE TABLE "geo_aliases" (
	"id" serial PRIMARY KEY NOT NULL,
	"alias_text" text NOT NULL,
	"alias_norm" text NOT NULL,
	"place_code" text NOT NULL,
	"parent_city" text NOT NULL,
	"source_ref" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "geo_aliases_alias_norm_unique" UNIQUE("alias_norm")
);
--> statement-breakpoint
CREATE TABLE "geo_places" (
	"id" serial PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"name_norm" text NOT NULL,
	"county" text NOT NULL,
	"place_kind" text NOT NULL,
	"geo_class" text NOT NULL,
	"corridor_tag" text,
	"status" text DEFAULT 'active' NOT NULL,
	"ferry_required" boolean DEFAULT false NOT NULL,
	"extended_ring" boolean DEFAULT false NOT NULL,
	"source_ref" text NOT NULL,
	"as_of_date" text NOT NULL,
	"verified" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "geo_places_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "job_identity_keys" (
	"id" serial PRIMARY KEY NOT NULL,
	"job_id" uuid NOT NULL,
	"key_kind" text NOT NULL,
	"key_value" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "job_observations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"job_id" uuid NOT NULL,
	"run_id" uuid,
	"source_id" uuid,
	"facts_json" jsonb NOT NULL,
	"raw_payload_sha256" text NOT NULL,
	"raw_ref" text NOT NULL,
	"observed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"identity_key" text NOT NULL,
	"source_id" uuid,
	"source_host" text NOT NULL,
	"company_id" uuid,
	"company_name" text NOT NULL,
	"title_raw" text NOT NULL,
	"title_normalized" text NOT NULL,
	"locations_raw" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"workplace_type" text DEFAULT 'unknown' NOT NULL,
	"employment_type" text DEFAULT 'unknown' NOT NULL,
	"description_text" text DEFAULT '' NOT NULL,
	"description_sha256" text NOT NULL,
	"simhash" text,
	"posted_at" timestamp with time zone,
	"posted_at_raw" text,
	"posted_at_source" text,
	"posted_at_confidence" text,
	"closing_at" timestamp with time zone,
	"compensation_min" integer,
	"compensation_max" integer,
	"compensation_currency" text,
	"compensation_period" text,
	"compensation_raw" text,
	"compensation_source" text,
	"pay_range_missing" boolean DEFAULT false NOT NULL,
	"native_id" text,
	"requisition_id" text,
	"canonical_url" text NOT NULL,
	"detail_url" text NOT NULL,
	"apply_url" text,
	"link_state" text DEFAULT 'verified' NOT NULL,
	"link_validated_at" timestamp with time zone,
	"link_final_url" text,
	"link_redirect_chain" jsonb DEFAULT '[]'::jsonb,
	"origin" text DEFAULT 'polled' NOT NULL,
	"state" text DEFAULT 'open' NOT NULL,
	"missing_streak" integer DEFAULT 0 NOT NULL,
	"closed_at" timestamp with time zone,
	"closed_while_offline_window_id" uuid,
	"repost_of_job_id" uuid,
	"repost_confidence" real,
	"repost_evidence" text,
	"staffing_flag" boolean DEFAULT false NOT NULL,
	"staffing_evidence" text,
	"baseline" boolean DEFAULT false NOT NULL,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"first_seen_run_id" uuid,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_run_id" uuid,
	"seen_count" integer DEFAULT 1 NOT NULL,
	"relevance_score" integer DEFAULT 0 NOT NULL,
	"relevance_components" jsonb DEFAULT '{}'::jsonb,
	"relevance_version" text DEFAULT 'rel_v1' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "jobs_identity_key_unique" UNIQUE("identity_key")
);
--> statement-breakpoint
CREATE TABLE "manual_submissions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_uid" text NOT NULL,
	"submitted_url" text NOT NULL,
	"result" text NOT NULL,
	"job_id" uuid,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "new_job_events" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"job_id" uuid NOT NULL,
	"run_id" uuid,
	"kind" text NOT NULL,
	"downtime_window_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "new_job_events_job_id_unique" UNIQUE("job_id")
);
--> statement-breakpoint
CREATE TABLE "notification_outbox" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"job_id" uuid,
	"incident_id" uuid,
	"channel" text DEFAULT 'in_app' NOT NULL,
	"destination_ref" text DEFAULT 'owner_inbox' NOT NULL,
	"idempotency_key" text NOT NULL,
	"state" text DEFAULT 'delivered' NOT NULL,
	"digest_batch_id" uuid,
	"payload_json" jsonb NOT NULL,
	"read_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "notification_outbox_idempotency_key_unique" UNIQUE("idempotency_key")
);
--> statement-breakpoint
CREATE TABLE "notification_rules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"priority" integer DEFAULT 100 NOT NULL,
	"match_json" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notification_settings" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"channel" text DEFAULT 'in_app' NOT NULL,
	"quiet_start_pt" text DEFAULT '22:00' NOT NULL,
	"quiet_end_pt" text DEFAULT '07:00' NOT NULL,
	"max_per_hour" integer DEFAULT 10 NOT NULL,
	"max_per_day" integer DEFAULT 50 NOT NULL,
	"notify_reopened" boolean DEFAULT false NOT NULL,
	"notify_reposts" boolean DEFAULT false NOT NULL,
	"notify_newly_eligible" boolean DEFAULT false NOT NULL,
	"adjacent_families_enabled" boolean DEFAULT false NOT NULL,
	"extended_ring_enabled" boolean DEFAULT false NOT NULL,
	"staffing_default" text DEFAULT 'review' NOT NULL,
	"closing_soon_days" integer DEFAULT 7 NOT NULL,
	"pay_published_only" boolean DEFAULT false NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "qualification_results" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"job_id" uuid NOT NULL,
	"policy_version" text NOT NULL,
	"title_decision" text NOT NULL,
	"matched_variant_id" text,
	"matched_grammar_tokens" jsonb DEFAULT '[]'::jsonb,
	"experience_min_years" integer,
	"experience_max_years" integer,
	"experience_evidence" text,
	"geography_class" text NOT NULL,
	"corridor_tags" jsonb DEFAULT '[]'::jsonb,
	"derived_corridor_note" text,
	"multi_location" boolean DEFAULT false NOT NULL,
	"remote_non_wa_hq" boolean DEFAULT false NOT NULL,
	"ferry_required" boolean DEFAULT false NOT NULL,
	"eligibility_tags" jsonb DEFAULT '["NOT_STATED"]'::jsonb NOT NULL,
	"eligibility_spans" jsonb DEFAULT '{}'::jsonb,
	"eligibility" text NOT NULL,
	"reason_codes" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"confidence" text DEFAULT 'high' NOT NULL,
	"evaluated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "qualification_results_job_id_unique" UNIQUE("job_id")
);
--> statement-breakpoint
CREATE TABLE "rate_limit_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"attempt_id" uuid,
	"run_id" uuid,
	"source_id" uuid,
	"host" text NOT NULL,
	"url_redacted" text NOT NULL,
	"http_status" integer NOT NULL,
	"retry_after_raw" text,
	"retry_after_kind" text NOT NULL,
	"retry_after_ms" integer,
	"policy_floor_ms" integer NOT NULL,
	"computed_delay_ms" integer NOT NULL,
	"jitter_ms" integer DEFAULT 0 NOT NULL,
	"scheduled_retry_at" timestamp with time zone,
	"attempt_no" integer DEFAULT 1 NOT NULL,
	"terminal_disposition" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rate_policies" (
	"id" serial PRIMARY KEY NOT NULL,
	"host" text NOT NULL,
	"max_concurrency" integer DEFAULT 2 NOT NULL,
	"min_interval_ms" integer DEFAULT 2500 NOT NULL,
	"burst" integer DEFAULT 2 NOT NULL,
	"retry_budget" integer DEFAULT 3 NOT NULL,
	"circuit_open_after" integer DEFAULT 5 NOT NULL,
	"circuit_half_open_after_ms" integer DEFAULT 1800000 NOT NULL,
	"circuit_state" text DEFAULT 'closed' NOT NULL,
	"consecutive_failures" integer DEFAULT 0 NOT NULL,
	"circuit_opened_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "rate_policies_host_unique" UNIQUE("host")
);
--> statement-breakpoint
CREATE TABLE "recall_audits" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_uid" text NOT NULL,
	"submission_id" uuid,
	"job_id" uuid,
	"submitted_url" text NOT NULL,
	"already_found_by_system" boolean NOT NULL,
	"miss_reason_code" text,
	"miss_reason_detail" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "retry_queue" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"run_id" uuid,
	"source_id" uuid NOT NULL,
	"host" text NOT NULL,
	"url" text NOT NULL,
	"attempt_no" integer NOT NULL,
	"scheduled_retry_at" timestamp with time zone NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"claimed_by" text,
	"claimed_at" timestamp with time zone,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "run_sources" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"run_id" uuid NOT NULL,
	"source_id" uuid NOT NULL,
	"status" text NOT NULL,
	"outcome_class" text,
	"http_status" integer,
	"jobs_raw" integer DEFAULT 0 NOT NULL,
	"jobs_normalized" integer DEFAULT 0 NOT NULL,
	"jobs_matched" integer DEFAULT 0 NOT NULL,
	"jobs_new" integer DEFAULT 0 NOT NULL,
	"jobs_duplicate" integer DEFAULT 0 NOT NULL,
	"jobs_quarantined" integer DEFAULT 0 NOT NULL,
	"error_message" text,
	"started_at" timestamp with time zone,
	"completed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "saved_views" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_uid" text NOT NULL,
	"name" text NOT NULL,
	"filter_state_json" jsonb NOT NULL,
	"sort_key" text DEFAULT 'first_seen' NOT NULL,
	"sort_dir" text DEFAULT 'desc' NOT NULL,
	"is_system_default" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "scheduler_leases" (
	"lease_name" text PRIMARY KEY NOT NULL,
	"owner_id" text NOT NULL,
	"fencing_token" bigint DEFAULT 1 NOT NULL,
	"heartbeat_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "scheduler_state" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"cadence_seconds" integer DEFAULT 7200 NOT NULL,
	"max_run_duration_seconds" integer DEFAULT 5400 NOT NULL,
	"paused" boolean DEFAULT false NOT NULL,
	"pause_reason" text,
	"last_success_started_at" timestamp with time zone,
	"last_success_completed_at" timestamp with time zone,
	"last_tick_at" timestamp with time zone,
	"next_due_at" timestamp with time zone,
	"consecutive_zero_new_runs" integer DEFAULT 0 NOT NULL,
	"policy_version" text DEFAULT 'v3.1.0-det' NOT NULL,
	"corpus_sha256" text,
	"migration_version" text DEFAULT '0001_zadloop_v3_1' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "search_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" text NOT NULL,
	"trigger" text NOT NULL,
	"state" text NOT NULL,
	"scheduled_for" timestamp with time zone NOT NULL,
	"started_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"heartbeat_at" timestamp with time zone,
	"cancel_requested_at" timestamp with time zone,
	"fencing_token" bigint,
	"downtime_window_id" uuid,
	"preflight_status" text DEFAULT 'passed' NOT NULL,
	"preflight_details" jsonb,
	"policy_version" text DEFAULT 'v3.1.0-det' NOT NULL,
	"summary_json" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "settings_audit" (
	"id" serial PRIMARY KEY NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"actor" text NOT NULL,
	"setting_key" text NOT NULL,
	"old_value" jsonb,
	"new_value" jsonb,
	"reason" text
);
--> statement-breakpoint
CREATE TABLE "source_attempts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"run_id" uuid,
	"source_id" uuid,
	"host" text NOT NULL,
	"url_redacted" text NOT NULL,
	"attempt_no" integer DEFAULT 1 NOT NULL,
	"http_status" integer,
	"outcome_class" text NOT NULL,
	"retryable" boolean DEFAULT false NOT NULL,
	"duration_ms" integer DEFAULT 0 NOT NULL,
	"bytes_after_decompression" integer DEFAULT 0 NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ended_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "source_suggestions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_name" text NOT NULL,
	"suggested_url" text NOT NULL,
	"host" text NOT NULL,
	"detected_family" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"rationale" text,
	"decided_by" text,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sources" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"origin" text NOT NULL,
	"company_name" text NOT NULL,
	"raw_url" text NOT NULL,
	"host" text NOT NULL,
	"ats_family" text NOT NULL,
	"tenant" text,
	"endpoint_template" text,
	"access_method" text NOT NULL,
	"credential_required" text,
	"disposition" text NOT NULL,
	"disposition_reason" text NOT NULL,
	"duplicate_of_code" text,
	"robots_state" text DEFAULT 'unchecked' NOT NULL,
	"robots_checked_at" timestamp with time zone,
	"robots_sha256" text,
	"tos_state" text DEFAULT 'reviewed_public_no_login' NOT NULL,
	"tos_checked_at" timestamp with time zone,
	"tos_sha256" text,
	"tos_notes" text,
	"supports_closed_offline_history" boolean DEFAULT false NOT NULL,
	"html_selector_config" jsonb,
	"health" text DEFAULT 'healthy' NOT NULL,
	"consecutive_failures" integer DEFAULT 0 NOT NULL,
	"last_success_at" timestamp with time zone,
	"last_success_job_count" integer DEFAULT 0 NOT NULL,
	"next_retry_at" timestamp with time zone,
	"next_probe_at" timestamp with time zone,
	"source_baseline_established_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sources_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "system_events" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"run_id" uuid,
	"event_type" text NOT NULL,
	"stage" text NOT NULL,
	"payload_json" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "title_variants" (
	"id" serial PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"source_origin" text NOT NULL,
	"family" text NOT NULL,
	"title_text" text NOT NULL,
	"title_normalized" text NOT NULL,
	"expected_decision" text NOT NULL,
	"is_search_expression_only" boolean DEFAULT false NOT NULL,
	"disposition" text DEFAULT 'active' NOT NULL,
	"duplicate_of_code" text,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "title_variants_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "user_cursors" (
	"user_uid" text PRIMARY KEY NOT NULL,
	"last_acknowledged_event_id" bigint DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_job_state" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_uid" text NOT NULL,
	"job_id" uuid NOT NULL,
	"viewed_at" timestamp with time zone,
	"dismissed_at" timestamp with time zone,
	"saved_at" timestamp with time zone,
	"application_status" text DEFAULT 'none' NOT NULL,
	"application_status_at" timestamp with time zone,
	"notes" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" serial PRIMARY KEY NOT NULL,
	"uid" text NOT NULL,
	"email" text NOT NULL,
	"display_name" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_uid_unique" UNIQUE("uid")
);
--> statement-breakpoint
CREATE TABLE "watchdog_incidents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" text NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"opened_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"closed_at" timestamp with time zone,
	"details_json" jsonb NOT NULL,
	"outbox_id" uuid
);
--> statement-breakpoint
ALTER TABLE "activation_state" ADD CONSTRAINT "activation_state_baseline_run_id_search_runs_id_fk" FOREIGN KEY ("baseline_run_id") REFERENCES "public"."search_runs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_events" ADD CONSTRAINT "application_events_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "company_aliases" ADD CONSTRAINT "company_aliases_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "company_rules" ADD CONSTRAINT "company_rules_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "error_occurrences" ADD CONSTRAINT "error_occurrences_run_id_search_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."search_runs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "error_occurrences" ADD CONSTRAINT "error_occurrences_source_id_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."sources"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "error_occurrences" ADD CONSTRAINT "error_occurrences_attempt_id_source_attempts_id_fk" FOREIGN KEY ("attempt_id") REFERENCES "public"."source_attempts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_identity_keys" ADD CONSTRAINT "job_identity_keys_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_observations" ADD CONSTRAINT "job_observations_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_observations" ADD CONSTRAINT "job_observations_run_id_search_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."search_runs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_observations" ADD CONSTRAINT "job_observations_source_id_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."sources"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_source_id_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."sources"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_closed_while_offline_window_id_downtime_windows_id_fk" FOREIGN KEY ("closed_while_offline_window_id") REFERENCES "public"."downtime_windows"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_first_seen_run_id_search_runs_id_fk" FOREIGN KEY ("first_seen_run_id") REFERENCES "public"."search_runs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_last_seen_run_id_search_runs_id_fk" FOREIGN KEY ("last_seen_run_id") REFERENCES "public"."search_runs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "manual_submissions" ADD CONSTRAINT "manual_submissions_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "new_job_events" ADD CONSTRAINT "new_job_events_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "new_job_events" ADD CONSTRAINT "new_job_events_run_id_search_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."search_runs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "new_job_events" ADD CONSTRAINT "new_job_events_downtime_window_id_downtime_windows_id_fk" FOREIGN KEY ("downtime_window_id") REFERENCES "public"."downtime_windows"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification_outbox" ADD CONSTRAINT "notification_outbox_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qualification_results" ADD CONSTRAINT "qualification_results_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rate_limit_events" ADD CONSTRAINT "rate_limit_events_attempt_id_source_attempts_id_fk" FOREIGN KEY ("attempt_id") REFERENCES "public"."source_attempts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rate_limit_events" ADD CONSTRAINT "rate_limit_events_run_id_search_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."search_runs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rate_limit_events" ADD CONSTRAINT "rate_limit_events_source_id_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."sources"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recall_audits" ADD CONSTRAINT "recall_audits_submission_id_manual_submissions_id_fk" FOREIGN KEY ("submission_id") REFERENCES "public"."manual_submissions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recall_audits" ADD CONSTRAINT "recall_audits_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "retry_queue" ADD CONSTRAINT "retry_queue_run_id_search_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."search_runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "retry_queue" ADD CONSTRAINT "retry_queue_source_id_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."sources"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "run_sources" ADD CONSTRAINT "run_sources_run_id_search_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."search_runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "run_sources" ADD CONSTRAINT "run_sources_source_id_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."sources"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "search_runs" ADD CONSTRAINT "search_runs_downtime_window_id_downtime_windows_id_fk" FOREIGN KEY ("downtime_window_id") REFERENCES "public"."downtime_windows"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "source_attempts" ADD CONSTRAINT "source_attempts_run_id_search_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."search_runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "source_attempts" ADD CONSTRAINT "source_attempts_source_id_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."sources"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "system_events" ADD CONSTRAINT "system_events_run_id_search_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."search_runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_job_state" ADD CONSTRAINT "user_job_state_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_application_events_job" ON "application_events" USING btree ("user_uid","job_id");--> statement-breakpoint
CREATE INDEX "idx_error_occurrences_created" ON "error_occurrences" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "idx_geo_aliases_place" ON "geo_aliases" USING btree ("place_code");--> statement-breakpoint
CREATE INDEX "idx_geo_places_norm" ON "geo_places" USING btree ("name_norm");--> statement-breakpoint
CREATE INDEX "idx_geo_places_county" ON "geo_places" USING btree ("county");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_job_identity_keys_kind_value" ON "job_identity_keys" USING btree ("key_kind","key_value");--> statement-breakpoint
CREATE INDEX "idx_job_identity_keys_job" ON "job_identity_keys" USING btree ("job_id");--> statement-breakpoint
CREATE INDEX "idx_job_observations_job" ON "job_observations" USING btree ("job_id");--> statement-breakpoint
CREATE INDEX "idx_jobs_first_seen" ON "jobs" USING btree ("first_seen_at");--> statement-breakpoint
CREATE INDEX "idx_jobs_posted_at" ON "jobs" USING btree ("posted_at");--> statement-breakpoint
CREATE INDEX "idx_jobs_company_name" ON "jobs" USING btree ("company_name");--> statement-breakpoint
CREATE INDEX "idx_jobs_state" ON "jobs" USING btree ("state");--> statement-breakpoint
CREATE INDEX "idx_jobs_relevance" ON "jobs" USING btree ("relevance_score");--> statement-breakpoint
CREATE INDEX "idx_jobs_closing" ON "jobs" USING btree ("closing_at");--> statement-breakpoint
CREATE INDEX "idx_new_job_events_kind" ON "new_job_events" USING btree ("kind","created_at");--> statement-breakpoint
CREATE INDEX "idx_outbox_state" ON "notification_outbox" USING btree ("state","created_at");--> statement-breakpoint
CREATE INDEX "idx_outbox_job" ON "notification_outbox" USING btree ("job_id");--> statement-breakpoint
CREATE INDEX "idx_qual_eligibility" ON "qualification_results" USING btree ("eligibility");--> statement-breakpoint
CREATE INDEX "idx_qual_geo" ON "qualification_results" USING btree ("geography_class");--> statement-breakpoint
CREATE INDEX "idx_rate_limit_events_host" ON "rate_limit_events" USING btree ("host");--> statement-breakpoint
CREATE INDEX "idx_rate_limit_events_created" ON "rate_limit_events" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "idx_retry_queue_due" ON "retry_queue" USING btree ("status","scheduled_retry_at");--> statement-breakpoint
CREATE INDEX "idx_run_sources_run" ON "run_sources" USING btree ("run_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_saved_views_uid_name" ON "saved_views" USING btree ("user_uid","name");--> statement-breakpoint
CREATE INDEX "idx_search_runs_state" ON "search_runs" USING btree ("state");--> statement-breakpoint
CREATE INDEX "idx_search_runs_started" ON "search_runs" USING btree ("started_at");--> statement-breakpoint
CREATE INDEX "idx_source_attempts_host" ON "source_attempts" USING btree ("host");--> statement-breakpoint
CREATE INDEX "idx_sources_disposition" ON "sources" USING btree ("disposition");--> statement-breakpoint
CREATE INDEX "idx_sources_host" ON "sources" USING btree ("host");--> statement-breakpoint
CREATE INDEX "idx_sources_family" ON "sources" USING btree ("ats_family");--> statement-breakpoint
CREATE INDEX "idx_system_events_run_id" ON "system_events" USING btree ("run_id","id");--> statement-breakpoint
CREATE INDEX "idx_title_variants_norm" ON "title_variants" USING btree ("title_normalized");--> statement-breakpoint
CREATE INDEX "idx_title_variants_family" ON "title_variants" USING btree ("family");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_user_job_state_uid_job" ON "user_job_state" USING btree ("user_uid","job_id");