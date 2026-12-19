# OOP-AI production runbook

## Topology

| Service | Image / command | Networks | Notes |
|---|---|---|---|
| `caddy` | `caddy:2-alpine` | edge (fixed 172.30.0.10) | Only service with published ports (80, 443). Automatic HTTPS, 2 MB body limit, discards client `X-Forwarded-*`. |
| `api` | `oopai-backend`, `uvicorn app.main:app` | edge, data, sandbox, egress | Trusts forwarded client addresses only from Caddy's address. Health check: `/api/ready`. |
| `worker` | `oopai-backend`, `python -m app.worker` | data, sandbox, egress | Generates and marks exams, recovers stuck jobs, auto-submits overdue sittings. `WORKER_REPLICAS` copies. |
| `migrate` | `oopai-backend`, `alembic upgrade head && python -m app.seed` | data | One-shot before `api`/`worker` start. Seeding is idempotent. |
| `sandbox` | `oopai-sandbox`, `uvicorn app.sandbox.server:app` | sandbox (internal) | Runs student Java in throwaway containers through the host Docker socket. Token-protected. |
| `db` | `postgres:16-alpine` | data (internal) | No published port, no route out. Volume `pgdata`. |

Backend containers run as UID 10001 with a read-only root filesystem, no capabilities and `no-new-privileges`.

**Sandbox isolation.** The `sandbox` container mounts `/var/run/docker.sock`, which is root-equivalent on its
host. For a deployment holding real student data, run the runner on a separate small Docker host: deploy only the
`sandbox` service there (publish 8100 to the private network only, firewall it to the API/worker hosts), remove
the `sandbox` service from the main stack and set `SANDBOX_URL=http://<runner-private-ip>:8100` with the same
`SANDBOX_TOKEN`. Pull the Java image on the runner host first: `docker pull eclipse-temurin:21-jdk-alpine`.

## First deployment

1. Host: Linux with Docker Engine 24+ and Compose v2, ports 80/443 open, DNS `A`/`AAAA` record for `DOMAIN`.
2. `cp deploy/.env.prod.example deploy/.env` and fill every value. Generate secrets with the commands in the
   file. `chmod 600 deploy/.env`. Never commit it (it is git-ignored).
3. `docker pull eclipse-temurin:21-jdk-alpine`
4. `docker compose -f deploy/docker-compose.prod.yml --env-file deploy/.env up -d --build`
5. `docker compose -f deploy/docker-compose.prod.yml --env-file deploy/.env ps`: `api` healthy, `migrate`
   exited 0, `worker` (x2), `sandbox`, `caddy`, `db` running.
6. `python3 deploy/smoke_test.py https://$DOMAIN --production` must print "All smoke checks passed."
7. Create the first administrator: register normally, then
   `docker compose ... exec db psql -U oopai -d oopai -c "UPDATE users SET role='admin' WHERE email='you@uni.edu'"`.
   Further role changes go through `PATCH /api/admin/users/{id}`.
8. Install the backup cron job (below) and confirm the first `--verify` run.

Settings validation refuses to start in production with the fake AI provider, without worker mode, without
`SANDBOX_URL` in remote mode, with a sandbox token under 32 characters or a JWT key under 32 characters.

## Releasing a new version

1. Take a backup: `deploy/backup.sh --verify`.
2. `git pull` the release, then `docker compose ... up -d --build`. `migrate` runs first; `api` and `worker` are
   replaced afterwards. Workers get 45 s to finish a running generation; anything interrupted is picked up again
   by the recovery lease (`GENERATION_LEASE_SECONDS`) without duplicate generation.
3. Run the smoke test. Watch error-level logs for 15 minutes.

Migrations must stay backward compatible with the previous release for one version (add columns nullable, backfill,
then tighten in the next release) so a rollback does not need a schema downgrade.

**Rollback.** If the release added a migration, first step the schema back with the *new* image, which is the
only one that knows the new revision: `docker compose ... run --rm migrate alembic downgrade <previous revision>`
(`alembic history` lists them). Then `git checkout <previous tag>` and `docker compose ... up -d --build`; the old
`migrate` and `/api/ready` then see the revision they expect. If the downgrade would lose data the old code needs,
restore the backup taken in step 1 instead (see Restore); data written since that backup is lost, so prefer fixing
forward.
Downgrading past `9e4b7c2a5d18` (per-user token versions) drops the versions that revoke old sign-ins, so rotate
`JWT_SECRET_KEY` at the same time; everyone then signs in again.
Downgrading past `b7d3e1f9a2c4` (mark adjustments) drops the re-marking history. Adjusted marks and scores stay as
they are, so export `exam_mark_adjustments` first if the audit trail must be kept.

