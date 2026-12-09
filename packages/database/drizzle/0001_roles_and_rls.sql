-- ADR-0003: database roles, grants and row-level security for Milestone 1 tables.
-- Safety/security-critical: needs independent review (AS-24) before it is relied on.
--
-- Runtime roles are NOLOGIN. The application's login user is granted these roles and every
-- request runs inside a transaction that does `SET LOCAL ROLE app_user` and sets
-- `request.jwt.claims` from the server-verified session.
-- This migration runs as the owner role, which is never used at runtime.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_user') THEN CREATE ROLE app_user NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'publisher') THEN CREATE ROLE publisher NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'curator') THEN CREATE ROLE curator NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'worker') THEN CREATE ROLE worker NOLOGIN; END IF;
END
$$;
--> statement-breakpoint
CREATE SCHEMA IF NOT EXISTS app;
--> statement-breakpoint
REVOKE ALL ON SCHEMA app FROM PUBLIC;
--> statement-breakpoint
GRANT USAGE ON SCHEMA app TO app_user, publisher, curator, worker;
--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO app_user, publisher, curator, worker;
--> statement-breakpoint

-- The authenticated user's id (users.id), from the verified JWT `sub` set by the request wrapper.
-- SECURITY DEFINER so policies can resolve identity without recursive RLS on `users`.
-- Our own function, so nothing replaces Supabase's auth.uid().
CREATE OR REPLACE FUNCTION app.current_user_id() RETURNS uuid
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT u.id FROM public.users u
  WHERE u.auth_user_id = nullif(
    nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub', ''
  )::uuid
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION app.membership_ids() RETURNS SETOF uuid
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT m.id FROM public.memberships m WHERE m.user_id = app.current_user_id()
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION app.is_member(hh uuid) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT EXISTS (SELECT 1 FROM public.memberships m
                 WHERE m.household_id = hh AND m.user_id = app.current_user_id())
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION app.is_household_adult(hh uuid) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT EXISTS (SELECT 1 FROM public.memberships m
                 WHERE m.household_id = hh AND m.user_id = app.current_user_id()
                   AND m.role IN ('owner', 'adult'))
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION app.is_household_owner(hh uuid) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT EXISTS (SELECT 1 FROM public.memberships m
                 WHERE m.household_id = hh AND m.user_id = app.current_user_id()
                   AND m.role = 'owner')
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION app.is_guardian(dep uuid) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT EXISTS (SELECT 1 FROM public.dependent_guardians g
                 WHERE g.dependent_id = dep AND g.membership_id IN (SELECT app.membership_ids()))
$$;
--> statement-breakpoint
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA app FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA app TO app_user, publisher, curator, worker;
--> statement-breakpoint

-- Row-level security on every tenant table. Not FORCEd: the owner role is migration-only and
-- owns the SECURITY DEFINER helpers above, which must read memberships without recursing into RLS.
-- Every runtime role is a non-owner and is therefore always subject to these policies.
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE households ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE memberships ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE dependents ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE dependent_guardians ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE member_preferences ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE safety_screenings ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE health_profiles ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE consents ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE audit_events ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint

-- Grants for app_user. Immutable, versioned tables get no UPDATE or DELETE.
GRANT SELECT ON users, households, memberships, dependents, dependent_guardians TO app_user;
--> statement-breakpoint
GRANT INSERT, UPDATE, DELETE ON dependents, dependent_guardians, member_preferences TO app_user;
--> statement-breakpoint
GRANT SELECT ON member_preferences TO app_user;
--> statement-breakpoint
GRANT UPDATE, DELETE ON memberships TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT ON safety_screenings, health_profiles TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON consents TO app_user;
--> statement-breakpoint
GRANT INSERT ON audit_events TO app_user, worker;
--> statement-breakpoint
REVOKE UPDATE, DELETE, TRUNCATE ON audit_events FROM PUBLIC, app_user, publisher, curator, worker;
--> statement-breakpoint

