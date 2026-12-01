#!/usr/bin/env bash
# Restore the production database from a dump: deploy/restore.sh deploy/backups/oopai-<stamp>.dump
# Stops the API and workers, replaces the database, runs migrations (for a dump from an older version), restarts.
set -euo pipefail
cd "$(dirname "$0")"
dump=$(realpath "$1")
COMPOSE=(docker compose -f docker-compose.prod.yml --env-file .env)
# Read the database settings from the running container rather than sourcing .env (its values are not shell syntax).
POSTGRES_USER=$("${COMPOSE[@]}" exec -T db printenv POSTGRES_USER </dev/null)
POSTGRES_DB=$("${COMPOSE[@]}" exec -T db printenv POSTGRES_DB </dev/null)

if [[ -f "$dump.sha256" ]]; then (cd "$(dirname "$dump")" && sha256sum -c "$(basename "$dump").sha256"); fi
read -r -p "This replaces database '$POSTGRES_DB' with $dump. Type the database name to continue: " answer || answer=""
[[ "$answer" == "$POSTGRES_DB" ]] || { echo "Aborted."; exit 1; }

"${COMPOSE[@]}" stop caddy api worker
"${COMPOSE[@]}" exec -T db dropdb -U "$POSTGRES_USER" --force "$POSTGRES_DB"
"${COMPOSE[@]}" exec -T db createdb -U "$POSTGRES_USER" "$POSTGRES_DB"
"${COMPOSE[@]}" exec -T db pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --no-owner --exit-on-error < "$dump"
"${COMPOSE[@]}" up -d
echo "Restored $dump. Run deploy/smoke_test.py against the site before reopening it to students."
