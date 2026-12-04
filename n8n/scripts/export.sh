#!/usr/bin/env bash
#
# Write the workflows in the running n8n back to n8n/workflows/, so that an
# edit made in the editor can be reviewed and committed.
#
#   ./n8n/scripts/export.sh
#
# The files are what `n8n export:workflow` prints, with two mechanical changes
# so that `import:workflow --separate` accepts them and diffs stay quiet:
#   - one workflow object per file (the CLI wraps a single export in an array)
#   - the `shared` block is dropped (it only names this instance's project)
# Credentials are referenced by id and name only; no secret is ever exported.

set -euo pipefail
cd "$(dirname "$0")/../.."

WORKFLOW_IDS=(LendLoopConvexRq LendLoopErrors01 LendLoopNotify01 LendLoopOverdue1)

for id in "${WORKFLOW_IDS[@]}"; do
  docker compose exec -T n8n sh -eu -c '
    tmp=$(mktemp /tmp/lendloop-export.XXXXXX)
    trap "rm -f \"$tmp\"" EXIT
    n8n export:workflow --id="$1" --pretty --output="$tmp" >/dev/null
    node -e "
      const [workflow] = JSON.parse(require(\"fs\").readFileSync(process.argv[1], \"utf8\"));
      delete workflow.shared;
      process.stdout.write(JSON.stringify(workflow, null, 2) + \"\n\");
    " "$tmp"
  ' sh "$id" > "n8n/workflows/$id.json.tmp"
  mv "n8n/workflows/$id.json.tmp" "n8n/workflows/$id.json"
  echo "exported n8n/workflows/$id.json"
done
