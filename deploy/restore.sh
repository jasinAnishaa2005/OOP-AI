#!/usr/bin/env bash
# Restore the production database from a dump: deploy/restore.sh deploy/backups/oopai-<stamp>.dump
# Stops the API and workers, replaces the database, runs migrations (for a dump from an older version), restarts.
set -euo pipefail
# Resolve the dump before changing directory, so a path relative to where the command was run works.
dump=$(realpath "${1:?usage: deploy/restore.sh <dump>}")
[[ -s "$dump" ]] || { echo "Dump $dump is missing or empty."; exit 1; }
cd "$(dirname "$0")"
COMPOSE=(docker compose -f docker-compose.prod.yml --env-file .env)
# Read the database settings from the running container rather than sourcing .env (its values are not shell syntax).
POSTGRES_USER=$("${COMPOSE[@]}" exec -T db printenv POSTGRES_USER </dev/null)
POSTGRES_DB=$("${COMPOSE[@]}" exec -T db printenv POSTGRES_DB </dev/null)
# The cutover renames from template1 with the names in double quotes, so it can't be a maintenance database or contain '"'.
[[ -n "$POSTGRES_DB" && "$POSTGRES_DB" != *'"'* && "$POSTGRES_DB" != postgres && "$POSTGRES_DB" != template1 ]] ||
  { echo "POSTGRES_DB '$POSTGRES_DB' must not be postgres or template1 or contain a double quote."; exit 1; }

if [[ -f "$dump.sha256" ]]; then (cd "$(dirname "$dump")" && sha256sum -c "$(basename "$dump").sha256"); fi
read -r -p "This replaces database '$POSTGRES_DB' with $dump. Type the database name to continue: " answer || answer=""
[[ "$answer" == "$POSTGRES_DB" ]] || { echo "Aborted."; exit 1; }

# Restore into a separate database first: the live one is only replaced once the dump has fully restored.
incoming="${POSTGRES_DB}_incoming"
"${COMPOSE[@]}" exec -T db dropdb -U "$POSTGRES_USER" --if-exists "$incoming" </dev/null
"${COMPOSE[@]}" exec -T db createdb -U "$POSTGRES_USER" "$incoming" </dev/null
if ! "${COMPOSE[@]}" exec -T db pg_restore -U "$POSTGRES_USER" -d "$incoming" --no-owner --exit-on-error < "$dump"; then
  "${COMPOSE[@]}" exec -T db dropdb -U "$POSTGRES_USER" --if-exists "$incoming" </dev/null
  echo "The dump could not be restored; the live database was not touched."
  exit 1
fi

"${COMPOSE[@]}" stop caddy api worker
"${COMPOSE[@]}" exec -T db dropdb -U "$POSTGRES_USER" --force "$POSTGRES_DB" </dev/null
"${COMPOSE[@]}" exec -T db psql -U "$POSTGRES_USER" -d template1 -v ON_ERROR_STOP=1 \
  -c "ALTER DATABASE \"$incoming\" RENAME TO \"$POSTGRES_DB\"" </dev/null
"${COMPOSE[@]}" up -d
echo "Restored $dump. Run deploy/smoke_test.py against the site before reopening it to students."
