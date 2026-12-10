#!/usr/bin/env bash
# Deploys a tag (or any git ref) on the VPS: checkout, install, build, (re)start with PM2, health check.
# Run from the checkout on the server:   bash scripts/deploy.sh v1.2.3
# The root .env must already exist there (see .env.example).
set -euo pipefail

REF="${1:?usage: deploy.sh <tag-or-ref>}"
cd "$(dirname "$0")/.."

if [ ! -f .env ]; then
  echo "No .env at $(pwd): copy .env.example to .env and fill it in first." >&2
  exit 1
fi

echo "==> Fetching $REF"
git fetch --tags --force --prune origin
git checkout --force --detach "$REF"

echo "==> Installing dependencies"
pnpm install --frozen-lockfile

echo "==> Building the web app"
pnpm build

echo "==> Starting / reloading with PM2"
pm2 startOrReload ecosystem.config.cjs --update-env
pm2 save

echo "==> Health check"
URL="$(node -e 'console.log(require("./scripts/read-env.cjs").readEnv().PUBLIC_URL || "")')"
for attempt in 1 2 3 4 5 6; do
  sleep 5
  code="$(curl -s -o /dev/null -m 10 -w '%{http_code}' "$URL/login" || true)"
  if [ "$code" = "200" ] || [ "$code" = "307" ]; then
    echo "==> Deployed $REF ($(git rev-parse --short HEAD)); $URL answers $code"
    exit 0
  fi
done
echo "The app did not answer at $URL/login (last status: ${code:-none}). Check: pm2 logs bookly" >&2
exit 1
