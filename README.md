# OOP-AI

AI-powered Object-Oriented Concepts examination and learning mobile application.

LEARN • PRACTICE • EXCEL

## Repository layout

| Path | What it is |
| --- | --- |
| `backend/` | FastAPI + SQLAlchemy + Alembic API (Python 3.10+) |
| `mobile/` | Expo / React Native / TypeScript app using Expo Router |
| `docker-compose.yml` | Local PostgreSQL 16 |

## Status

Milestone 1 (foundation + authentication) is implemented:

- Register, sign in with email or student ID, sign out, refresh, `me`, forgot/reset password.
- Argon2 password hashing, short-lived JWT access tokens, rotating hashed refresh tokens with reuse detection,
  revocation on logout, single-use expiring reset tokens, rate limiting on auth routes.
- Mobile sign-in, sign-up, forgot-password and reset-password screens using the Coffee & Paper design tokens
  (`mobile/src/theme/tokens.ts`) and reusable components (`mobile/src/components/`).
- The signed-in home screen is a placeholder until the dashboard design is provided.

Milestone 2 (backend only so far) adds the OOC topic library:

- `topic_categories` → `topic_groups` (chapters) → `topics`, plus `topic_prerequisites`, with stable slugs,
  ordering and active flags. The 12-category, 179-topic syllabus is seeded with `python -m app.seed` (idempotent;
  existing rows and admin edits are never overwritten).
- Student API (signed in): `GET /api/topics` (active tree), `GET /api/topics/categories`,
  `GET /api/topics/search?q=`, `GET /api/topics/{id}`, `POST /api/topics/selection` (expands selected
  categories/chapters/topics into a de-duplicated topic list with per-category counts).
- Admin API (`/api/admin/topics/...`): full tree incl. inactive, create/edit/move/deactivate categories, chapters
  and topics, reorder, set prerequisites (self and circular dependencies rejected), and re-seed.
- The topic-selection screen is not built yet; it waits for the design reference.

Milestone 3 (backend only so far) adds AI exam generation:

- Preset templates (`exam_templates`, seeded: Quick Quiz, Theory Test, Code Analysis Drill, Code Writing Lab,
  Midterm, Final) and fully custom formats. Question types: `mcq`, `theory`, `code_analysis` (long Java code
  analysis) and `code_writing`. Difficulty is easy, medium, hard or mixed (default mix 30/50/20, customizable).
- Student API (signed in): `GET /api/exams/templates`, `POST /api/exams` (preset + optional overrides, or custom
  `sections` + `duration_minutes`; topics use the same category/chapter/topic selection as
  `/api/topics/selection`), `GET /api/exams`, `GET /api/exams/{id}`, `POST /api/exams/{id}/retry`,
  `DELETE /api/exams/{id}`. Generation runs in the background; poll the exam until `status` is `ready` or `failed`.
  Send an optional `Idempotency-Key` header (1–100 chars) on `POST /api/exams`: repeating it returns the same
  exam instead of creating and paying for another one (double taps, network retries); reusing a key with a
  different request body returns 409.
- Taking an exam (`/api/exams/{id}/sitting`): `GET /api/exams/{id}` shows instructions, but questions only after
  `POST .../sitting` starts the timer (starting again returns the same sitting, so a reconnect or second device
  resumes it). The deadline is fixed by the server at start (`duration_minutes`); `GET .../sitting` returns the
  questions, saved answers, `server_time` and `remaining_seconds`. `PUT .../sitting/responses` autosaves answers
  (`{"choice": 0-3}` for MCQ, `{"text"}` for theory and code analysis, `{"code"}` for code writing) and review
  flags; each save carries a per-question `seq` that must grow, so delayed older saves are ignored.
  `POST .../sitting/submit` submits once (repeats return the same submission). Saves are accepted up to
  `EXAM_SUBMIT_GRACE_SECONDS` after the deadline; after that the sitting is submitted automatically with the saved
  answers (on the next request, or by the background sweep). Limited by `EXAM_SAVE_RATE_LIMIT` per student.
