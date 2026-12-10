-- Milestone 1: household onboarding functions and a guardian-policy fix (ADR-0003).
-- Safety/security-critical: needs independent review (AS-24) before it is relied on.
--
-- app_user has no INSERT on users, households or memberships. Creating them goes through the
-- SECURITY DEFINER functions below, which take identity only from the server-set request claims
-- (never from arguments) and write an audit event. Functions run as the owner role and bypass RLS,
-- so each one checks authorization itself.

-- Fix: a guardian row must name an adult membership of the dependent's own household.
-- Before this, any household adult could name a membership of another household as guardian,
-- which would have given that person access to the dependent's safety screening.
DROP POLICY IF EXISTS dependent_guardians_write ON dependent_guardians;
--> statement-breakpoint
CREATE POLICY dependent_guardians_write ON dependent_guardians FOR ALL TO app_user
  USING (EXISTS (SELECT 1 FROM dependents d WHERE d.id = dependent_id AND app.is_household_adult(d.household_id)))
  WITH CHECK (EXISTS (
    SELECT 1 FROM dependents d
    JOIN memberships m ON m.household_id = d.household_id
    WHERE d.id = dependent_id
      AND m.id = membership_id
      AND m.role IN ('owner', 'adult')
      AND app.is_household_adult(d.household_id)
  ));
--> statement-breakpoint

-- Creates the users row for the authenticated subject if it does not exist; returns users.id.
CREATE OR REPLACE FUNCTION app.ensure_current_user(p_display_name text, p_synthetic boolean)
  RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  v_sub uuid;
  v_id uuid;
BEGIN
  v_sub := nullif(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub', '')::uuid;
  IF v_sub IS NULL THEN
    RAISE EXCEPTION 'no authenticated subject' USING ERRCODE = '42501';
  END IF;
  IF p_display_name IS NULL OR length(btrim(p_display_name)) NOT BETWEEN 1 AND 60 THEN
    RAISE EXCEPTION 'invalid display name' USING ERRCODE = '22023';
  END IF;
  INSERT INTO users (auth_user_id, display_name, is_synthetic)
    VALUES (v_sub, btrim(p_display_name), coalesce(p_synthetic, false))
    ON CONFLICT (auth_user_id) DO NOTHING;
  SELECT u.id INTO v_id FROM users u WHERE u.auth_user_id = v_sub;
  RETURN v_id;
END
$$;
--> statement-breakpoint

-- Creates a household with the caller as owner. One household per user in the beta (AS-33).
CREATE OR REPLACE FUNCTION app.create_household(p_name text, p_synthetic boolean)
  RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  v_user uuid := app.current_user_id();
  v_household uuid;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'no authenticated user' USING ERRCODE = '42501';
  END IF;
  IF p_name IS NULL OR length(btrim(p_name)) NOT BETWEEN 1 AND 80 THEN
    RAISE EXCEPTION 'invalid household name' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM memberships m WHERE m.user_id = v_user) THEN
    RAISE EXCEPTION 'user already belongs to a household' USING ERRCODE = '23505';
  END IF;
  INSERT INTO households (name, is_synthetic)
    VALUES (btrim(p_name), coalesce(p_synthetic, false))
    RETURNING id INTO v_household;
  INSERT INTO memberships (household_id, user_id, role) VALUES (v_household, v_user, 'owner');
  INSERT INTO audit_events (household_id, actor_user_id, action, subject_table, subject_id)
    VALUES (v_household, v_user, 'household.created', 'households', v_household);
  RETURN v_household;
END
$$;
--> statement-breakpoint

-- Adds a parent-managed dependent with the caller as guardian, atomically.
CREATE OR REPLACE FUNCTION app.add_dependent(p_household uuid, p_nickname text, p_age_band age_band)
  RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  v_user uuid := app.current_user_id();
  v_membership uuid;
  v_dependent uuid;
