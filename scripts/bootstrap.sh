#!/usr/bin/env bash
# Prepare a fresh worktree (spec §5.3): .env files, deps, demo image + vendor.
set -euo pipefail
cd "$(dirname "$0")/.."

[ -f .env ] || cp .env.example .env

pnpm install

docker compose build demo

if [ -f demo/livewire-v3/composer.json ]; then
  scripts/composer install
  if [ ! -f demo/livewire-v3/.env ] && [ -f demo/livewire-v3/.env.example ]; then
    cp demo/livewire-v3/.env.example demo/livewire-v3/.env
    scripts/php artisan key:generate
  fi
  # SQLite + database-backed sessions/cache: the db file is gitignored, so a
  # fresh worktree has none — create it and migrate (idempotent).
  [ -f demo/livewire-v3/database/database.sqlite ] || touch demo/livewire-v3/database/database.sqlite
  scripts/php artisan migrate --force
fi

echo "bootstrap done — 'pnpm dev' + 'scripts/demo up' to start"
