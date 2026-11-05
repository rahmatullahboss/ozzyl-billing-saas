#!/usr/bin/env bash
# One-shop MVP pilot bootstrapping on the chosen secure host.
# Database is isolated. Host port 8788 remains bound to loopback.
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
if [[ ! -f .env.pilot ]]; then
  echo 'Missing .env.pilot: copy pilot.env.template, fill dedicated secrets and a real HTTPS domain' >&2
  exit 1
fi
chmod 600 .env.pilot
dc=(docker compose --env-file .env.pilot -f compose.pilot.yml)
echo 'Building Billing-only pilot image locally...'
"${dc[@]}" build app
echo 'Starting separate pilot database...'
"${dc[@]}" up -d postgres
echo 'Applying versioned migration...'
"${dc[@]}" --profile setup run --rm migrate
echo 'Starting app bound to loopback only...'
"${dc[@]}" up -d app
echo 'Checking database and API readiness...'
for n in {1..20}; do
  if curl --fail --silent --show-error http://127.0.0.1:8788/api/ready 2>/dev/null; then
    echo
    echo 'Local pilot service is ready; configure/test HTTPS and store printer before customer use.'
    exit 0
  fi
  sleep 1
done
echo 'Pilot app did not become ready. Review docker compose logs without disclosing secrets.' >&2
exit 1