- Marking and results (`/api/exams/{id}/result`): a submitted sitting is marked automatically. MCQs are marked
  exactly against the answer key; unanswered questions score 0 without an AI call; theory, code-analysis and
  code-writing answers are marked by the AI provider against the stored reference answer and rubric (each criterion
  0 to its marks in 0.5 steps, checked before storing; invalid replies are retried with feedback, up to
  `AI_MAX_ATTEMPTS`). Student answers are sent as JSON data and the marking instructions tell the model to ignore
  instructions inside them. `GET .../result` returns `marking_status` (`pending`, `marking`, `marked`, `failed`);
  once `marked` it adds the score, per-question marks, criterion comments, feedback, answer keys and explanations,
  and breakdowns by topic, question type and difficulty. Answer keys are never returned before marking.
  `POST .../result/retry` re-queues a failed marking. Marking runs in the worker (`worker` mode, ahead of new
  generations) or as an API background task (`api` mode), with the same atomic claim, heartbeat lease, recovery and
  `GENERATION_MAX_RUNS` cap as generation. With the Java sandbox enabled, code-writing answers are compiled and
  run before marking and the real result (compile errors, output, crashes, timeouts) is given to the marker and
  returned as `execution` in the result; code-analysis programs are run and their real output is given to the marker.
  If the sandbox is unavailable, marking continues from reading the code only.
- Java sandbox (`SANDBOX_MODE`): each program runs in a throwaway `SANDBOX_IMAGE` container with no network, a
  read-only root filesystem (only a 64 MB `/tmp`), all capabilities dropped, `no-new-privileges`, user `nobody`, and
  `SANDBOX_MEMORY_MB` (no swap), `SANDBOX_CPUS`, `SANDBOX_PIDS`, file-size, open-file, `SANDBOX_COMPILE_SECONDS`,
  `SANDBOX_RUN_SECONDS` and `SANDBOX_MAX_OUTPUT_BYTES` limits; at most `SANDBOX_MAX_CONCURRENT` at once per process.
  `docker` runs containers on the same host (it needs the Docker daemon, which is root-equivalent, so prefer
  `remote` in production). `remote` sends code to the runner service, run on a separate Docker host with
  `SANDBOX_MODE=docker uvicorn app.sandbox.server:app --port 8100`; API and workers set `SANDBOX_URL` and the same
  `SANDBOX_TOKEN` (at least 32 characters in production). Keep the runner on a private network. `disabled` (the
  default) runs nothing. `POST /api/exams/{id}/sitting/run` (`question_id`, `code`, optional `stdin`) lets a
  student run a code-writing answer during their own in-progress exam; nothing is saved, and it is limited by
  `SANDBOX_RUN_RATE_LIMIT` per student.
- Generation queue (`GENERATION_EXECUTION`): with `worker` (required in production) the API only stores the exam as
  `pending`, and separate `python -m app.worker` processes claim pending exams from the database (oldest first,
  `FOR UPDATE SKIP LOCKED` on PostgreSQL), up to `GENERATION_WORKERS` at once each; SIGTERM lets running generations
  finish for `WORKER_SHUTDOWN_GRACE_SECONDS`. With `api` (the development default) the API process generates in
  the background itself.
- Reliability: the workers (or, in `api` mode, every API process) run a recovery sweep (on start and every
  `GENERATION_RECOVERY_INTERVAL_SECONDS`) that resumes exams a crash, restart or deploy left `pending` or
  `generating` with an expired heartbeat. Claiming is atomic, so several workers never generate one exam twice; after
  `GENERATION_MAX_RUNS` interrupted runs the exam is failed and the student can retry. The heartbeat lease is at
  least `AI_TIMEOUT_SECONDS` x (primary + fallback Gemini models) + retry backoff + 60 s, so a slow but healthy
  run is never taken over. Each Gemini call has a hard wall-clock limit of `AI_TIMEOUT_SECONDS` (and one request,
  fallbacks included, at most that x the number of models); a reply arriving later is discarded and the attempt
  counts as a retryable timeout.
