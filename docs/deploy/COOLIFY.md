# Deploying a staging environment on Coolify

**Staging only, synthetic data only.** No real families, no real health or allergy data, and no public launch until the release gates in [RELEASE_GATES.md](../safety/RELEASE_GATES.md) are met. Design: [ADR-0008](../decisions/0008-coolify-staging.md).

## 1. Prerequisites
- The code is committed and pushed to `ozzi82/familylife`.
- Coolify can read the repository. For a private repo, connect it through **Sources → GitHub App** and give the app access to `familylife`.

## 2. Create the database
1. In your Coolify project: **+ New → Database → PostgreSQL** (version 17).
2. Leave **Make it publicly available** off.
3. Note the internal connection URL Coolify shows (host is the container name, user `postgres`). This is the **owner** URL.

## 3. Generate two passwords
Run this twice on your own machine and keep both results:
```powershell
-join ((48..57)+(65..90)+(97..122) | Get-Random -Count 40 | ForEach-Object {[char]$_})
```

## 4. Create the application
1. **+ New → Application → your GitHub source → familylife**, branch `main`.
2. Build pack: **Docker Compose**, compose file `/docker-compose.yml`.
3. Set these environment variables (mark the passwords and URLs as secret):

| Variable | Value |
|---|---|
| `DATABASE_OWNER_URL` | The owner URL from step 2, with `/postgres` changed to the database name if you made a separate one |
| `APP_DB_PASSWORD` | Password 1 |
| `WORKER_DB_PASSWORD` | Password 2 |
| `DATABASE_URL` | Same host, port and database as the owner URL, but user `familylife_app` and password 1 |
| `WORKER_DATABASE_URL` | Same, with user `familylife_worker` and password 2 |
| `PUBLISHER_DB_PASSWORD` | Password 3 (optional until plans are published; without it `migrate` skips the publisher login and nothing can be published) |
| `PUBLISHER_DATABASE_URL` | Same, with user `familylife_publisher` and password 3. Given to `web` only, never to the AI layer |

4. Give the `web` service a domain (for example `staging.yourdomain.com`), port `3000`. Coolify issues the HTTPS certificate.
5. Do not give `worker` or `migrate` a domain.
6. Deploy. In the logs, `migrate` should print `migrations applied`, `login user … created` and `deploy step complete`, then exit; `web` and `worker` start after it.

## 5. Protect the staging site
Until sign-in exists, anyone with the URL can open it. In Coolify, enable basic authentication on the `web` service, or keep the domain private.

## 6. What it does today
Only the Milestone 1 shell: the five tabs and the synthetic-data banner. Sign-in (Supabase), households and screening come with the rest of Milestone 1.

## Rules
- Never put `DATABASE_OWNER_URL` on `web` or `worker`.
- Never load real personal or health data into staging.
- Do not create a production environment without the founder's explicit decision and the release gates.
