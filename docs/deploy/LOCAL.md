# Running locally (Windows)

Synthetic data only. The local database is a project-only PostgreSQL cluster in `.local\pgdata`
on port 5433, separate from any PostgreSQL server already installed on the machine. Both
`.local/` and `.env.local` are gitignored and must never be committed.

## Daily use

```powershell
.\scripts\local.ps1 web      # starts the database, then the app on http://localhost:3000
.\scripts\local.ps1 test     # all tests, including the database access-rule (RLS) tests
.\scripts\local.ps1 deploy   # apply new migrations
.\scripts\local.ps1 stop     # stop the database
```

If PowerShell blocks the script, run it once with
`powershell -ExecutionPolicy Bypass -File .\scripts\local.ps1 web`.

## One-time setup (already done on the founder's PC, 2026-12-09)

1. Node 22.12+ and `corepack enable`, then `pnpm install`.
2. Create the cluster with the installed PostgreSQL binaries:
   `initdb -D .local\pgdata -U postgres --pwfile=<temp file> -A scram-sha-256 -E UTF8 --locale=C`
   using a generated password; delete the temp file afterwards.
3. Write `.env.local` from `.env.example`: `DATABASE_OWNER_URL` (postgres superuser, local only),
   `DATABASE_URL` (familylife_app), `WORKER_DATABASE_URL` (familylife_worker), `APP_DB_PASSWORD`,
   `WORKER_DB_PASSWORD` (generated, 32+ characters of `A-Za-z0-9_-`) and
   `TEST_DATABASE_ADMIN_URL` (postgres superuser on the `postgres` database; the RLS suite creates
   and drops its own temporary database).
4. `.\scripts\local.ps1 start`, create the `familylife_dev` database, then `.\scripts\local.ps1 deploy`.

The local superuser URL exists only on this machine. In Coolify, `DATABASE_OWNER_URL` is given to the
migrate service only (ADR-0003, ADR-0008).
