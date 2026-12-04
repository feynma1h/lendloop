# LendLoop automation (n8n)

n8n sends the emails. Convex stays the source of truth: it decides what
happened, who should hear about it and whether a message has already gone out.
n8n authenticates every request, sends, and reports back.

Verified against **n8n 3.4.4** (pinned in `docker-compose.yml`) and Mailpit 1.34.1.

## Setup

```bash
cp .env.n8n.example .env.n8n      # fill in the two secrets (openssl rand -hex 32)
docker compose up -d
./n8n/scripts/import.sh           # credentials + workflows, published
```

`import.sh` is idempotent (fixed ids, updates in place) and finishes by checking
that an unsigned request to the webhook is answered with 401. No n8n account,
API key or click in the editor is needed. Re-run it after editing a workflow
file, or after changing a secret in `.env.n8n` and `docker compose up -d`.

|                         |                                                                                           |
| ----------------------- | ----------------------------------------------------------------------------------------- |
| Webhook (Convex -> n8n) | `POST http://localhost:5678/webhook/lendloop/loan-events`                                 |
| Mailpit inbox           | http://localhost:8025                                                                     |
| n8n editor              | http://localhost:5678 (asks you to create a local owner account on first visit; optional) |

The matching Convex variables are `N8N_WEBHOOK_URL`, `N8N_WEBHOOK_SIGNING_SECRET`
(= `LENDLOOP_WEBHOOK_SIGNING_SECRET`) and `N8N_CALLBACK_SIGNING_SECRET`
(= `LENDLOOP_CALLBACK_SIGNING_SECRET`).

## Workflows

| File                    | Workflow                         | Trigger                                                         |
| ----------------------- | -------------------------------- | --------------------------------------------------------------- |
| `LendLoopNotify01.json` | LendLoop – Request notification  | Webhook `POST lendloop/loan-events`                             |
| `LendLoopOverdue1.json` | LendLoop – Overdue reminders     | Daily 09:00 UTC (+ manual trigger for on-demand runs)           |
| `LendLoopErrors01.json` | LendLoop – Error handler         | Error Trigger; set as `settings.errorWorkflow` of the two above |
| `LendLoopConvexRq.json` | LendLoop – Signed Convex request | Sub-workflow called by the other three                          |

### Request notification

```
Webhook -> Read raw body -> Compute expected signature (Crypto) -> Verify signature (Code)
  -> invalid: Respond 401, stop. Nothing else runs.
  -> valid:   Respond 200 -> Compose email -> Claim (Convex) -> proceed?
                 -> no:  stop (already sent, or being sent)
                 -> yes: Send email -> Record "sent"
                                   \-> on failure: Record "failed" -> fail the execution
```

- The HMAC is computed over the **raw request bytes** (`rawBody` option on the
  webhook), never over re-serialised JSON. The Code node checks the timestamp
  (±5 minutes), compares the signatures in constant time, then parses those same
  verified bytes and keeps only the fields the email needs, with length limits,
  newlines stripped and a basic email-shape check.
- A rejected request ends as a _successful_ execution that did nothing, so
  someone hammering the URL cannot trigger Convex calls, emails or a flood of
  error-workflow alerts. The response never says why it was rejected; the reason
  (`missing` / `stale` / `mismatch`) is in the execution log.
- 200 is returned before any outbound call, so Convex's 10-second timeout never
  depends on SMTP.
- Event types: `request.created`, `request.approved`, `request.declined`,
  `request.cancelled` (borrower withdrew a pending request), `loan.cancelled`
  (an approved loan that had not started was called off by either party; the
  recipient is the other one), `loan.returned`. The texts live in one table in
  the "Compose email" node.
- An authentic event with a type that is **not** in that table fails the
  execution on purpose ("Unknown loan event type ..."), which raises it through
  the error workflow instead of sending an empty email. Convex still gets its
  200, because retrying cannot fix a type n8n does not know.

### Overdue reminders

```
Schedule 09:00 / manual -> GET overdue loans (signed) -> one item per loan -> Compose
  -> For each loan:  Claim -> proceed? -> Send -> Record "sent" | Record "failed"  (back to loop)
  -> when done:      Keep failures -> Fail execution (only if there were any)
```

