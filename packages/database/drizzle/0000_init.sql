CREATE TYPE "public"."age_band" AS ENUM('0-1', '1-3', '4-8', '9-13', '14-17');--> statement-breakpoint
CREATE TYPE "public"."allergy_status" AS ENUM('UNKNOWN', 'NONE_REPORTED', 'KNOWN', 'SUSPECTED');--> statement-breakpoint
CREATE TYPE "public"."medical_restriction_kind" AS ENUM('INTOLERANCE', 'CELIAC', 'OTHER_MEDICAL');--> statement-breakpoint
CREATE TYPE "public"."membership_role" AS ENUM('owner', 'adult', 'helper');--> statement-breakpoint
CREATE TYPE "public"."tri_state" AS ENUM('yes', 'no', 'unanswered');--> statement-breakpoint
CREATE TABLE "audit_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"household_id" uuid,
	"actor_user_id" uuid,
	"action" text NOT NULL,
	"subject_table" text,
	"subject_id" uuid,
	"details" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "consents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"membership_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"notice_version" text NOT NULL,
	"given_at" timestamp with time zone NOT NULL,
	"withdrawn_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "dependent_guardians" (
	"dependent_id" uuid NOT NULL,
	"membership_id" uuid NOT NULL,
	CONSTRAINT "dependent_guardians_dependent_id_membership_id_pk" PRIMARY KEY("dependent_id","membership_id")
);
--> statement-breakpoint
CREATE TABLE "dependents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"household_id" uuid NOT NULL,
	"nickname" text NOT NULL,
	"age_band" "age_band" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "health_profiles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"membership_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"height_cm" integer,
	"age_years" integer,
	"energy_equation_sex" text,
	"activity_level" text,
	"pregnancy" "tri_state" DEFAULT 'unanswered' NOT NULL,
	"breastfeeding" "tri_state" DEFAULT 'unanswered' NOT NULL,
	"eating_disorder_risk" "tri_state" DEFAULT 'unanswered' NOT NULL,
	"underweight" "tri_state" DEFAULT 'unanswered' NOT NULL,
	"clinical_nutrition_condition" "tri_state" DEFAULT 'unanswered' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "health_profiles_energy_sex" CHECK ("health_profiles"."energy_equation_sex" is null or "health_profiles"."energy_equation_sex" in ('male_equation','female_equation'))
);
--> statement-breakpoint
CREATE TABLE "households" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"is_synthetic" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "member_preferences" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"household_id" uuid NOT NULL,
	"membership_id" uuid,
	"dependent_id" uuid,
	"exclusions" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"likes" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "member_preferences_one_subject" CHECK (("member_preferences"."membership_id" is null) <> ("member_preferences"."dependent_id" is null))
);
--> statement-breakpoint
CREATE TABLE "memberships" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"household_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"role" "membership_role" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "safety_screenings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"household_id" uuid NOT NULL,
	"membership_id" uuid,
	"dependent_id" uuid,
	"version" integer NOT NULL,
	"completed" boolean NOT NULL,
	"conflicting" boolean NOT NULL,
	"allergy_status" "allergy_status" NOT NULL,
	"allergen_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"custom_allergens" text[] DEFAULT '{}'::text[] NOT NULL,
	"ambiguous_declarations" text[] DEFAULT '{}'::text[] NOT NULL,
	"medical_restrictions" "medical_restriction_kind"[] DEFAULT '{}'::medical_restriction_kind[] NOT NULL,
	"confirmed_by_membership_id" uuid NOT NULL,
	"confirmed_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "safety_screenings_one_subject" CHECK (("safety_screenings"."membership_id" is null) <> ("safety_screenings"."dependent_id" is null))
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"auth_user_id" uuid NOT NULL,
	"display_name" text NOT NULL,
	"is_synthetic" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_auth_user_id_unique" UNIQUE("auth_user_id")
);
--> statement-breakpoint
ALTER TABLE "consents" ADD CONSTRAINT "consents_membership_id_memberships_id_fk" FOREIGN KEY ("membership_id") REFERENCES "public"."memberships"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dependent_guardians" ADD CONSTRAINT "dependent_guardians_dependent_id_dependents_id_fk" FOREIGN KEY ("dependent_id") REFERENCES "public"."dependents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dependent_guardians" ADD CONSTRAINT "dependent_guardians_membership_id_memberships_id_fk" FOREIGN KEY ("membership_id") REFERENCES "public"."memberships"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dependents" ADD CONSTRAINT "dependents_household_id_households_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."households"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "health_profiles" ADD CONSTRAINT "health_profiles_membership_id_memberships_id_fk" FOREIGN KEY ("membership_id") REFERENCES "public"."memberships"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "member_preferences" ADD CONSTRAINT "member_preferences_household_id_households_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."households"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "member_preferences" ADD CONSTRAINT "member_preferences_membership_id_memberships_id_fk" FOREIGN KEY ("membership_id") REFERENCES "public"."memberships"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "member_preferences" ADD CONSTRAINT "member_preferences_dependent_id_dependents_id_fk" FOREIGN KEY ("dependent_id") REFERENCES "public"."dependents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_household_id_households_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."households"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "safety_screenings" ADD CONSTRAINT "safety_screenings_household_id_households_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."households"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "safety_screenings" ADD CONSTRAINT "safety_screenings_membership_id_memberships_id_fk" FOREIGN KEY ("membership_id") REFERENCES "public"."memberships"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "safety_screenings" ADD CONSTRAINT "safety_screenings_dependent_id_dependents_id_fk" FOREIGN KEY ("dependent_id") REFERENCES "public"."dependents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "safety_screenings" ADD CONSTRAINT "safety_screenings_confirmed_by_membership_id_memberships_id_fk" FOREIGN KEY ("confirmed_by_membership_id") REFERENCES "public"."memberships"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audit_events_household" ON "audit_events" USING btree ("household_id","occurred_at");--> statement-breakpoint
CREATE INDEX "consents_member_kind" ON "consents" USING btree ("membership_id","kind");--> statement-breakpoint
CREATE UNIQUE INDEX "health_profiles_member_version" ON "health_profiles" USING btree ("membership_id","version");--> statement-breakpoint
CREATE UNIQUE INDEX "memberships_household_user" ON "memberships" USING btree ("household_id","user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "safety_screenings_member_version" ON "safety_screenings" USING btree ("membership_id","version");--> statement-breakpoint
CREATE UNIQUE INDEX "safety_screenings_dependent_version" ON "safety_screenings" USING btree ("dependent_id","version");