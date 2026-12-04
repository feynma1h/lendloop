#!/usr/bin/env bash
#
# Run the "Overdue reminders" workflow once, now, instead of waiting for 09:00.
#
#   ./n8n/scripts/run-overdue.sh
#
# `n8n execute` starts a second n8n process inside the container, so:
#   - it gets its own task-broker port (the server already owns 5679), and
#   - the HMAC secrets are dropped from its environment first, exactly as the
#     server's entrypoint does; it reads them from the credential store.
# Exit code is non-zero if the execution failed (e.g. a reminder bounced).

set -euo pipefail
cd "$(dirname "$0")/../.."

docker compose exec -T -e N8N_RUNNERS_BROKER_PORT=5680 n8n sh -c '
  unset LENDLOOP_WEBHOOK_SIGNING_SECRET LENDLOOP_CALLBACK_SIGNING_SECRET
  n8n execute --id=LendLoopOverdue1 --rawOutput
' 2>/dev/null | node -e '
  let raw = "";
  process.stdin.on("data", (chunk) => (raw += chunk)).on("end", () => {
    // --rawOutput prints the execution as pretty JSON; on failure n8n wraps it
    // in log lines. The document is everything from the first bare "{" line
    // to the first bare "}" line.
    const match = raw.match(/^\{$[\s\S]*?^\}$/m);
    let run;
    try { run = JSON.parse(match[0]); } catch { console.log(raw); process.exit(1); }
    const runData = run.data?.resultData?.runData ?? {};
    const count = (name, output = 0) =>
      (runData[name] ?? []).reduce((sum, r) => sum + (r.data?.main?.[output]?.length ?? 0), 0);
    console.log(`status:            ${run.status}`);
    console.log(`overdue loans:     ${count("One item per loan")}`);
    console.log(`reminders sent:    ${count("Record sent")}`);
    console.log(`reminders failed:  ${count("Record failed")}`);
    console.log(`already handled:   ${count("Already handled")}`);
    const error = run.data?.resultData?.error?.message;
    if (error) console.log(`error:             ${error}`);
    process.exit(run.status === "success" ? 0 : 1);
  });
'
