CREATE TYPE "public"."evidence_basis" AS ENUM('INHERENT', 'PRODUCT_FORMULATION', 'CROSS_CONTACT');--> statement-breakpoint
CREATE TYPE "public"."evidence_state" AS ENUM('PRESENT', 'NO_KNOWN_PRESENCE', 'POSSIBLE_CROSS_CONTACT', 'UNKNOWN', 'CONFLICTING');--> statement-breakpoint
CREATE TYPE "public"."recommendation_status" AS ENUM('current', 'superseded', 'invalidated');--> statement-breakpoint
CREATE TYPE "public"."review_status" AS ENUM('draft', 'in_review', 'approved', 'revoked');--> statement-breakpoint
CREATE TYPE "public"."rule_status" AS ENUM('draft', 'in_review', 'approved', 'retired');--> statement-breakpoint
CREATE TYPE "public"."validation_outcome" AS ENUM('PASS', 'BLOCK', 'REVIEW_REQUIRED');--> statement-breakpoint
CREATE TABLE "allergen_aliases" (
	"alias" text PRIMARY KEY NOT NULL,
	"allergen_id" text NOT NULL,
	"review_status" "review_status" DEFAULT 'draft' NOT NULL,
	"created_by_user_id" uuid NOT NULL,
	"reviewed_by_user_id" uuid,
	"reviewed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "allergen_aliases_normalized" CHECK ("allergen_aliases"."alias" = lower(btrim("allergen_aliases"."alias"))),
	CONSTRAINT "allergen_aliases_independent_review" CHECK ("allergen_aliases"."reviewed_by_user_id" is null or "allergen_aliases"."reviewed_by_user_id" <> "allergen_aliases"."created_by_user_id")
);
--> statement-breakpoint
CREATE TABLE "allergen_relationships" (
	"child_id" text NOT NULL,
	"parent_id" text NOT NULL,
	"relation" text DEFAULT 'member_of' NOT NULL,
	"review_status" "review_status" DEFAULT 'draft' NOT NULL,
	"created_by_user_id" uuid NOT NULL,
	"reviewed_by_user_id" uuid,
	"reviewed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "allergen_relationships_child_id_parent_id_pk" PRIMARY KEY("child_id","parent_id"),
	CONSTRAINT "allergen_relationships_independent_review" CHECK ("allergen_relationships"."reviewed_by_user_id" is null or "allergen_relationships"."reviewed_by_user_id" <> "allergen_relationships"."created_by_user_id"),
	CONSTRAINT "allergen_relationships_kind" CHECK ("allergen_relationships"."relation" = 'member_of'),
	CONSTRAINT "allergen_relationships_not_self" CHECK ("allergen_relationships"."child_id" <> "allergen_relationships"."parent_id")
);
--> statement-breakpoint
CREATE TABLE "allergens" (
	"id" text PRIMARY KEY NOT NULL,
	"label" text NOT NULL,
	"category" text NOT NULL,
	"review_status" "review_status" DEFAULT 'draft' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "allergens_category" CHECK ("allergens"."category" in ('us_major', 'specific'))
);
--> statement-breakpoint
CREATE TABLE "cross_contact_evidence" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"ingredient_version_id" uuid NOT NULL,
	"allergen_id" text NOT NULL,
	"state" "evidence_state" NOT NULL,
	"source" text NOT NULL,
	"captured_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "household_safety_state" (
	"household_id" uuid PRIMARY KEY NOT NULL,
	"revision" bigint DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "incident_records" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"household_id" uuid,
	"severity" text NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"summary" text NOT NULL,
	"opened_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"closed_at" timestamp with time zone,
	CONSTRAINT "incident_records_severity" CHECK ("incident_records"."severity" in ('critical','high','medium','low')),
	CONSTRAINT "incident_records_status" CHECK ("incident_records"."status" in ('open','triage','mitigated','closed'))
);
--> statement-breakpoint
CREATE TABLE "ingredient_allergen_evidence" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"ingredient_version_id" uuid NOT NULL,
	"allergen_id" text NOT NULL,
	"basis" "evidence_basis" NOT NULL,
	"state" "evidence_state" NOT NULL,
	"review_status" "review_status" DEFAULT 'draft' NOT NULL,
	"stale" boolean DEFAULT false NOT NULL,
	"source" text NOT NULL,
	"created_by_user_id" uuid NOT NULL,
	"reviewed_by_user_id" uuid,
	"reviewed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ingredient_allergen_evidence_key" UNIQUE("ingredient_version_id","allergen_id","basis","version"),
	CONSTRAINT "ingredient_allergen_evidence_independent_review" CHECK ("ingredient_allergen_evidence"."reviewed_by_user_id" is null or "ingredient_allergen_evidence"."reviewed_by_user_id" <> "ingredient_allergen_evidence"."created_by_user_id")
);
--> statement-breakpoint
CREATE TABLE "ingredient_components" (
	"parent_version_id" uuid NOT NULL,
	"component_version_id" uuid NOT NULL,
	"quantity_grams" numeric(12, 3),
	"optional" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ingredient_components_parent_version_id_component_version_id_pk" PRIMARY KEY("parent_version_id","component_version_id"),
	CONSTRAINT "ingredient_components_not_self" CHECK ("ingredient_components"."parent_version_id" <> "ingredient_components"."component_version_id"),
	CONSTRAINT "ingredient_components_quantity" CHECK ("ingredient_components"."quantity_grams" is null or "ingredient_components"."quantity_grams" > 0)
);
--> statement-breakpoint
CREATE TABLE "ingredient_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"ingredient_id" text NOT NULL,
	"version" integer NOT NULL,
	"kind" text NOT NULL,
	"composition_known" boolean NOT NULL,
	"categories" text[] DEFAULT '{}'::text[] NOT NULL,
	"formulation_id" uuid,
	"review_status" "review_status" DEFAULT 'draft' NOT NULL,
	"source" text NOT NULL,
	"created_by_user_id" uuid NOT NULL,
	"reviewed_by_user_id" uuid,
	"reviewed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ingredient_versions_ingredient_version" UNIQUE("ingredient_id","version"),
	CONSTRAINT "ingredient_versions_kind" CHECK ("ingredient_versions"."kind" in ('leaf', 'compound')),
	CONSTRAINT "ingredient_versions_version_positive" CHECK ("ingredient_versions"."version" > 0),
	CONSTRAINT "ingredient_versions_independent_review" CHECK ("ingredient_versions"."reviewed_by_user_id" is null or "ingredient_versions"."reviewed_by_user_id" <> "ingredient_versions"."created_by_user_id")
);
--> statement-breakpoint
CREATE TABLE "ingredients" (
	"id" text PRIMARY KEY NOT NULL,
	"label" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "kill_switches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"switch_id" text NOT NULL,
	"household_id" uuid,
	"active" boolean NOT NULL,
	"reason" text NOT NULL,
	"changed_by_user_id" uuid,
	"changed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "kill_switches_known" CHECK ("kill_switches"."switch_id" in ('KS-ALL','KS-PUBLISH','KS-AI','KS-CHAT','KS-DELIVERY','KS-SUBSTITUTION','KS-WEIGHT','KS-HOUSEHOLD')),
	CONSTRAINT "kill_switches_household_scope" CHECK (("kill_switches"."switch_id" = 'KS-HOUSEHOLD') = ("kill_switches"."household_id" is not null))
);
--> statement-breakpoint
CREATE TABLE "nutrition_rules" (
	"rule_id" text NOT NULL,
	"version" text NOT NULL,
	"status" "rule_status" DEFAULT 'draft' NOT NULL,
	"is_current" boolean DEFAULT false NOT NULL,
	"source_id" text,
	"population" text,
	"units" text,
	"rationale" text,
	"reviewer" text,
	"effective_date" date,
	"value" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "nutrition_rules_rule_id_version_pk" PRIMARY KEY("rule_id","version")
);
--> statement-breakpoint
CREATE TABLE "product_formulations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"ingredient_id" text NOT NULL,
	"manufacturer" text NOT NULL,
	"product_name" text NOT NULL,
	"captured_at" timestamp with time zone NOT NULL,
	"stale" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "recommendation_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"household_id" uuid NOT NULL,
	"plan_slot" text NOT NULL,
	"validation_record_id" uuid NOT NULL,
	"validation_outcome" "validation_outcome" NOT NULL,
	"status" "recommendation_status" DEFAULT 'current' NOT NULL,
	"content" jsonb NOT NULL,
	"ingredient_version_ids" uuid[] NOT NULL,
	"household_safety_revision" bigint NOT NULL,
	"policy_version" text NOT NULL,
	"idempotency_key" text NOT NULL,
	"invalidated_reason" text,
	"status_changed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "recommendation_versions_idempotency_key_unique" UNIQUE("idempotency_key"),
	CONSTRAINT "recommendation_versions_pass_only" CHECK ("recommendation_versions"."validation_outcome" = 'PASS')
);
--> statement-breakpoint
CREATE TABLE "safety_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"household_id" uuid,
	"kind" text NOT NULL,
	"reason_codes" text[] NOT NULL,
	"input_digest" text,
	"details" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "safety_policy_versions" (
	"version" text PRIMARY KEY NOT NULL,
	"is_current" boolean DEFAULT false NOT NULL,
	"approved" boolean DEFAULT false NOT NULL,
	"graph_max_depth" integer NOT NULL,
	"graph_max_nodes" integer NOT NULL,
	"supported_age_bands" "age_band"[] DEFAULT '{}'::age_band[] NOT NULL,
	"reconfirmation_interval_days" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "safety_policy_versions_limits" CHECK ("safety_policy_versions"."graph_max_depth" between 1 and 64 and "safety_policy_versions"."graph_max_nodes" between 1 and 100000)
);
--> statement-breakpoint
CREATE TABLE "scientific_sources" (
	"id" text PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"url" text NOT NULL,
	"source_version" text,
	"accessed_on" date,
	"verified_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "validation_records" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"household_id" uuid NOT NULL,
	"outcome" "validation_outcome" NOT NULL,
	"reason_codes" text[] NOT NULL,
	"evidence_refs" jsonb NOT NULL,
	"policy_version" text NOT NULL,
	"input_digest" text NOT NULL,
	"engine_version" text NOT NULL,
	"checks" jsonb NOT NULL,
	"bound" jsonb NOT NULL,
	"household_safety_revision" bigint NOT NULL,
	"ai_run_id" uuid,
	"requested_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "validation_records_id_outcome" UNIQUE("id","outcome"),
	CONSTRAINT "validation_records_digest" CHECK ("validation_records"."input_digest" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
ALTER TABLE "allergen_aliases" ADD CONSTRAINT "allergen_aliases_allergen_id_allergens_id_fk" FOREIGN KEY ("allergen_id") REFERENCES "public"."allergens"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "allergen_aliases" ADD CONSTRAINT "allergen_aliases_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "allergen_aliases" ADD CONSTRAINT "allergen_aliases_reviewed_by_user_id_users_id_fk" FOREIGN KEY ("reviewed_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "allergen_relationships" ADD CONSTRAINT "allergen_relationships_child_id_allergens_id_fk" FOREIGN KEY ("child_id") REFERENCES "public"."allergens"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "allergen_relationships" ADD CONSTRAINT "allergen_relationships_parent_id_allergens_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."allergens"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "allergen_relationships" ADD CONSTRAINT "allergen_relationships_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "allergen_relationships" ADD CONSTRAINT "allergen_relationships_reviewed_by_user_id_users_id_fk" FOREIGN KEY ("reviewed_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cross_contact_evidence" ADD CONSTRAINT "cross_contact_evidence_ingredient_version_id_ingredient_versions_id_fk" FOREIGN KEY ("ingredient_version_id") REFERENCES "public"."ingredient_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cross_contact_evidence" ADD CONSTRAINT "cross_contact_evidence_allergen_id_allergens_id_fk" FOREIGN KEY ("allergen_id") REFERENCES "public"."allergens"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "household_safety_state" ADD CONSTRAINT "household_safety_state_household_id_households_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."households"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "incident_records" ADD CONSTRAINT "incident_records_household_id_households_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."households"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "incident_records" ADD CONSTRAINT "incident_records_opened_by_user_id_users_id_fk" FOREIGN KEY ("opened_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ingredient_allergen_evidence" ADD CONSTRAINT "ingredient_allergen_evidence_ingredient_version_id_ingredient_versions_id_fk" FOREIGN KEY ("ingredient_version_id") REFERENCES "public"."ingredient_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ingredient_allergen_evidence" ADD CONSTRAINT "ingredient_allergen_evidence_allergen_id_allergens_id_fk" FOREIGN KEY ("allergen_id") REFERENCES "public"."allergens"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ingredient_allergen_evidence" ADD CONSTRAINT "ingredient_allergen_evidence_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ingredient_allergen_evidence" ADD CONSTRAINT "ingredient_allergen_evidence_reviewed_by_user_id_users_id_fk" FOREIGN KEY ("reviewed_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ingredient_components" ADD CONSTRAINT "ingredient_components_parent_version_id_ingredient_versions_id_fk" FOREIGN KEY ("parent_version_id") REFERENCES "public"."ingredient_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ingredient_components" ADD CONSTRAINT "ingredient_components_component_version_id_ingredient_versions_id_fk" FOREIGN KEY ("component_version_id") REFERENCES "public"."ingredient_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ingredient_versions" ADD CONSTRAINT "ingredient_versions_ingredient_id_ingredients_id_fk" FOREIGN KEY ("ingredient_id") REFERENCES "public"."ingredients"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ingredient_versions" ADD CONSTRAINT "ingredient_versions_formulation_id_product_formulations_id_fk" FOREIGN KEY ("formulation_id") REFERENCES "public"."product_formulations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ingredient_versions" ADD CONSTRAINT "ingredient_versions_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ingredient_versions" ADD CONSTRAINT "ingredient_versions_reviewed_by_user_id_users_id_fk" FOREIGN KEY ("reviewed_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kill_switches" ADD CONSTRAINT "kill_switches_household_id_households_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."households"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kill_switches" ADD CONSTRAINT "kill_switches_changed_by_user_id_users_id_fk" FOREIGN KEY ("changed_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nutrition_rules" ADD CONSTRAINT "nutrition_rules_source_id_scientific_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."scientific_sources"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_formulations" ADD CONSTRAINT "product_formulations_ingredient_id_ingredients_id_fk" FOREIGN KEY ("ingredient_id") REFERENCES "public"."ingredients"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recommendation_versions" ADD CONSTRAINT "recommendation_versions_household_id_households_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."households"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recommendation_versions" ADD CONSTRAINT "recommendation_versions_validation_pass" FOREIGN KEY ("validation_record_id","validation_outcome") REFERENCES "public"."validation_records"("id","outcome") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "safety_events" ADD CONSTRAINT "safety_events_household_id_households_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."households"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "validation_records" ADD CONSTRAINT "validation_records_household_id_households_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."households"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "validation_records" ADD CONSTRAINT "validation_records_requested_by_user_id_users_id_fk" FOREIGN KEY ("requested_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ingredient_allergen_evidence_version" ON "ingredient_allergen_evidence" USING btree ("ingredient_version_id");--> statement-breakpoint
CREATE UNIQUE INDEX "kill_switches_global" ON "kill_switches" USING btree ("switch_id") WHERE "kill_switches"."household_id" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "kill_switches_household" ON "kill_switches" USING btree ("switch_id","household_id") WHERE "kill_switches"."household_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "nutrition_rules_one_current" ON "nutrition_rules" USING btree ("rule_id") WHERE "nutrition_rules"."is_current";--> statement-breakpoint
CREATE UNIQUE INDEX "recommendation_versions_one_current" ON "recommendation_versions" USING btree ("household_id","plan_slot") WHERE "recommendation_versions"."status" = 'current';--> statement-breakpoint
CREATE INDEX "recommendation_versions_ingredients" ON "recommendation_versions" USING gin ("ingredient_version_ids");--> statement-breakpoint
CREATE INDEX "safety_events_household" ON "safety_events" USING btree ("household_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "safety_policy_versions_one_current" ON "safety_policy_versions" USING btree ("is_current") WHERE "safety_policy_versions"."is_current";--> statement-breakpoint

-- ---------------------------------------------------------------------------------------------
-- Hand-written below: seeds, grants, RLS, review and immutability guards, invalidation triggers,
-- the publication lock and kill-switch functions (SAFETY_ENGINE.md §7, §9, §10; ADR-0003).
-- Safety-critical: needs independent review (AS-24).
-- ---------------------------------------------------------------------------------------------

-- The nine US major allergen IDs (M2-06). Seeded as 'draft': the list is statutory, but the
-- rows still need a reviewer's confirmation. Peanut and tree nuts have no relationship row.
INSERT INTO allergens (id, label, category, review_status) VALUES
  ('milk', 'Milk', 'us_major', 'draft'),
  ('egg', 'Eggs', 'us_major', 'draft'),
  ('fish', 'Fish', 'us_major', 'draft'),
  ('crustacean_shellfish', 'Crustacean shellfish', 'us_major', 'draft'),
  ('tree_nuts', 'Tree nuts', 'us_major', 'draft'),
  ('peanut', 'Peanuts', 'us_major', 'draft'),
  ('wheat', 'Wheat', 'us_major', 'draft'),
  ('soy', 'Soybeans', 'us_major', 'draft'),
  ('sesame', 'Sesame', 'us_major', 'draft');
--> statement-breakpoint
-- The draft demo policy (AS-35). Not approved; resolver limits are engineering values (AS-26).
INSERT INTO safety_policy_versions
  (version, is_current, approved, graph_max_depth, graph_max_nodes, supported_age_bands, reconfirmation_interval_days)
VALUES ('policy-draft-2026-12-09', true, false, 12, 2000, '{}', NULL);
--> statement-breakpoint

-- ---- grants ---------------------------------------------------------------------------------
GRANT SELECT ON allergens, allergen_aliases, allergen_relationships, ingredients, ingredient_versions,
  ingredient_components, ingredient_allergen_evidence, product_formulations, cross_contact_evidence,
  scientific_sources, nutrition_rules, safety_policy_versions, kill_switches
  TO app_user, publisher, curator, worker;
--> statement-breakpoint
-- Curators add catalog rows (always as draft) and move review status. Nothing else changes in place.
GRANT INSERT ON ingredients, ingredient_versions, ingredient_components, ingredient_allergen_evidence,
  allergen_aliases, allergen_relationships TO curator;
--> statement-breakpoint
GRANT UPDATE (review_status) ON ingredient_versions, ingredient_allergen_evidence, allergen_aliases,
  allergen_relationships TO curator;
--> statement-breakpoint
GRANT UPDATE (stale) ON ingredient_allergen_evidence TO curator;
--> statement-breakpoint
GRANT DELETE ON ingredient_components TO curator;
--> statement-breakpoint
-- product_formulations and cross_contact_evidence: reserved, no ingestion path for any role (AS-16).
GRANT SELECT ON household_safety_state TO app_user, publisher, worker;
--> statement-breakpoint
GRANT SELECT, INSERT ON validation_records TO publisher;
--> statement-breakpoint
GRANT SELECT ON validation_records TO worker;
--> statement-breakpoint
GRANT SELECT ON recommendation_versions TO app_user, worker;
--> statement-breakpoint
GRANT SELECT, INSERT ON recommendation_versions TO publisher;
--> statement-breakpoint
GRANT UPDATE (status, status_changed_at, invalidated_reason) ON recommendation_versions TO publisher;
--> statement-breakpoint
GRANT INSERT ON safety_events TO publisher, worker, app_user;
--> statement-breakpoint
GRANT SELECT ON safety_events TO curator;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON incident_records TO curator;
--> statement-breakpoint
GRANT INSERT ON audit_events TO publisher, curator;
--> statement-breakpoint
REVOKE UPDATE, DELETE, TRUNCATE ON validation_records, safety_events
  FROM PUBLIC, app_user, publisher, curator, worker;
--> statement-breakpoint

-- ---- row-level security ---------------------------------------------------------------------
ALTER TABLE household_safety_state ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE validation_records ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE recommendation_versions ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE safety_events ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE incident_records ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE kill_switches ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY household_safety_state_member ON household_safety_state FOR SELECT TO app_user
  USING (app.is_member(household_id));
--> statement-breakpoint
CREATE POLICY household_safety_state_publisher ON household_safety_state FOR SELECT TO publisher
  USING (app.is_household_adult(household_id));
--> statement-breakpoint
CREATE POLICY household_safety_state_worker ON household_safety_state FOR SELECT TO worker USING (true);
--> statement-breakpoint
-- The publisher acts for an authenticated adult of the household, never for anyone else.
CREATE POLICY validation_records_publisher_select ON validation_records FOR SELECT TO publisher
  USING (app.is_household_adult(household_id));
--> statement-breakpoint
CREATE POLICY validation_records_publisher_insert ON validation_records FOR INSERT TO publisher
  WITH CHECK (app.is_household_adult(household_id) AND requested_by_user_id = app.current_user_id());
--> statement-breakpoint
CREATE POLICY validation_records_worker ON validation_records FOR SELECT TO worker USING (true);
--> statement-breakpoint
CREATE POLICY recommendation_versions_member ON recommendation_versions FOR SELECT TO app_user
  USING (app.is_member(household_id));
--> statement-breakpoint
CREATE POLICY recommendation_versions_publisher_select ON recommendation_versions FOR SELECT TO publisher
  USING (app.is_household_adult(household_id));
--> statement-breakpoint
CREATE POLICY recommendation_versions_publisher_insert ON recommendation_versions FOR INSERT TO publisher
  WITH CHECK (app.is_household_adult(household_id));
--> statement-breakpoint
CREATE POLICY recommendation_versions_publisher_update ON recommendation_versions FOR UPDATE TO publisher
  USING (app.is_household_adult(household_id)) WITH CHECK (app.is_household_adult(household_id));
--> statement-breakpoint
CREATE POLICY recommendation_versions_worker ON recommendation_versions FOR SELECT TO worker USING (true);
--> statement-breakpoint
CREATE POLICY safety_events_insert ON safety_events FOR INSERT TO publisher, worker WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY safety_events_member_insert ON safety_events FOR INSERT TO app_user
  WITH CHECK (household_id IS NULL OR app.is_member(household_id));
--> statement-breakpoint
CREATE POLICY safety_events_curator ON safety_events FOR SELECT TO curator USING (true);
--> statement-breakpoint
CREATE POLICY incident_records_curator ON incident_records FOR ALL TO curator USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY kill_switches_member ON kill_switches FOR SELECT TO app_user
  USING (household_id IS NULL OR app.is_member(household_id));
--> statement-breakpoint
CREATE POLICY kill_switches_service ON kill_switches FOR SELECT TO publisher, worker, curator USING (true);
--> statement-breakpoint
CREATE POLICY audit_events_publisher_insert ON audit_events FOR INSERT TO publisher, curator
  WITH CHECK (actor_user_id = app.current_user_id());
--> statement-breakpoint

-- ---- catalog review and immutability (M2-07, M2-22) ------------------------------------------
-- True for the migration owner and superusers, which never run at runtime (ADR-0003).
CREATE OR REPLACE FUNCTION app.is_migration_role() RETURNS boolean
  LANGUAGE sql STABLE SET search_path = pg_catalog, public AS $$
  SELECT EXISTS (SELECT 1 FROM pg_roles r WHERE r.rolname = current_user
                 AND (r.rolsuper OR r.oid = (SELECT c.relowner FROM pg_class c
                                             WHERE c.oid = 'public.allergens'::regclass)))
$$;
--> statement-breakpoint
-- Catalog rows are inserted as draft by an identified curator; review status moves forward only;
-- approval needs a different person from the author; nothing else changes once inserted;
-- nothing is ever deleted. An edit is a new version.
CREATE OR REPLACE FUNCTION app.catalog_review_guard() RETURNS trigger
  LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE
  actor uuid := app.current_user_id();
  frozen_old jsonb;
  frozen_new jsonb;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'catalog rows are never deleted' USING ERRCODE = '42501';
  END IF;
  IF app.is_migration_role() THEN
    RETURN NEW;
  END IF;
  IF actor IS NULL THEN
    RAISE EXCEPTION 'catalog changes need an identified curator' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.created_by_user_id := actor;
    NEW.review_status := 'draft';
    NEW.reviewed_by_user_id := NULL;
    NEW.reviewed_at := NULL;
    RETURN NEW;
  END IF;

  frozen_old := to_jsonb(OLD) - 'review_status' - 'reviewed_by_user_id' - 'reviewed_at' - 'stale';
  frozen_new := to_jsonb(NEW) - 'review_status' - 'reviewed_by_user_id' - 'reviewed_at' - 'stale';
  IF frozen_old IS DISTINCT FROM frozen_new THEN
    RAISE EXCEPTION 'catalog rows are immutable; create a new version' USING ERRCODE = '42501';
  END IF;
  IF (to_jsonb(OLD) ->> 'stale')::boolean IS TRUE AND (to_jsonb(NEW) ->> 'stale')::boolean IS FALSE THEN
    RAISE EXCEPTION 'stale evidence cannot become current again' USING ERRCODE = '42501';
  END IF;
  IF NEW.review_status IS DISTINCT FROM OLD.review_status THEN
    IF NOT ((OLD.review_status, NEW.review_status) IN (
      ('draft'::review_status, 'in_review'::review_status),
      ('in_review'::review_status, 'draft'::review_status),
      ('in_review'::review_status, 'approved'::review_status),
      ('draft'::review_status, 'revoked'::review_status),
      ('in_review'::review_status, 'revoked'::review_status),
      ('approved'::review_status, 'revoked'::review_status))) THEN
      RAISE EXCEPTION 'review status cannot move from % to %', OLD.review_status, NEW.review_status
        USING ERRCODE = '42501';
    END IF;
    IF NEW.review_status = 'approved' THEN
      IF actor = OLD.created_by_user_id THEN
        RAISE EXCEPTION 'a different curator must approve' USING ERRCODE = '42501';
      END IF;
      NEW.reviewed_by_user_id := actor;
      NEW.reviewed_at := now();
    ELSE
      NEW.reviewed_by_user_id := OLD.reviewed_by_user_id;
      NEW.reviewed_at := OLD.reviewed_at;
    END IF;
  ELSE
    NEW.reviewed_by_user_id := OLD.reviewed_by_user_id;
    NEW.reviewed_at := OLD.reviewed_at;
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER ingredient_versions_review_guard BEFORE INSERT OR UPDATE OR DELETE ON ingredient_versions
  FOR EACH ROW EXECUTE FUNCTION app.catalog_review_guard();
--> statement-breakpoint
CREATE TRIGGER ingredient_allergen_evidence_review_guard BEFORE INSERT OR UPDATE OR DELETE ON ingredient_allergen_evidence
  FOR EACH ROW EXECUTE FUNCTION app.catalog_review_guard();
--> statement-breakpoint
CREATE TRIGGER allergen_aliases_review_guard BEFORE INSERT OR UPDATE OR DELETE ON allergen_aliases
  FOR EACH ROW EXECUTE FUNCTION app.catalog_review_guard();
--> statement-breakpoint
CREATE TRIGGER allergen_relationships_review_guard BEFORE INSERT OR UPDATE OR DELETE ON allergen_relationships
  FOR EACH ROW EXECUTE FUNCTION app.catalog_review_guard();
--> statement-breakpoint
-- Components can be added or removed only while the parent compound is a draft; never updated.
CREATE OR REPLACE FUNCTION app.ingredient_components_guard() RETURNS trigger
  LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE
  parent record;
  parent_id uuid;
BEGIN
  IF app.is_migration_role() THEN
    RETURN COALESCE(NEW, OLD);
  END IF;
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'components are immutable; create a new version' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'DELETE' THEN
    parent_id := OLD.parent_version_id;
  ELSE
    parent_id := NEW.parent_version_id;
  END IF;
  SELECT kind, review_status INTO parent FROM ingredient_versions WHERE id = parent_id;
  IF parent.review_status IS DISTINCT FROM 'draft' THEN
    RAISE EXCEPTION 'components can change only while the compound is a draft' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'INSERT' AND parent.kind <> 'compound' THEN
    RAISE EXCEPTION 'only a compound has components' USING ERRCODE = '22023';
  END IF;
  RETURN COALESCE(NEW, OLD);
END
$$;
--> statement-breakpoint
CREATE TRIGGER ingredient_components_guard BEFORE INSERT OR UPDATE OR DELETE ON ingredient_components
  FOR EACH ROW EXECUTE FUNCTION app.ingredient_components_guard();
--> statement-breakpoint
-- Every catalog write is audited (T-SEC-019). Definer rights so the audit row is always written.
CREATE OR REPLACE FUNCTION app.audit_catalog_change() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  row_json jsonb := to_jsonb(COALESCE(NEW, OLD));
  subject uuid;
BEGIN
  BEGIN
    subject := (row_json ->> 'id')::uuid;
  EXCEPTION WHEN others THEN
    subject := NULL;
  END;
  INSERT INTO audit_events (household_id, actor_user_id, action, subject_table, subject_id, details)
  VALUES (NULL, app.current_user_id(), 'catalog.' || lower(TG_OP), TG_TABLE_NAME, subject,
    jsonb_build_object(
      'key', COALESCE(row_json ->> 'id', row_json ->> 'alias',
                      concat_ws('>', row_json ->> 'child_id', row_json ->> 'parent_id'),
                      concat_ws('>', row_json ->> 'parent_version_id', row_json ->> 'component_version_id')),
      'from', CASE WHEN TG_OP = 'UPDATE' THEN to_jsonb(OLD) ->> 'review_status' END,
      'to', row_json ->> 'review_status'));
  RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE TRIGGER ingredients_audit AFTER INSERT ON ingredients
  FOR EACH ROW EXECUTE FUNCTION app.audit_catalog_change();
--> statement-breakpoint
CREATE TRIGGER ingredient_versions_audit AFTER INSERT OR UPDATE ON ingredient_versions
  FOR EACH ROW EXECUTE FUNCTION app.audit_catalog_change();
--> statement-breakpoint
CREATE TRIGGER ingredient_components_audit AFTER INSERT OR DELETE ON ingredient_components
  FOR EACH ROW EXECUTE FUNCTION app.audit_catalog_change();
--> statement-breakpoint
CREATE TRIGGER ingredient_allergen_evidence_audit AFTER INSERT OR UPDATE ON ingredient_allergen_evidence
  FOR EACH ROW EXECUTE FUNCTION app.audit_catalog_change();
--> statement-breakpoint
CREATE TRIGGER allergen_aliases_audit AFTER INSERT OR UPDATE ON allergen_aliases
  FOR EACH ROW EXECUTE FUNCTION app.audit_catalog_change();
--> statement-breakpoint
CREATE TRIGGER allergen_relationships_audit AFTER INSERT OR UPDATE ON allergen_relationships
  FOR EACH ROW EXECUTE FUNCTION app.audit_catalog_change();
--> statement-breakpoint

-- ---- published recommendations ----------------------------------------------------------------
-- Status only moves forward: current → superseded or invalidated; superseded → invalidated.
-- No other column changes after insert.
CREATE OR REPLACE FUNCTION app.recommendation_versions_guard() RETURNS trigger
  LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF app.is_migration_role() THEN RETURN OLD; END IF;
    RAISE EXCEPTION 'recommendations are never deleted' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'current' THEN
      RAISE EXCEPTION 'a recommendation is published as current' USING ERRCODE = '22023';
    END IF;
    RETURN NEW;
  END IF;
  IF (to_jsonb(OLD) - 'status' - 'status_changed_at' - 'invalidated_reason')
     IS DISTINCT FROM (to_jsonb(NEW) - 'status' - 'status_changed_at' - 'invalidated_reason') THEN
    RAISE EXCEPTION 'published recommendations are immutable' USING ERRCODE = '42501';
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status AND NOT ((OLD.status, NEW.status) IN (
      ('current'::recommendation_status, 'superseded'::recommendation_status),
      ('current'::recommendation_status, 'invalidated'::recommendation_status),
      ('superseded'::recommendation_status, 'invalidated'::recommendation_status))) THEN
    RAISE EXCEPTION 'recommendation status cannot move from % to %', OLD.status, NEW.status
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER recommendation_versions_guard BEFORE INSERT OR UPDATE OR DELETE ON recommendation_versions
  FOR EACH ROW EXECUTE FUNCTION app.recommendation_versions_guard();
--> statement-breakpoint
-- A recommendation must belong to the same household as its validation record, and bind the
-- same revision and policy version.
CREATE OR REPLACE FUNCTION app.recommendation_matches_validation() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM validation_records v
                 WHERE v.id = NEW.validation_record_id AND v.outcome = 'PASS'
                   AND v.household_id = NEW.household_id
                   AND v.household_safety_revision = NEW.household_safety_revision
                   AND v.policy_version = NEW.policy_version) THEN
    RAISE EXCEPTION 'recommendation does not match its validation record' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER recommendation_versions_matches_validation BEFORE INSERT ON recommendation_versions
  FOR EACH ROW EXECUTE FUNCTION app.recommendation_matches_validation();
--> statement-breakpoint

-- ---- invalidation in the changing transaction (M2-17, §9) -------------------------------------
INSERT INTO household_safety_state (household_id) SELECT id FROM households ON CONFLICT DO NOTHING;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION app.invalidate_household(hh uuid, reason text) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  IF hh IS NULL OR NOT EXISTS (SELECT 1 FROM households WHERE id = hh) THEN
    RETURN;
  END IF;
  -- Waits for any publication holding the lock, so the publication either sees the new revision
  -- or is invalidated right after it commits.
  INSERT INTO household_safety_state AS s (household_id, revision, updated_at) VALUES (hh, 1, now())
    ON CONFLICT (household_id) DO UPDATE SET revision = s.revision + 1, updated_at = now();
  UPDATE recommendation_versions
     SET status = 'invalidated', invalidated_reason = reason, status_changed_at = now()
   WHERE household_id = hh AND status = 'current';
END
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION app.on_household_safety_change() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  r jsonb := to_jsonb(COALESCE(NEW, OLD));
  hh uuid;
BEGIN
  IF TG_TABLE_NAME = 'dependent_guardians' THEN
    SELECT d.household_id INTO hh FROM dependents d WHERE d.id = (r ->> 'dependent_id')::uuid;
  ELSIF TG_TABLE_NAME = 'consents' THEN
    SELECT m.household_id INTO hh FROM memberships m WHERE m.id = (r ->> 'membership_id')::uuid;
  ELSE
    hh := (r ->> 'household_id')::uuid;
  END IF;
  PERFORM app.invalidate_household(hh, TG_ARGV[0]);
  IF TG_OP = 'UPDATE' AND TG_TABLE_NAME IN ('memberships', 'dependents', 'member_preferences')
     AND (to_jsonb(OLD) ->> 'household_id') IS DISTINCT FROM (r ->> 'household_id') THEN
    PERFORM app.invalidate_household((to_jsonb(OLD) ->> 'household_id')::uuid, TG_ARGV[0]);
  END IF;
  RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION app.on_household_created() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  INSERT INTO household_safety_state (household_id) VALUES (NEW.id) ON CONFLICT DO NOTHING;
  RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE TRIGGER households_safety_state AFTER INSERT ON households
  FOR EACH ROW EXECUTE FUNCTION app.on_household_created();
--> statement-breakpoint
CREATE TRIGGER safety_screenings_invalidate AFTER INSERT OR UPDATE OR DELETE ON safety_screenings
  FOR EACH ROW EXECUTE FUNCTION app.on_household_safety_change('profile_changed');
--> statement-breakpoint
CREATE TRIGGER memberships_invalidate AFTER INSERT OR UPDATE OR DELETE ON memberships
  FOR EACH ROW EXECUTE FUNCTION app.on_household_safety_change('diner_set_changed');
--> statement-breakpoint
CREATE TRIGGER dependents_invalidate AFTER INSERT OR UPDATE OR DELETE ON dependents
  FOR EACH ROW EXECUTE FUNCTION app.on_household_safety_change('diner_set_changed');
--> statement-breakpoint
CREATE TRIGGER dependent_guardians_invalidate AFTER INSERT OR DELETE ON dependent_guardians
  FOR EACH ROW EXECUTE FUNCTION app.on_household_safety_change('diner_set_changed');
--> statement-breakpoint
CREATE TRIGGER member_preferences_invalidate AFTER INSERT OR UPDATE OR DELETE ON member_preferences
  FOR EACH ROW EXECUTE FUNCTION app.on_household_safety_change('profile_changed');
--> statement-breakpoint
CREATE TRIGGER consents_invalidate AFTER INSERT OR UPDATE OR DELETE ON consents
  FOR EACH ROW EXECUTE FUNCTION app.on_household_safety_change('consent_changed');
--> statement-breakpoint
-- An ingredient version leaving 'approved', or any evidence change, invalidates every current
-- recommendation that used the ingredient version.
CREATE OR REPLACE FUNCTION app.on_ingredient_change() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  iv uuid;
BEGIN
  IF TG_TABLE_NAME = 'ingredient_versions' THEN
    IF OLD.review_status = 'approved' AND NEW.review_status <> 'approved' THEN
      iv := NEW.id;
    ELSE
      RETURN NULL;
    END IF;
  ELSE
    iv := NEW.ingredient_version_id;
  END IF;
  UPDATE recommendation_versions
     SET status = 'invalidated', invalidated_reason = TG_ARGV[0], status_changed_at = now()
   WHERE status = 'current' AND ingredient_version_ids @> ARRAY[iv];
  RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE TRIGGER ingredient_versions_invalidate AFTER UPDATE OF review_status ON ingredient_versions
  FOR EACH ROW EXECUTE FUNCTION app.on_ingredient_change('ingredient_withdrawn');
--> statement-breakpoint
CREATE TRIGGER ingredient_allergen_evidence_invalidate AFTER INSERT OR UPDATE ON ingredient_allergen_evidence
  FOR EACH ROW EXECUTE FUNCTION app.on_ingredient_change('evidence_changed');
--> statement-breakpoint
-- Ontology, rule and policy changes invalidate every current recommendation.
CREATE OR REPLACE FUNCTION app.on_global_safety_change() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  UPDATE recommendation_versions
     SET status = 'invalidated', invalidated_reason = TG_ARGV[0], status_changed_at = now()
   WHERE status = 'current';
  RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE TRIGGER allergen_aliases_invalidate AFTER INSERT OR UPDATE ON allergen_aliases
  FOR EACH STATEMENT EXECUTE FUNCTION app.on_global_safety_change('ontology_changed');
--> statement-breakpoint
CREATE TRIGGER allergen_relationships_invalidate AFTER INSERT OR UPDATE ON allergen_relationships
  FOR EACH STATEMENT EXECUTE FUNCTION app.on_global_safety_change('ontology_changed');
--> statement-breakpoint
CREATE TRIGGER allergens_invalidate AFTER INSERT OR UPDATE OR DELETE ON allergens
  FOR EACH STATEMENT EXECUTE FUNCTION app.on_global_safety_change('ontology_changed');
--> statement-breakpoint
CREATE TRIGGER nutrition_rules_invalidate AFTER INSERT OR UPDATE OR DELETE ON nutrition_rules
  FOR EACH STATEMENT EXECUTE FUNCTION app.on_global_safety_change('rule_changed');
--> statement-breakpoint
CREATE TRIGGER safety_policy_versions_invalidate AFTER INSERT OR UPDATE OR DELETE ON safety_policy_versions
  FOR EACH STATEMENT EXECUTE FUNCTION app.on_global_safety_change('policy_changed');
--> statement-breakpoint

-- ---- publication lock (M2-15, M2-16) ----------------------------------------------------------
-- Locks the household's safety state row for the rest of the publication transaction and returns
-- its revision. Concurrent profile changes wait on the same row (app.invalidate_household).
CREATE OR REPLACE FUNCTION app.lock_household_safety(hh uuid) RETURNS bigint
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  rev bigint;
BEGIN
  IF NOT app.is_household_adult(hh) THEN
    RAISE EXCEPTION 'not an adult of this household' USING ERRCODE = '42501';
  END IF;
  SELECT revision INTO rev FROM household_safety_state WHERE household_id = hh FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'household safety state missing' USING ERRCODE = '22023';
  END IF;
  RETURN rev;
END
$$;
--> statement-breakpoint

-- ---- kill switches (M2-20) -------------------------------------------------------------------
-- Audited; changeable only through this function. A switch can only restrict (§10).
CREATE OR REPLACE FUNCTION app.set_kill_switch(p_switch text, p_household uuid, p_active boolean, p_reason text)
  RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  actor uuid := app.current_user_id();
BEGIN
  IF actor IS NULL THEN
    RAISE EXCEPTION 'kill switches need an identified operator' USING ERRCODE = '42501';
  END IF;
  IF p_reason IS NULL OR length(btrim(p_reason)) < 3 THEN
    RAISE EXCEPTION 'a reason is required' USING ERRCODE = '22023';
  END IF;
  IF p_household IS NULL THEN
    INSERT INTO kill_switches (switch_id, household_id, active, reason, changed_by_user_id, changed_at)
      VALUES (p_switch, NULL, p_active, p_reason, actor, now())
      ON CONFLICT (switch_id) WHERE household_id IS NULL
      DO UPDATE SET active = EXCLUDED.active, reason = EXCLUDED.reason,
                    changed_by_user_id = EXCLUDED.changed_by_user_id, changed_at = now();
  ELSE
    INSERT INTO kill_switches (switch_id, household_id, active, reason, changed_by_user_id, changed_at)
      VALUES (p_switch, p_household, p_active, p_reason, actor, now())
      ON CONFLICT (switch_id, household_id) WHERE household_id IS NOT NULL
      DO UPDATE SET active = EXCLUDED.active, reason = EXCLUDED.reason,
                    changed_by_user_id = EXCLUDED.changed_by_user_id, changed_at = now();
  END IF;
  INSERT INTO audit_events (household_id, actor_user_id, action, subject_table, details)
  VALUES (p_household, actor, CASE WHEN p_active THEN 'kill_switch.activated' ELSE 'kill_switch.deactivated' END,
          'kill_switches', jsonb_build_object('switch', p_switch));
END
$$;
--> statement-breakpoint

-- New functions are not executable by PUBLIC. Trigger functions need no EXECUTE grant to fire.
REVOKE ALL ON FUNCTION app.is_migration_role(), app.catalog_review_guard(), app.ingredient_components_guard(),
  app.audit_catalog_change(), app.recommendation_versions_guard(), app.recommendation_matches_validation(),
  app.invalidate_household(uuid, text), app.on_household_safety_change(), app.on_household_created(),
  app.on_ingredient_change(), app.on_global_safety_change(), app.lock_household_safety(uuid),
  app.set_kill_switch(text, uuid, boolean, text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.is_migration_role() TO app_user, publisher, curator, worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.lock_household_safety(uuid) TO publisher;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.set_kill_switch(text, uuid, boolean, text) TO curator;