-- users: own row, plus display names of people sharing a household.
CREATE POLICY users_select ON users FOR SELECT TO app_user USING (
  id = app.current_user_id()
  OR EXISTS (SELECT 1 FROM memberships m WHERE m.user_id = users.id AND app.is_member(m.household_id))
);
--> statement-breakpoint
CREATE POLICY households_select ON households FOR SELECT TO app_user USING (app.is_member(id));
--> statement-breakpoint
CREATE POLICY memberships_select ON memberships FOR SELECT TO app_user USING (app.is_member(household_id));
--> statement-breakpoint
CREATE POLICY memberships_owner_update ON memberships FOR UPDATE TO app_user
  USING (app.is_household_owner(household_id)) WITH CHECK (app.is_household_owner(household_id));
--> statement-breakpoint
CREATE POLICY memberships_owner_delete ON memberships FOR DELETE TO app_user
  USING (app.is_household_owner(household_id));
--> statement-breakpoint
CREATE POLICY dependents_select ON dependents FOR SELECT TO app_user USING (app.is_member(household_id));
--> statement-breakpoint
CREATE POLICY dependents_write ON dependents FOR ALL TO app_user
  USING (app.is_household_adult(household_id)) WITH CHECK (app.is_household_adult(household_id));
--> statement-breakpoint
CREATE POLICY dependent_guardians_select ON dependent_guardians FOR SELECT TO app_user USING (
  EXISTS (SELECT 1 FROM dependents d WHERE d.id = dependent_id AND app.is_member(d.household_id))
);
--> statement-breakpoint
CREATE POLICY dependent_guardians_write ON dependent_guardians FOR ALL TO app_user
  USING (EXISTS (SELECT 1 FROM dependents d WHERE d.id = dependent_id AND app.is_household_adult(d.household_id)))
  WITH CHECK (EXISTS (SELECT 1 FROM dependents d WHERE d.id = dependent_id AND app.is_household_adult(d.household_id)));
--> statement-breakpoint
CREATE POLICY member_preferences_select ON member_preferences FOR SELECT TO app_user
  USING (app.is_member(household_id));
--> statement-breakpoint
-- An adult edits their own preferences; a guardian edits a dependent's.
CREATE POLICY member_preferences_write ON member_preferences FOR ALL TO app_user
  USING (membership_id IN (SELECT app.membership_ids()) OR (dependent_id IS NOT NULL AND app.is_guardian(dependent_id)))
  WITH CHECK (
    app.is_member(household_id)
    AND (membership_id IN (SELECT app.membership_ids()) OR (dependent_id IS NOT NULL AND app.is_guardian(dependent_id)))
  );
--> statement-breakpoint
-- Safety screening: visible only to the adult concerned or the dependent's guardian (T-SEC-025).
CREATE POLICY safety_screenings_select ON safety_screenings FOR SELECT TO app_user USING (
  membership_id IN (SELECT app.membership_ids())
  OR (dependent_id IS NOT NULL AND app.is_guardian(dependent_id))
);
--> statement-breakpoint
-- Each adult confirms their own; a guardian confirms a dependent's (M1-25).
CREATE POLICY safety_screenings_insert ON safety_screenings FOR INSERT TO app_user WITH CHECK (
  confirmed_by_membership_id IN (SELECT app.membership_ids())
  AND app.is_member(household_id)
  AND (
    (membership_id IS NOT NULL AND membership_id = confirmed_by_membership_id)
    OR (dependent_id IS NOT NULL AND app.is_guardian(dependent_id))
  )
);
--> statement-breakpoint
-- Private health profile: owner-only. The partner and the household owner see nothing (M1-22).
CREATE POLICY health_profiles_owner ON health_profiles FOR SELECT TO app_user
  USING (membership_id IN (SELECT app.membership_ids()));
--> statement-breakpoint
CREATE POLICY health_profiles_owner_insert ON health_profiles FOR INSERT TO app_user
  WITH CHECK (membership_id IN (SELECT app.membership_ids()));
--> statement-breakpoint
CREATE POLICY consents_owner ON consents FOR ALL TO app_user
  USING (membership_id IN (SELECT app.membership_ids()))
  WITH CHECK (membership_id IN (SELECT app.membership_ids()));
--> statement-breakpoint
-- Audit: append-only; app_user may write events about itself and read none.
CREATE POLICY audit_events_insert ON audit_events FOR INSERT TO app_user
  WITH CHECK (actor_user_id = app.current_user_id());
--> statement-breakpoint
CREATE POLICY audit_events_worker_insert ON audit_events FOR INSERT TO worker WITH CHECK (true);
