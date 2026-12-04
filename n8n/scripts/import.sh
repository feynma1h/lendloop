#!/usr/bin/env bash
#
# Provision the running n8n container: credentials, workflows, publish.
#
#   docker compose up -d && ./n8n/scripts/import.sh
#
# Idempotent: every credential and workflow has a fixed id, so re-running
# updates in place. Re-run it after editing a workflow file or rotating a
# secret in .env.n8n (after `docker compose up -d` has picked the new value up).
#
# Everything goes through the n8n CLI inside the container; no n8n account
# or API key is needed.

set -euo pipefail

cd "$(dirname "$0")/../.."

# Import order matters only for readability; ids wire the references up.
WORKFLOW_IDS=(
  LendLoopConvexRq # LendLoop – Signed Convex request (sub-workflow)
  LendLoopErrors01 # LendLoop – Error handler
  LendLoopNotify01 # LendLoop – Request notification
  LendLoopOverdue1 # LendLoop – Overdue reminders
)
STAGING=/tmp/lendloop-import

n8n_exec() { docker compose exec -T n8n "$@"; }

wait_for_n8n() {
  printf 'Waiting for n8n'
  for _ in $(seq 1 60); do
    if n8n_exec wget -qO- http://127.0.0.1:5678/healthz >/dev/null 2>&1; then
      echo ' ready.'
      return 0
    fi
    printf '.'
    sleep 2
  done
  echo
  echo 'n8n did not become healthy. Check: docker compose logs n8n' >&2
  exit 1
}

wait_for_n8n

echo '==> Copying credentials template and workflows into the container'
# Streamed as a tar instead of bind-mounted or `docker cp`-ed: it needs no
# Docker file-sharing permission for this folder, and the files arrive owned
# by the container user so they can be cleaned up afterwards.
n8n_exec sh -c "rm -rf $STAGING && mkdir -p $STAGING"
COPYFILE_DISABLE=1 tar -C n8n -cf - credentials workflows | n8n_exec tar -xf - -C "$STAGING"

echo '==> Importing credentials'
# The SMTP credential is a committed, non-secret template (Mailpit needs no
# password). The two HMAC secrets are read from the container environment
# *inside* the container and written to a 0600 temp file that is deleted
# straight after the import; n8n stores them encrypted with its instance key.
# They are never echoed, passed as arguments, or written to the repo.
n8n_exec sh -eu -c '
  umask 077
  tmp=$(mktemp /tmp/lendloop-credentials.XXXXXX)
  trap "rm -f \"$tmp\"" EXIT
  node -e "
    const need = (name) => {
      const value = process.env[name];
      if (!value || value.length < 32) {
        console.error(name + \" is missing or shorter than 32 characters. Set it in .env.n8n and run: docker compose up -d\");
        process.exit(1);
      }
      return value;
    };
    const hmac = (id, name, envName) => ({ id, name, type: \"crypto\", data: { hmacSecret: need(envName) } });
    process.stdout.write(JSON.stringify([
      hmac(\"LendLoopHmacIn01\", \"LendLoop webhook signing secret (Convex -> n8n)\", \"LENDLOOP_WEBHOOK_SIGNING_SECRET\"),
      hmac(\"LendLoopHmacOut1\", \"LendLoop callback signing secret (n8n -> Convex)\", \"LENDLOOP_CALLBACK_SIGNING_SECRET\"),
    ]));
  " > "$tmp"
  n8n import:credentials --input="$tmp"
  n8n import:credentials --input='"$STAGING"'/credentials/mailpit-smtp.json
'

echo '==> Importing workflows'
n8n_exec n8n import:workflow --separate --input="$STAGING/workflows"

echo '==> Publishing workflows'
for id in "${WORKFLOW_IDS[@]}"; do
  n8n_exec n8n publish:workflow --id="$id"
done
n8n_exec rm -rf "$STAGING"

# No restart needed: n8n 3.x notices the publish and registers the webhook and
# the schedule by itself within a few seconds. Wait until the webhook answers
# (an unsigned request must be rejected with 401, which also proves the
# signature check is live).
printf 'Waiting for the webhook to be registered'
for _ in $(seq 1 30); do
  # wget exits non-zero on a 401; the status line is what we are after.
  code=$(n8n_exec wget -S -qO /dev/null --post-data='{}' http://127.0.0.1:5678/webhook/lendloop/loan-events 2>&1 | awk '/^ *HTTP\//{print $2; exit}' || true)
  if [ "$code" = "401" ]; then
    echo ' ok (unsigned request -> 401).'
    break
  fi
  printf '.'
  sleep 2
done
if [ "${code:-}" != "401" ]; then
  echo
  echo "Webhook did not answer 401 to an unsigned request (got: ${code:-nothing})." >&2
  echo 'Check: docker compose logs n8n' >&2
  exit 1
fi

echo '==> Active workflows'
n8n_exec n8n list:workflow --active=true
echo
echo 'Done. Webhook: POST http://localhost:5678/webhook/lendloop/loan-events'
echo '      Mailpit: http://localhost:8025'