- Convex issues the idempotency key (`reminder:<loanId>:<date>`), so a second
  run on the same day sends nothing: sent loans are not listed again, and a
  claim for one would be answered `proceed: false`.
- **One loan failing does not stop the others.** The failure is written back as
  `failed`, the loop moves on, and only after the last loan does the workflow
  fail, with a message that counts the failures. That one failed execution is
  what triggers the error workflow. I chose a final failing node over "continue
  and stay green" because a run in which reminders bounced should not look
  successful in the execution list, and over failing immediately because the
  remaining borrowers should still get their reminder.
- The loop is deliberate, not habit: n8n retries a failed node for _all_ of its
  input items, so retrying a batch would re-send the reminders that had already
  gone out. With one loan per pass a retry can only repeat that one email.
- Run it now: `./n8n/scripts/run-overdue.sh` (prints counts, exits non-zero on
  failure).

### Error handler

Two independent branches from the Error Trigger: a signed `POST /n8n/errors`
and an email to `LENDLOOP_OPS_EMAIL`. If Convex is what is down, ops still get
the email, and the other way round. Only the workflow name, failing node and a
truncated message leave n8n; no payloads and no stack traces.

### Signed Convex request (sub-workflow)

The only place that talks to Convex. It builds the JSON body **once**, signs
`<timestamp>.<body>` with the callback secret, and sends exactly that string as
a raw body, so the signed and sent bytes cannot drift apart. Inputs: `method`,
`path`, `payload`, `context` (handed back untouched, so callers keep their
item). Output: `{ response, context }`.

A fourth workflow was not in the brief. The alternative was the same three
nodes (build, sign, send) copied eight times across the other workflows, each
copy a chance to sign one thing and send another.

## Reliability

| Node              | Retries            | Timeout                              |
| ----------------- | ------------------ | ------------------------------------ |
| Convex HTTP calls | 3 tries, 2 s apart | 10 s per try, redirects not followed |
| Email sends       | 3 tries, 5 s apart | SMTP defaults                        |

- **Claim -> send -> confirm.** `claimed` is written before sending and the
  email only goes out if Convex answers `proceed: true`. Replays, Convex
  retries after a lost response, and overlapping runs therefore cannot
  double-send. `failed` keys can be claimed again; a `claimed` row that never
  progressed (n8n died mid-run) can be retaken after 10 minutes.
- If the final `sent` write-back fails after the email went out, the execution
  fails and is reported; the row stays `claimed`. That is the unavoidable
  at-least-once corner: a later replay could send a second copy.
- A notification that fails after the 200 is **not** retried automatically:
  Convex has already marked the event delivered. It is visible in three places
  (activity row `failed`, an `automationErrors` row, an email to ops) and can be
  re-sent by re-delivering the event, since the key is claimable again.

## Secrets