BEGIN
  SELECT m.id INTO v_membership FROM memberships m
    WHERE m.household_id = p_household AND m.user_id = v_user AND m.role IN ('owner', 'adult');
  IF v_user IS NULL OR v_membership IS NULL THEN
    RAISE EXCEPTION 'not an adult of this household' USING ERRCODE = '42501';
  END IF;
  IF p_nickname IS NULL OR length(btrim(p_nickname)) NOT BETWEEN 1 AND 40 THEN
    RAISE EXCEPTION 'invalid nickname' USING ERRCODE = '22023';
  END IF;
  IF p_age_band IS NULL THEN
    RAISE EXCEPTION 'age band required' USING ERRCODE = '22023';
  END IF;
  INSERT INTO dependents (household_id, nickname, age_band)
    VALUES (p_household, btrim(p_nickname), p_age_band)
    RETURNING id INTO v_dependent;
  INSERT INTO dependent_guardians (dependent_id, membership_id) VALUES (v_dependent, v_membership);
  INSERT INTO audit_events (household_id, actor_user_id, action, subject_table, subject_id)
    VALUES (p_household, v_user, 'dependent.added', 'dependents', v_dependent);
  RETURN v_dependent;
END
$$;
--> statement-breakpoint

-- Household planning view of each intended diner's latest screening (pipeline step 2).
-- Shares restrictions with household planning but withholds medical restriction kinds
-- (diagnoses): only whether one is declared. Returns nothing unless the caller is a member.
-- Callers must show per-diner detail only to that adult or the dependent's guardian.
CREATE OR REPLACE FUNCTION app.household_safety_view(p_household uuid)
  RETURNS TABLE (
    subject_kind text,
    subject_id uuid,
    display_name text,
    age_band age_band,
    guardian_ids uuid[],
    screening_id uuid,
    completed boolean,
    conflicting boolean,
    allergy_status allergy_status,
    allergen_ids text[],
    custom_allergens text[],
    ambiguous_declarations text[],
    has_medical_restriction boolean,
    confirmed_by uuid,
    confirmed_at timestamptz
  )
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  WITH subjects AS (
    SELECT 'adult'::text AS kind, m.id, u.display_name AS name, NULL::age_band AS band,
           NULL::uuid[] AS guardians
      FROM memberships m JOIN users u ON u.id = m.user_id
     WHERE m.household_id = p_household AND m.role IN ('owner', 'adult')
    UNION ALL
    SELECT 'dependent'::text, d.id, d.nickname, d.age_band,
           ARRAY(SELECT g.membership_id FROM dependent_guardians g
                  WHERE g.dependent_id = d.id ORDER BY g.membership_id)
      FROM dependents d
     WHERE d.household_id = p_household
  )
  SELECT s.kind, s.id, s.name, s.band, s.guardians,
         sc.id, sc.completed, sc.conflicting, sc.allergy_status,
         sc.allergen_ids, sc.custom_allergens, sc.ambiguous_declarations,
         coalesce(cardinality(sc.medical_restrictions) > 0, false),
         sc.confirmed_by_membership_id, sc.confirmed_at
    FROM subjects s
    LEFT JOIN LATERAL (
      SELECT x.* FROM safety_screenings x
       WHERE x.household_id = p_household
         AND (x.membership_id = s.id OR x.dependent_id = s.id)
       ORDER BY x.version DESC
       LIMIT 1
    ) sc ON true
   WHERE app.is_member(p_household)
   ORDER BY s.kind, s.name, s.id
$$;
--> statement-breakpoint

-- Latest change to the diner set or to any diner's restrictions (eligibility rule E7).
-- A screening counts as a restriction change only when its restriction content differs from
-- that diner's previous version; a diner's first screening and plain reconfirmations do not.
-- Removals are not tracked yet (backlog M1-18).
CREATE OR REPLACE FUNCTION app.household_last_change(p_household uuid)
  RETURNS timestamptz LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT greatest(
    (SELECT max(m.created_at) FROM memberships m
      WHERE m.household_id = p_household AND m.role IN ('owner', 'adult')),
    (SELECT max(d.created_at) FROM dependents d WHERE d.household_id = p_household),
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

-- New functions are executable by PUBLIC by default; restrict them to app_user.
REVOKE ALL ON FUNCTION
  app.ensure_current_user(text, boolean),
  app.create_household(text, boolean),
  app.add_dependent(uuid, text, age_band),
  app.household_safety_view(uuid),
  app.household_last_change(uuid)
  FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION
  app.ensure_current_user(text, boolean),
  app.create_household(text, boolean),
  app.add_dependent(uuid, text, age_band),
  app.household_safety_view(uuid),
  app.household_last_change(uuid)
  TO app_user;
