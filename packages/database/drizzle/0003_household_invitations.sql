CREATE TABLE "household_invitations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"household_id" uuid NOT NULL,
	"code_hash" text NOT NULL,
	"role" "membership_role" DEFAULT 'adult' NOT NULL,
	"created_by_membership_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"accepted_by_user_id" uuid,
	"accepted_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "household_invitations_code_hash_unique" UNIQUE("code_hash"),
	CONSTRAINT "household_invitations_adult_only" CHECK ("household_invitations"."role" = 'adult')
);
--> statement-breakpoint
ALTER TABLE "household_invitations" ADD CONSTRAINT "household_invitations_household_id_households_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."households"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "household_invitations" ADD CONSTRAINT "household_invitations_created_by_membership_id_memberships_id_fk" FOREIGN KEY ("created_by_membership_id") REFERENCES "public"."memberships"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "household_invitations" ADD CONSTRAINT "household_invitations_accepted_by_user_id_users_id_fk" FOREIGN KEY ("accepted_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "household_invitations_household" ON "household_invitations" USING btree ("household_id");--> statement-breakpoint

-- ---------------------------------------------------------------------------------------------
-- Hand-written below: RLS, functions and grants for invitations and removals (ADR-0003, M1-16).
-- Safety/security-critical: needs independent review (AS-24).
-- ---------------------------------------------------------------------------------------------
ALTER TABLE household_invitations ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT ON household_invitations TO app_user;
--> statement-breakpoint
-- Only the household owner sees invitations. Rows hold a hash, never the code.
CREATE POLICY household_invitations_owner_select ON household_invitations FOR SELECT TO app_user
  USING (app.is_household_owner(household_id));
--> statement-breakpoint

-- Creates an invitation and returns the code once. Owner only; at most 5 open invitations.
-- The code is 20 hex characters (80 bits) derived from two random UUIDs; only its hash is stored.
CREATE OR REPLACE FUNCTION app.create_invitation(p_household uuid)
  RETURNS text LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  v_user uuid := app.current_user_id();
  v_membership uuid;
  v_code text;
BEGIN
  SELECT m.id INTO v_membership FROM memberships m
    WHERE m.household_id = p_household AND m.user_id = v_user AND m.role = 'owner';
  IF v_user IS NULL OR v_membership IS NULL THEN
    RAISE EXCEPTION 'not the household owner' USING ERRCODE = '42501';
  END IF;
  IF (SELECT count(*) FROM household_invitations i
       WHERE i.household_id = p_household AND i.accepted_at IS NULL
         AND i.revoked_at IS NULL AND i.expires_at > now()) >= 5 THEN
    RAISE EXCEPTION 'too many open invitations' USING ERRCODE = '54000';
  END IF;
  v_code := upper(substr(encode(sha256(convert_to(
    gen_random_uuid()::text || gen_random_uuid()::text, 'UTF8')), 'hex'), 1, 20));
  INSERT INTO household_invitations (household_id, code_hash, role, created_by_membership_id, expires_at)
    VALUES (p_household, encode(sha256(convert_to(v_code, 'UTF8')), 'hex'), 'adult', v_membership,
            now() + interval '72 hours');
  INSERT INTO audit_events (household_id, actor_user_id, action, subject_table)
    VALUES (p_household, v_user, 'invitation.created', 'household_invitations');
  RETURN v_code;
END
$$;
--> statement-breakpoint

-- Accepts an invitation for the signed-in user. Any failure gives the same neutral error, so a
-- caller cannot tell an unknown code from an expired, used or revoked one.
CREATE OR REPLACE FUNCTION app.accept_invitation(p_code text)
  RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  v_user uuid := app.current_user_id();
  v_code text := upper(regexp_replace(coalesce(p_code, ''), '[^0-9A-Fa-f]', '', 'g'));
  v_invitation household_invitations%ROWTYPE;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'no authenticated user' USING ERRCODE = '42501';
  END IF;
  IF EXISTS (SELECT 1 FROM memberships m WHERE m.user_id = v_user) THEN
    RAISE EXCEPTION 'user already belongs to a household' USING ERRCODE = '23505';
  END IF;
  SELECT * INTO v_invitation FROM household_invitations i
    WHERE length(v_code) = 20
      AND i.code_hash = encode(sha256(convert_to(v_code, 'UTF8')), 'hex')
      AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.expires_at > now()
    FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'invitation not valid' USING ERRCODE = '22023';
  END IF;
  INSERT INTO memberships (household_id, user_id, role)
    VALUES (v_invitation.household_id, v_user, v_invitation.role);
  UPDATE household_invitations SET accepted_by_user_id = v_user, accepted_at = now()
    WHERE id = v_invitation.id;
  INSERT INTO audit_events (household_id, actor_user_id, action, subject_table, subject_id)
    VALUES (v_invitation.household_id, v_user, 'invitation.accepted', 'household_invitations', v_invitation.id);
  RETURN v_invitation.household_id;
END
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION app.revoke_invitation(p_invitation uuid)
  RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  v_user uuid := app.current_user_id();
  v_household uuid;