- The two HMAC secrets are **n8n credentials** (type _Crypto_, field "Hmac
  Secret"), encrypted at rest with the instance key and used by the built-in
  Crypto node. Workflow JSON references them by id and name only.
- `import.sh` creates those credentials from the container environment, inside
  the container, via a 0600 temp file that is deleted straight after. They are
  never echoed, passed as arguments or written to the repo. The only committed
  credential file is `credentials/mailpit-smtp.json`, which has no password.
- This is why there is **no `crypto` in Code nodes** and no
  `NODE_FUNCTION_ALLOW_BUILTIN`: the Code nodes never see a secret. The
  signature check holds the _expected_ MAC, not the key.
- `N8N_BLOCK_ENV_ACCESS_IN_NODE` is set to `false` so expressions can read the
  four non-secret settings (`LENDLOOP_CONVEX_SITE_URL`, `_APP_URL`,
  `_FROM_EMAIL`, `_OPS_EMAIL`). That switch is all-or-nothing in n8n, so the
  compose entrypoint **unsets the two secrets before starting n8n**: they exist
  for `docker compose exec` (which is how `import.sh` reads them) but not in the
  server process. Checked with a throwaway workflow: `$env.LENDLOOP_*_SECRET`
  is empty, `$env.LENDLOOP_CONVEX_SITE_URL` is not.
  Trade-off: any other variable given to the n8n process is readable by anyone
  who can edit workflows, so do not add secrets to `environment:`.
- Ports are published on `127.0.0.1` only. The editor has no owner until
  someone creates one, so it must not be reachable from the network.

Known limits, stated rather than hidden:

- Execution data (kept 7 days) contains recipient addresses and, for each
  request, the computed HMAC. Whoever can read executions can already read the
  credentials' effects, but for production I would set "Save successful
  executions: none" on the notification workflow.
- PID 1 in the container (`tini`) still carries the original environment.
  Workflows cannot read it (no Execute Command node, file access is restricted),
  but it is not a substitute for a secrets manager.
- Rotating a secret means updating `.env.n8n`, `docker compose up -d`,
  `./n8n/scripts/import.sh`, and the matching Convex variable.

## Testing

```bash
# Unsigned request must be rejected
curl -i -X POST http://localhost:5678/webhook/lendloop/loan-events -d '{}'

# Real event: request/approve/cancel/return a loan in the app (or `npx convex run`),
# then look at Mailpit and at the Convex tables
npx convex data loanEvents            # status: delivered
npx convex data automationActivity    # status: sent
npx convex data automationErrors

# Overdue reminders, on demand
./n8n/scripts/run-overdue.sh

# Failure path: stop the mail server, trigger an event, then restore it
docker compose stop mailpit           # -> activity "failed", automationErrors row
docker compose start mailpit
```

What was exercised end to end against the local Convex backend: all event
types above arriving from real mutations; bad signature, wrong secret, stale
and future timestamps, tampered body and missing headers (all 401, no email);
replay of a valid request (200, no second email); unknown event type (error
workflow); overdue run with one recipient rejected by SMTP (other reminder
still sent, failure recorded and reported), then a clean re-run and a no-op
third run; Mailpit stopped during a notification (three tries, `failed`,
reported), then a successful re-delivery.

## Things that are different in n8n 3.x

- **Publish, not activate.** `n8n publish:workflow --id=…` replaces
  `update:workflow --active`. `import:workflow` always unpublishes what it
  imports, so `import.sh` publishes afterwards; during a re-import the webhook
  is unregistered for a few seconds (Convex's retries cover this).
- **No restart needed.** A running instance picks up CLI publishes by itself
  within seconds.
- The sub-workflow is published like the others; `import.sh` does all four.
- `import:workflow --separate` wants one workflow _object_ per file, but
  `export:workflow --id` writes an _array_. `scripts/export.sh` handles that.
- `n8n execute` only starts from a Manual (or Execute Workflow) trigger, not a
  Schedule trigger, which is why the reminders workflow has both. It also
  starts a second n8n process, which needs its own
  `N8N_RUNNERS_BROKER_PORT` or it collides with the server's task broker.
- HTTP Request node: "Send Body" cannot be an expression (the body is silently
  dropped), and a raw body on a GET is sent as `""`. Either would break the
  signature, hence the separate GET and POST nodes in the sub-workflow.
- A node with "On error: continue (error output)" only retries when its
  _first_ item failed, and a retry re-runs every item. See the loop above.
- Stop and Error rewrites some messages: an SMTP `EHOSTUNREACH` surfaces as
  "The host is unreachable, perhaps the server is offline". The original text
  is still what gets written to the activity row.
- n8n rejects a body that is not valid JSON with its own 422 before any
  workflow runs.
- `$env` is blocked by default (`N8N_BLOCK_ENV_ACCESS_IN_NODE`), `WEBHOOK_URL`
  is now `N8N_WEBHOOK_URL`, and Code nodes run in a task runner whose default
  "internal" mode logs a deprecation warning at startup (fine for local use;
  production should run the runner externally).
- Execution ids restart at 1 if the n8n volume is deleted. Convex de-duplicates
  error reports by execution id, so clear `automationErrors` when you reset n8n.

## Editing workflows

Edit in the editor, then `./n8n/scripts/export.sh` and commit. The files are
n8n's own export, one object per file, minus the `shared` block (it only names
the local project). Workflow and credential ids are fixed so that
`errorWorkflow`, sub-workflow calls and credentials line up on any instance.

For a real SMTP provider, edit the "LendLoop SMTP (Mailpit)" credential in the
editor (or change the template and re-run `import.sh`); nothing else changes.