- Daily limit (`EXAM_DAILY_LIMIT`): creations and retries count while generating and once ready, including after
  the exam is deleted; generations that end `failed` stop counting.
- Rate limits are stored in the database (`rate_limit_buckets`), so all workers and servers share them, and are
  counted on the request's own database connection. Auth has a generous per-IP limit (`AUTH_IP_RATE_LIMIT`) so a
  campus network shared by many students is not locked out. Logins count only failed attempts, per account (email
  and student ID are the same account): `AUTH_RATE_LIMIT` per account and client IP, so an attacker elsewhere
  cannot lock a student out, and `AUTH_ACCOUNT_RATE_LIMIT` per account across all IPs against distributed
  guessing. Requests rejected by a limit are not counted, so a correct password always frees its attempt again.
  Exam creation and retry are limited per student. Limits need at least 1 request and a period of at
  least 1 (e.g. `10/minute`, `5 per 2 hours`); anything else stops the server at startup.
- Admin API: `GET/POST/PATCH /api/admin/exam-templates`, `GET /api/admin/exams`, `GET /api/admin/exams/{id}`
  (includes answers, marking guides and the log of AI attempts), `GET /api/admin/exams/{id}/result` (the student's
  answers and marks with the re-marking history) and `PATCH /api/admin/exams/{id}/marks/{question_id}` (re-mark one
  answered question of a marked exam: `criteria` per rubric criterion, or `awarded` for an MCQ, each 0 to its maximum
  in steps of 0.5, plus a required `reason`; the score, results, history and analytics follow, and every change is
  kept with the admin, old and new marks). Users: `GET /api/admin/users` (search `q` over
  email, name and student ID; filter `role`, `is_active`; paged), `GET /api/admin/users/{id}` (with exam counts and
  average score) and `PATCH /api/admin/users/{id}` (`role`, `is_active`; blocking signs the user out everywhere at
  once; administrators cannot demote or block themselves). `GET /api/admin/stats`: counts of users, exams,
  sittings, marking states and AI calls in the last 24 hours.
- Progress (`/api/me/...`): `results` lists submitted exams newest first with marking status and score;
  `mistakes` lists every question of a marked exam that lost marks, with the student's answer, feedback, answer
  key and explanation (filter by `topic_id`, `category_id`, `question_type`, `difficulty`; paged); `analytics`
  gives the average and best percentage, a trend of the last 20 marked exams, breakdowns by category, chapter,
  topic, question type and difficulty (weakest first) and the 5 weakest topics. Only marked exams count, and
  scores are never shown before marking.
- The server plans every question slot (type, difficulty, marks, topic) from the selected topics only; the AI
  fills the slots in a fixed JSON schema. Output is validated (slot/topic/count, rubric marks, 4 distinct MCQ
  options, Java code, no duplicates); invalid output and transient provider errors are retried
  (`AI_MAX_ATTEMPTS`), then the exam is marked `failed` with a safe message. Questions are stored only when the
  whole exam is valid. Answers and marking guides live in `exam_question_keys` and never appear in student
  responses.
- `AI_PROVIDER=fake` (default outside production) uses a built-in offline generator; set `AI_PROVIDER=gemini`
  and `GEMINI_API_KEY` in `backend/.env` for real generation.
- The exam configuration and exam screens are not built yet; they wait for the design reference.

The exam-taking screens, results screens and production deployment artifacts are still to come.

## Prerequisites

- Python 3.10+
- Node.js 20+ (22 LTS recommended)
- Docker (for PostgreSQL), or a local PostgreSQL 16

## Backend

```bash
docker compose up -d db

cd backend
python -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt
cp .env.example .env
# Set JWT_SECRET_KEY in .env:
python -c "import secrets; print(secrets.token_urlsafe(64))"

alembic upgrade head
python -m app.seed          # load the OOC topic library
uvicorn app.main:app --reload --port 8000
```

Development with a separate worker (as in production): set `GENERATION_EXECUTION=worker` and also run
`python -m app.worker`.