## Backups and restore

- `deploy/backup.sh --verify` writes `deploy/backups/oopai-<UTC stamp>.dump` (pg_dump custom format, mode 600)
  with a SHA-256 file, restores it into a scratch database to prove it is usable, and deletes dumps older than
  `BACKUP_RETENTION_DAYS` (14).
- Schedule: `15 2 * * * /srv/oop-ai/deploy/backup.sh --verify >> /var/log/oopai-backup.log 2>&1`
- Copy dumps off the host daily (object storage with versioning or another machine). A backup on the same disk is
  not a backup. Dumps contain password hashes and student answers: encrypt them at rest.
- Targets: RPO 24 h with daily dumps. For less, enable WAL archiving or use a managed PostgreSQL with
  point-in-time recovery.
- **Restore:** `deploy/restore.sh deploy/backups/oopai-<stamp>.dump`. It checks the checksum, asks for the
  database name and restores the dump into a separate database; only if that succeeds does it stop
  Caddy/API/workers, swap it in for the live database, run migrations and start everything. Then run
  the smoke test.
- Practise a restore every quarter on a staging host.

## Monitoring and alerts

- **Uptime:** external probe of `https://$DOMAIN/api/ready` every minute; alert after 3 failures. `/api/health` is
  liveness only and stays 200 during a database outage by design.
- **Logs:** every service logs one JSON object per line to stdout (Docker rotates at 20 MB x 5). Ship them to the
  log platform of the host. Each API log line carries `request_id`, also returned to clients as `X-Request-ID`;
  ask users for it when they report a problem.
- **Alert on:** `level=ERROR` lines; access-log `status>=500` above 1% over 5 minutes; p95 `duration_ms` above 2 s
  (excluding `/sitting/run`); `GET /api/admin/stats` showing exams stuck in `generating`, marking `failed` or AI
  attempt failures rising; disk above 80% (database and backups).
- **Never logged:** passwords, tokens, the Gemini key, request bodies and query strings.

## Incidents

| Symptom | Check | Action |
|---|---|---|
| `/api/ready` 503, `database: error` | `docker compose ... logs db`, disk space | Free disk / restart `db`. API and workers reconnect automatically. |
| `/api/ready` 503, `migrations: outdated` | `docker compose ... logs migrate` | Fix the failing migration and rerun `up -d`; do not route traffic until ready. |
| Exams fail with "AI service unavailable" | Worker logs, Gemini status page | Students can retry; failures do not use the daily quota. Consider `GEMINI_FALLBACK_MODELS`. |
| Code runs return 503 or `unavailable` | `docker compose ... logs sandbox`, Docker on runner host | Restart `sandbox`. Marking continues without execution evidence meanwhile. |
| Many 429 on login from one campus | Access logs by `client_ip` | Confirm Caddy is the only proxy and `--forwarded-allow-ips` matches it. |
| Suspected account abuse | `GET /api/admin/users?q=` | `PATCH /api/admin/users/{id}` with `{"is_active": false}` revokes all sessions. |

## Secret rotation

- `JWT_SECRET_KEY`: change it in `deploy/.env` and `up -d`. Every user is signed out.
- `SANDBOX_TOKEN`: change it on the API/worker side and the runner at the same time, then `up -d`.
- `GEMINI_API_KEY`: create the new key, update `deploy/.env`, `up -d worker api`, then delete the old key.
- `POSTGRES_PASSWORD`: `ALTER USER oopai PASSWORD '...'` in `psql`, update both `POSTGRES_PASSWORD` and
  `DATABASE_URL`, then `up -d`.

## Known limitations

- A timed-out synchronous Gemini call keeps running in the background until Google's connection timeout and may
  still be billed (at most 3 attempts x the number of models per exam).
- The per-account login limit (100 failed attempts per hour from all networks) can be used to lock a student out
  for up to an hour by someone who knows their email.
- The two dnspython advisories are accepted on Python 3.10 (not reachable; see README). Moving the image to Python
  3.11+ removes them.
