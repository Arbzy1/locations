#!/usr/bin/env bash
# Starts the throwaway database, applies every migration and lets locations_app log in.
# Prints the environment to use; in GitHub Actions it is exported to the later steps.
set -euo pipefail
cd "$(dirname "$0")"
# Git Bash on Windows would turn "/CN=..." into a file path.
export MSYS_NO_PATHCONV=1

# A fresh certificate authority per run. Its key is deleted as soon as it has signed.
mkdir -p .certs
if [ ! -f .certs/ca.crt ]; then
  openssl req -x509 -newkey rsa:2048 -nodes -days 30 -subj "/CN=locations ci-db" \
    -addext "basicConstraints=critical,CA:TRUE" -keyout .certs/ca.key -out .certs/ca.crt 2>/dev/null
  openssl req -newkey rsa:2048 -nodes -subj "/CN=localtest.me" \
    -keyout .certs/server.key -out .certs/server.csr 2>/dev/null
  printf "subjectAltName=DNS:api.localtest.me,DNS:db.localtest.me\n" > .certs/san.ext
  openssl x509 -req -days 30 -in .certs/server.csr -CA .certs/ca.crt -CAkey .certs/ca.key \
    -CAcreateserial -extfile .certs/san.ext -out .certs/server.crt 2>/dev/null
  rm -f .certs/ca.key .certs/server.csr .certs/san.ext
  chmod 644 .certs/server.key
fi

docker compose pull -q
docker compose up -d --wait postgres
docker compose up -d neon-proxy tls

# On Windows, Node needs C:/... rather than /c/...
export NODE_EXTRA_CA_CERTS="$(pwd -W 2>/dev/null || pwd)/.certs/ca.crt"
OWNER_URL="postgres://postgres:ci-only-password@db.localtest.me/main"
APP_URL="postgres://locations_app:ci-only-password@db.localtest.me/main"

ready=""
for _ in $(seq 1 30); do
  if curl -sf --cacert "$NODE_EXTRA_CA_CERTS" -H "Neon-Connection-String: $OWNER_URL" \
    -d '{"query":"select 1","params":[]}' https://api.localtest.me/sql > /dev/null; then
    ready=1
    break
  fi
  sleep 1
done
if [ -z "$ready" ]; then
  echo "The database proxy did not come up." >&2
  docker compose logs --tail 50 neon-proxy tls >&2
  exit 1
fi

(cd ../.. && DATABASE_URL="$OWNER_URL" npm run migrate -w @locations/db)

# The Worker connects as the role that cannot bypass row-level security, as in production.
docker compose exec -T postgres psql -q -U postgres -d main -v ON_ERROR_STOP=1 \
  -c "ALTER ROLE locations_app PASSWORD 'ci-only-password'"

vars="NODE_EXTRA_CA_CERTS=$NODE_EXTRA_CA_CERTS
CI_DB_OWNER_URL=$OWNER_URL
CI_DB_APP_URL=$APP_URL"
if [ -n "${GITHUB_ENV:-}" ]; then echo "$vars" >> "$GITHUB_ENV"; fi
echo "$vars"
