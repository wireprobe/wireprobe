#!/usr/bin/env bash
# Prepare a fresh worktree (spec §5.3): .env files, deps, demo image + vendor.
set -euo pipefail
cd "$(dirname "$0")/.."

[ -f .env ] || cp .env.example .env

pnpm install

docker compose build demo-v3 demo-v4

for target in v3 v4; do
  app_dir="demo/livewire-${target}"
  if [ ! -f "${app_dir}/composer.json" ]; then
    continue
  fi

  scripts/composer "$target" install
  if [ ! -f "${app_dir}/.env" ] && [ -f "${app_dir}/.env.example" ]; then
    cp "${app_dir}/.env.example" "${app_dir}/.env"
    scripts/php "$target" artisan key:generate
  fi
  # SQLite + database-backed sessions/cache: the db file is gitignored, so a
  # fresh worktree has none — create it and migrate (idempotent).
  [ -f "${app_dir}/database/database.sqlite" ] || touch "${app_dir}/database/database.sqlite"
  scripts/php "$target" artisan migrate --force
done

echo "bootstrap done — 'pnpm dev' + 'scripts/demo up' to start"
