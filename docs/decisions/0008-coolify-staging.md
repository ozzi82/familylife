# 0008 — Container deployment to Coolify (staging only)

**Status:** Proposed (2026-12-09). Security-relevant: needs independent review before any environment holds real data.

## Context
The founder wants to host on Coolify, a self-hosted platform that runs Docker images and Compose stacks. ADR-0003 requires that the owner database credential never reaches a runtime service.

## Decision
- One `Dockerfile` with three targets: `web` (Next.js standalone server), `worker` (pg-boss jobs) and `migrate` (one-shot).
- `docker-compose.yml` runs `migrate` first; `web` and `worker` start only after it exits successfully.
- Only `migrate` receives `DATABASE_OWNER_URL`. It applies migrations, then creates or updates two login users with fixed privileges: `familylife_app` (member of `app_user`) and `familylife_worker` (member of `worker`, owns the `pgboss` schema). `web` and `worker` connect only as those users.
- Postgres is a separate Coolify database resource, so it has its own backups and is not on a public port.
- Environments: `staging` only, with synthetic data and `SAFETY_MODE=non_production`. A production environment needs explicit founder authorization and the release gates in RELEASE_GATES.md.

## Consequences
- Containers run as the non-root `node` user.
- Auth is not integrated yet (M1-13); until then the deployed app is the static shell.
- Not yet verified: building the image (no Docker daemon was available on 2026-12-09), Coolify's handling of the one-shot `migrate` service (`exclude_from_hc`), and Supabase connectivity.