BEGIN
  SELECT i.household_id INTO v_household FROM household_invitations i WHERE i.id = p_invitation;
  IF v_user IS NULL OR v_household IS NULL OR NOT app.is_household_owner(v_household) THEN
    RAISE EXCEPTION 'not the household owner' USING ERRCODE = '42501';
  END IF;
  UPDATE household_invitations SET revoked_at = now()
    WHERE id = p_invitation AND accepted_at IS NULL AND revoked_at IS NULL;
  INSERT INTO audit_events (household_id, actor_user_id, action, subject_table, subject_id)
    VALUES (v_household, v_user, 'invitation.revoked', 'household_invitations', p_invitation);
END
$$;
--> statement-breakpoint

-- Removes a child. Any adult of the household may do it. Screenings go with the child; the
-- audit event remains and counts as a diner-set change (rule E7).
CREATE OR REPLACE FUNCTION app.remove_dependent(p_dependent uuid)
  RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  v_user uuid := app.current_user_id();
  v_household uuid;
BEGIN
  SELECT d.household_id INTO v_household FROM dependents d WHERE d.id = p_dependent;
  IF v_user IS NULL OR v_household IS NULL OR NOT app.is_household_adult(v_household) THEN
    RAISE EXCEPTION 'not an adult of this household' USING ERRCODE = '42501';
  END IF;
  DELETE FROM dependents WHERE id = p_dependent;
  INSERT INTO audit_events (household_id, actor_user_id, action, subject_table, subject_id)
    VALUES (v_household, v_user, 'dependent.removed', 'dependents', p_dependent);
END
$$;
--> statement-breakpoint

-- Removes another adult. Owner only; the owner cannot remove themself, and an adult who is a
-- child's only guardian cannot be removed (the child would be left without a guardian).
CREATE OR REPLACE FUNCTION app.remove_member(p_membership uuid)
  RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  v_user uuid := app.current_user_id();
  v_target memberships%ROWTYPE;
BEGIN
  SELECT * INTO v_target FROM memberships m WHERE m.id = p_membership;
  IF v_user IS NULL OR NOT FOUND OR NOT app.is_household_owner(v_target.household_id) THEN
    RAISE EXCEPTION 'not the household owner' USING ERRCODE = '42501';
  END IF;
  IF v_target.user_id = v_user OR v_target.role = 'owner' THEN
    RAISE EXCEPTION 'the owner cannot be removed' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (
    SELECT 1 FROM dependent_guardians g
     WHERE g.membership_id = p_membership
       AND NOT EXISTS (SELECT 1 FROM dependent_guardians o
                        WHERE o.dependent_id = g.dependent_id AND o.membership_id <> p_membership)
  ) THEN
    RAISE EXCEPTION 'sole guardian of a child' USING ERRCODE = '23503';
  END IF;
  DELETE FROM memberships WHERE id = p_membership;
  INSERT INTO audit_events (household_id, actor_user_id, action, subject_table, subject_id)
    VALUES (v_target.household_id, v_user, 'membership.removed', 'memberships', p_membership);
END
$$;
--> statement-breakpoint

-- Rule E7 now also counts removals, recorded as audit events.
CREATE OR REPLACE FUNCTION app.household_last_change(p_household uuid)
  RETURNS timestamptz LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT greatest(
    (SELECT max(m.created_at) FROM memberships m
      WHERE m.household_id = p_household AND m.role IN ('owner', 'adult')),
    (SELECT max(d.created_at) FROM dependents d WHERE d.household_id = p_household),
    (SELECT max(a.occurred_at) FROM audit_events a
      WHERE a.household_id = p_household
        AND a.action IN ('membership.removed', 'dependent.removed')),
    (SELECT max(cur.created_at)
       FROM safety_screenings cur
       JOIN safety_screenings prev
         ON prev.household_id = cur.household_id
        AND prev.version = cur.version - 1
        AND ((cur.membership_id IS NOT NULL AND prev.membership_id = cur.membership_id)
          OR (cur.dependent_id IS NOT NULL AND prev.dependent_id = cur.dependent_id))
      WHERE cur.household_id = p_household
        AND (cur.allergy_status, cur.allergen_ids, cur.custom_allergens,
             cur.ambiguous_declarations, cur.medical_restrictions)
            IS DISTINCT FROM
            (prev.allergy_status, prev.allergen_ids, prev.custom_allergens,
             prev.ambiguous_declarations, prev.medical_restrictions))
  )
  WHERE app.is_member(p_household)
$$;
--> statement-breakpoint

REVOKE ALL ON FUNCTION
  app.create_invitation(uuid),
  app.accept_invitation(text),
  app.revoke_invitation(uuid),
  app.remove_dependent(uuid),
  app.remove_member(uuid)
  FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION
  app.create_invitation(uuid),
  app.accept_invitation(text),
  app.revoke_invitation(uuid),
  app.remove_dependent(uuid),
  app.remove_member(uuid)
  TO app_user;