Production: `uvicorn app.main:app --workers 4 --proxy-headers --forwarded-allow-ips=<reverse proxy IP>` plus at
least one `python -m app.worker` process (more for throughput, on any host) with `GENERATION_EXECUTION=worker`, against
PostgreSQL (`--proxy-headers` makes the per-IP limit see the real client address; without it every request appears to
come from the proxy). Run `alembic upgrade head` before starting the new version.

API docs: http://localhost:8000/api/docs (off in production unless `API_DOCS_ENABLED=true`)

Deployment: `deploy/docker-compose.prod.yml` runs PostgreSQL, a one-shot migrate/seed job, the API, workers, the
Java sandbox runner and Caddy (HTTPS, the only published service). Backups (`deploy/backup.sh`), restore
(`deploy/restore.sh`), smoke tests (`deploy/smoke_test.py`), releases, rollback and incident steps are in
[docs/RUNBOOK.md](docs/RUNBOOK.md).

### Operations

- `GET /api/health`: liveness. Answers as long as the process serves requests and touches nothing else, so a
  database outage does not get healthy API processes restarted.
- `GET /api/ready`: readiness. 200 only when the database answers and its schema is at the migration head this
  code expects; otherwise 503 with `checks` (`database`, `migrations`: `ok`, `outdated`, `missing`, `error`).
  Route traffic only to ready instances.
- Every response carries `X-Request-ID` (taken from the caller or proxy when it is 1-64 letters, digits, `.`, `_`
  or `-`; generated otherwise) and is logged with it. Logs are one JSON object per line on stdout
  (`LOG_FORMAT=json`, or `text` for a terminal; `LOG_LEVEL`). Access logs record method, path without the query
  string, status, duration and client IP, never bodies, headers or tokens.
- Security headers on every response: `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`,
  `Referrer-Policy: no-referrer`, `Cross-Origin-Opener-Policy`, `Permissions-Policy`,
  `Content-Security-Policy: default-src 'none'` (not on the docs page) and `Cache-Control: no-store`; in
  production also `Strict-Transport-Security`. Serve production only over HTTPS.
- CI (`.github/workflows/ci.yml`) runs on every pull request: Ruff, `pip-audit`, migrations up/down/up plus
  `alembic check`, the backend suite on SQLite and PostgreSQL (with the Docker sandbox tests), and mobile lint,
  type check and `npm audit --audit-level=high`. It also builds both deployment images and validates the production
  Compose file and scripts.

In development without SMTP settings, password reset emails (link + reset code) are printed to the server console.

### Backend tests and lint

```bash
cd backend
pytest                      # uses SQLite by default
TEST_DATABASE_URL=postgresql+psycopg://oopai:oopai@localhost:5432/oopai_test pytest   # against PostgreSQL
ruff check . && ruff format --check .
pip-audit -r requirements.txt --ignore-vuln CVE-2026-114605 --ignore-vuln CVE-2026-128089
```

The two ignored dnspython advisories have no fixed release for Python 3.10 (2.9.x needs 3.11+). dnspython comes
in through `email-validator`, and its vulnerable DNS-message and zone-file parsing is never reached: email
addresses are validated without DNS deliverability checks. Drop the ignores when the runtime moves to Python 3.11+.

### Migrations

```bash
alembic revision --autogenerate -m "describe change"
alembic upgrade head
```

## Mobile

```bash
cd mobile
npm install
cp .env.example .env        # EXPO_PUBLIC_API_URL, use your LAN IP on a physical device
npx expo start              # press w for web, or scan the QR code with a development build / Expo Go
```

Checks:

```bash
npm run typecheck
npm run lint
npx expo-doctor
```

## Security notes

- Secrets (JWT key, SMTP, `GEMINI_API_KEY`) live only in `backend/.env`; never in the mobile app. The AI key is
  never stored in the database, logged or sent to clients.
- `EXPO_PUBLIC_*` variables are bundled into the app and must not contain secrets.
- Refresh tokens are stored in Expo SecureStore on native (localStorage on web).
