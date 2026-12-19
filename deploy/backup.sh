#!/usr/bin/env bash
# Back up the production database: deploy/backup.sh [--verify]
# Writes a compressed custom-format dump to $BACKUP_DIR (default deploy/backups) and deletes dumps older than
# $BACKUP_RETENTION_DAYS (default 14). --verify also restores the new dump into a scratch database and checks it.
# Schedule it (e.g. cron: 15 2 * * * /srv/oop-ai/deploy/backup.sh --verify) and copy the dumps off the host.
set -euo pipefail
cd "$(dirname "$0")"
COMPOSE=(docker compose -f docker-compose.prod.yml --env-file .env)
# Read the database settings from the running container rather than sourcing .env (its values are not shell syntax).
POSTGRES_USER=$("${COMPOSE[@]}" exec -T db printenv POSTGRES_USER </dev/null)
POSTGRES_DB=$("${COMPOSE[@]}" exec -T db printenv POSTGRES_DB </dev/null)
BACKUP_DIR=${BACKUP_DIR:-./backups}
RETENTION=${BACKUP_RETENTION_DAYS:-14}
mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"
stamp=$(date -u +%Y%m%dT%H%M%SZ)
file="$BACKUP_DIR/oopai-$stamp.dump"

"${COMPOSE[@]}" exec -T db pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc --no-owner > "$file.partial"
mv "$file.partial" "$file"
chmod 600 "$file"
(cd "$BACKUP_DIR" && sha256sum "$(basename "$file")" > "$(basename "$file").sha256")
echo "Backup written: $file ($(du -h "$file" | cut -f1))"

if [[ "${1:-}" == "--verify" ]]; then
  check=oopai_restore_check
  "${COMPOSE[@]}" exec -T db dropdb -U "$POSTGRES_USER" --if-exists "$check"
  "${COMPOSE[@]}" exec -T db createdb -U "$POSTGRES_USER" "$check"
  "${COMPOSE[@]}" exec -T db pg_restore -U "$POSTGRES_USER" -d "$check" --no-owner --exit-on-error < "$file"
  counts=$("${COMPOSE[@]}" exec -T db psql -U "$POSTGRES_USER" -d "$check" -tA -c \
    "SELECT (SELECT version_num FROM alembic_version) || ' users=' || (SELECT count(*) FROM users) || ' topics=' || (SELECT count(*) FROM topics) || ' exams=' || (SELECT count(*) FROM exams)")
  "${COMPOSE[@]}" exec -T db dropdb -U "$POSTGRES_USER" "$check"
  echo "Verified restore: $counts"
fi

find "$BACKUP_DIR" -name 'oopai-*.dump*' -mtime +"$RETENTION" -delete
