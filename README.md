# LendLoop

**Borrow what you need. Lend what you don't.**

A neighborhood tool-lending board. Neighbors list tools, request to borrow them for a
date range, and approve, decline, and return loans. n8n sends the notifications and the
overdue reminders.

|                          |                                                               |
| ------------------------ | ------------------------------------------------------------- |
| **Frontend**             | Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4 |
| **Auth**                 | Clerk                                                         |
| **Data + backend logic** | Convex (queries, mutations, scheduled actions, HTTP actions)  |
| **Automation**           | n8n 3 (self-hosted with Docker), Mailpit as a local inbox     |
| **Tests**                | Vitest + convex-test                                          |

## Contents

- [What's implemented](#whats-implemented)
- [Architecture](#architecture)
- [Local setup](#local-setup)
- [Environment variables](#environment-variables)
- [Roles and access control](#roles-and-access-control)
- [Automation design](#automation-design)
- [Security and data-minimization decisions](#security-and-data-minimization-decisions)
- [Testing](#testing)
- [What I would change for production](#what-i-would-change-for-production)
- [Trade-offs and known limitations](#trade-offs-and-known-limitations)

## What's implemented

| Requirement                                                                                      | Where                                                                                                                                                       |
| ------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Public page: name, tagline, a sample pegboard, read-only tools (name + category), sign-in button | [`src/app/page.tsx`](src/app/page.tsx), query [`tools.listPublic`](convex/tools.ts)                                                                         |
| List a tool (name, category, condition, description); edit and delete your own                   | [`/listings`](<src/app/(app)/listings/page.tsx>), [`convex/tools.ts`](convex/tools.ts)                                                                      |
| Request to borrow for a date range                                                               | [`/tools`](<src/app/(app)/tools/page.tsx>), [`loans.request`](convex/loans.ts)                                                                              |
| Approve / decline requests on your own tools, mark a loan returned                               | [`/incoming`](<src/app/(app)/incoming/page.tsx>), [`convex/loans.ts`](convex/loans.ts)                                                                      |
| All tools with availability, filterable by category                                              | [`/tools`](<src/app/(app)/tools/page.tsx>)                                                                                                                  |
| "My listings", "My requests", "Incoming requests"                                                | `/listings`, `/requests`, `/incoming`                                                                                                                       |
| `admin`: remove any listing, view all loans, mark a "Trusted Lender"                             | [`/admin`](<src/app/(app)/admin/page.tsx>), [`convex/admin.ts`](convex/admin.ts)                                                                            |
| RBAC enforced in Convex, not only in the UI                                                      | [`convex/lib/auth.ts`](convex/lib/auth.ts), [`convex/lib/permissions.ts`](convex/lib/permissions.ts), tests in [`convex/rbac.test.ts`](convex/rbac.test.ts) |
| n8n workflow 1: request notification (signed webhook from Convex)                                | [`n8n/workflows`](n8n/workflows), [`convex/notifications.ts`](convex/notifications.ts)                                                                      |
| n8n workflow 2: daily overdue reminders with write-back                                          | [`n8n/workflows`](n8n/workflows), [`convex/http.ts`](convex/http.ts), [`convex/automation.ts`](convex/automation.ts)                                        |
| HMAC signing in both directions                                                                  | [`convex/lib/hmac.ts`](convex/lib/hmac.ts)                                                                                                                  |
| Idempotent write-backs                                                                           | [`automation.recordActivity`](convex/automation.ts)                                                                                                         |
| Retries + error workflow, no silent failures                                                     | Outbox retries in [`convex/notifications.ts`](convex/notifications.ts), n8n error workflow, Admin → Automation tab                                          |
| Bonus: automation activity on each loan ("Overdue reminder sent 2 days ago")                     | [`src/components/loan-card.tsx`](src/components/loan-card.tsx)                                                                                              |

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    UI[Next.js UI]
  end
  Clerk[(Clerk)]
  subgraph Convex
    FN[Queries & mutations<br/>auth + RBAC on every call]
    DB[(Tables)]
    OUT[Outbox + delivery action<br/>retries with backoff]
    HTTP[HTTP actions<br/>/n8n/*]
  end
  subgraph n8n
    W1[Request notification]
    W2[Overdue reminders<br/>daily schedule]
    W3[Error handler]
  end
  Mail[(SMTP / Mailpit)]

  UI -- sign in --> Clerk
  UI -- JWT on every request --> FN
  FN --> DB
  FN -- same transaction --> OUT
  OUT -- "POST, HMAC (secret A)" --> W1
  W1 -- "claim / sent / failed, HMAC (secret B)" --> HTTP
  W2 -- "GET overdue, HMAC (secret B)" --> HTTP
  W2 -- "claim / sent / failed" --> HTTP
  W1 & W2 --> Mail
  W1 & W2 -. on failure .-> W3
  W3 -- "POST error, HMAC (secret B)" --> HTTP
  HTTP --> DB
```

**The browser talks to Convex directly.** There is no Next.js API layer to keep in sync:
the UI subscribes to Convex queries (so every view is live) and calls Convex mutations.
That makes Convex the single place where authentication, authorization, and validation
have to be right — and it is the only place that can reach the database.

### Repository layout

```
convex/                 Backend: the security boundary
  schema.ts             Tables and indexes
  lib/auth.ts           requireUser / requireAdmin (identity from the JWT only)
  lib/permissions.ts    Every authorization rule, as pure functions
  lib/hmac.ts           HMAC-SHA256 signing + constant-time verification
  lib/availability.ts   Availability and double-booking rules
  users.ts tools.ts loans.ts admin.ts      Public API, grouped by resource
  notifications.ts      Outbox + signed webhook delivery to n8n (with retries)
  http.ts               Signed HTTP endpoints called by n8n
  automation.ts         Internal functions behind those endpoints (idempotency)
  seed.ts               Demo data
  *.test.ts             Tests (not deployed)
src/
  proxy.ts              Clerk route protection (Next.js 16 "proxy", formerly middleware)
  app/page.tsx          Public landing page
  app/_components/      Landing-page parts: sign-in button, pegboard illustration, live tool list
  app/(app)/            Signed-in pages: tools, listings, requests, incoming, admin
  app/globals.css       Light/dark colour tokens, shadows, dialog, toast and page transitions
  components/ui/        Shared primitives: dialog, form fields, toasts, buttons
  components/tool-glyph.tsx  Tool line drawings: pegboard hooks and category marks
  components/ hooks/ lib/
n8n/
  workflows/            Exported workflow JSON (no secrets)
  credentials/          SMTP credential template for Mailpit (no secrets)
  scripts/              import.sh, export.sh, run-overdue.sh
  README.md             Workflow design notes and n8n 3.x specifics
docker-compose.yml      n8n + Mailpit
```

### Data model

| Table                | Purpose                                                                                                |
| -------------------- | ------------------------------------------------------------------------------------------------------ |
| `users`              | Mirror of the Clerk user: first name, email, `role`, `isTrustedLender`                                 |
| `tools`              | Listings. Soft-deleted (`status: removed`) so loan history survives                                    |
| `loans`              | A borrow request and the loan it becomes: `pending → approved → returned`, or `declined` / `cancelled` |
| `loanEvents`         | Transactional outbox for webhooks to n8n, with delivery status and attempts                            |
| `automationActivity` | What n8n reported back, keyed by idempotency key                                                       |
| `automationErrors`   | Failed n8n executions, reported by the error workflow                                                  |
| `auditLog`           | Append-only record of admin actions                                                                    |

## Local setup

Everything below runs on your machine. You need Node 20.9+, Docker, and a free Clerk
account. A Convex account is optional (see step 2).

### 1. Install

```bash
npm install
cp .env.example .env.local
```

### 2. Convex

```bash
npx convex dev
```

Leave it running. It asks you to log in (or to continue without an account and run the
backend locally), writes `CONVEX_DEPLOYMENT` and `NEXT_PUBLIC_CONVEX_URL` to
`.env.local`, and deploys the functions on every save.

> **Which one?** With a **local** Convex backend, Convex can reach n8n on `localhost`
> and nothing else is needed. With a **cloud** deployment, Convex cannot call
> `localhost:5678`, so the notification webhook needs n8n to be reachable from the
> internet — use n8n Cloud or a tunnel (`cloudflared`, `ngrok`) and put that URL in
> `N8N_WEBHOOK_URL`. The overdue-reminder workflow works either way, because n8n is the
> one making the calls.

The first push fails until `CLERK_JWT_ISSUER_DOMAIN` is set — that is the next step.

### 3. Clerk

1. Create an application at [dashboard.clerk.com](https://dashboard.clerk.com).
2. Copy the **Publishable key** and **Secret key** into `.env.local`
   (`NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`).
3. Enable the **Convex integration** in the Clerk dashboard (Integrations → Convex). It
   makes Clerk issue session tokens Convex accepts. (On older Clerk instances the
   equivalent is a JWT template named `convex`.)
4. Copy the **Frontend API URL** it shows you and give it to Convex:

```bash
npx convex env set CLERK_JWT_ISSUER_DOMAIN https://your-app.clerk.accounts.dev
```

### 4. n8n and Mailpit

```bash
cp .env.n8n.example .env.n8n
```

Put two different random values in `.env.n8n` (`openssl rand -hex 32` each) for
`LENDLOOP_WEBHOOK_SIGNING_SECRET` and `LENDLOOP_CALLBACK_SIGNING_SECRET`, and check
`LENDLOOP_CONVEX_SITE_URL`. Then give Convex the same two secrets and the webhook URL:

```bash
npx convex env set N8N_WEBHOOK_SIGNING_SECRET <same value as LENDLOOP_WEBHOOK_SIGNING_SECRET>
npx convex env set N8N_CALLBACK_SIGNING_SECRET <same value as LENDLOOP_CALLBACK_SIGNING_SECRET>
npx convex env set N8N_WEBHOOK_URL http://127.0.0.1:5678/webhook/lendloop/loan-events
```

Start the stack and import the workflows:

```bash
docker compose up -d
./n8n/scripts/import.sh
```

`import.sh` needs no n8n account or clicking: it creates the credentials (the two HMAC
secrets become encrypted n8n credentials), imports and publishes the workflows, and
finishes by checking that an unsigned webhook request is rejected with `401`.

- Mailpit inbox (every email the workflows send): <http://localhost:8025>
- n8n editor: <http://localhost:5678> (optional; it asks you to create a local owner
  account on first visit)
- Run the overdue-reminder workflow now instead of waiting for 09:00 UTC:
  `./n8n/scripts/run-overdue.sh`

Workflow-level design notes are in [`n8n/README.md`](n8n/README.md).

### 5. Run the app

```bash
npm run dev
```

Open <http://localhost:3000>. Optional extras:

```bash
npx convex run seed:demo                                             # demo neighbors and tools
npx convex run users:setRole '{"email":"you@example.com","role":"admin"}'   # after signing in once
```

`users:setRole` is an internal function: it can only be run with deployment credentials
(the CLI or the Convex dashboard), never from a browser. It also accepts
`{"userId": "<users document id>", "role": "admin"}`. To try the whole flow, sign in
with two different accounts (for example a normal and a private browser window).

### Troubleshooting

- **"We couldn't finish signing you in"** — Clerk has a session but Convex rejected the
  token. Check that the Convex integration is enabled in Clerk and that
  `CLERK_JWT_ISSUER_DOMAIN` matches the Frontend API URL exactly.
- **A banner says there is no verified email for you, or everyone is called
  "Neighbor"** — the session token reaching Convex has no `email` / `given_name` claims.
  Convex's docs list them as present with the Clerk integration; if your instance does
  not send them, add them in the Clerk dashboard under Sessions → Customize session
  token:
  `{"email": "{{user.primary_email_address}}", "email_verified": "{{user.email_verified}}", "given_name": "{{user.first_name}}"}`.
  Notifications for such users are recorded as `skipped` (visible in Admin →
  Automation), never dropped silently.
- **No emails arrive** — open Admin → Automation. It lists every webhook that was not
  delivered and confirmed, with the reason, and every failed n8n execution.

## Environment variables

**Next.js** (`.env.local`, template: [`.env.example`](.env.example))

| Variable                                      | Purpose                                                |
| --------------------------------------------- | ------------------------------------------------------ |
| `NEXT_PUBLIC_CONVEX_URL`, `CONVEX_DEPLOYMENT` | Written by `npx convex dev`                            |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`           | Clerk publishable key (public by design)               |
| `CLERK_SECRET_KEY`                            | Clerk secret key, used by `src/proxy.ts` on the server |

**Convex** (`npx convex env set …`; stored in the deployment, never in the repo)

| Variable                      | Purpose                                    |
| ----------------------------- | ------------------------------------------ |
| `CLERK_JWT_ISSUER_DOMAIN`     | Issuer Convex validates Clerk JWTs against |
| `N8N_WEBHOOK_URL`             | Where loan events are POSTed               |
| `N8N_WEBHOOK_SIGNING_SECRET`  | Secret A: signs Convex → n8n webhooks      |
| `N8N_CALLBACK_SIGNING_SECRET` | Secret B: verifies n8n → Convex requests   |

**n8n container** (`.env.n8n`, template: [`.env.n8n.example`](.env.n8n.example))

| Variable                                                        | Purpose                                            |
| --------------------------------------------------------------- | -------------------------------------------------- |
| `LENDLOOP_WEBHOOK_SIGNING_SECRET`                               | Secret A (same value as in Convex)                 |
| `LENDLOOP_CALLBACK_SIGNING_SECRET`                              | Secret B (same value as in Convex)                 |
| `LENDLOOP_CONVEX_SITE_URL`                                      | Convex HTTP actions URL as seen from the container |
| `LENDLOOP_APP_URL`, `LENDLOOP_FROM_EMAIL`, `LENDLOOP_OPS_EMAIL` | Link in emails, sender, where failures are mailed  |

If the n8n variables are missing in Convex, the app still works: events are recorded as
`skipped` instead of failing.

## Roles and access control

| Action                                   | Owner / lender | Borrower | Other user |         Admin          |
| ---------------------------------------- | :------------: | :------: | :--------: | :--------------------: |
| Create a listing                         |       ✅       |    ✅    |     ✅     |           ✅           |
| Edit a listing                           |     ✅ own     |    —     |     ❌     |           ❌           |
| Remove a listing                         |     ✅ own     |    —     |     ❌     |    ✅ any (audited)    |
| Request to borrow                        |  ❌ own tool   |    ✅    |     ✅     |     ✅ (as a user)     |
| Approve / decline a request              |       ✅       |    ❌    |     ❌     |           ❌           |
| Withdraw a pending request               |       ❌       |    ✅    |     ❌     |           ❌           |
| Cancel an approved loan before it starts |       ✅       |    ✅    |     ❌     |           ❌           |
| Mark a loan returned                     |       ✅       |    ❌    |     ❌     |           ❌           |
| See a loan                               |       ✅       |    ✅    |     ❌     | ✅ all (without notes) |
| Grant / revoke Trusted Lender            |       ❌       |    ❌    |     ❌     |      ✅ (audited)      |

How it is enforced:

- **Identity comes only from the verified JWT.** No function accepts a user id from the
  client to say who is calling. `ownerId` and `borrowerId` are set from the session.
- **Roles live in Convex, not in the token.** `requireAdmin` reads the role from the
  database on every call, so a role change takes effect immediately and cannot be forged
  by editing client state or token metadata.
- **One module holds the rules.** [`convex/lib/permissions.ts`](convex/lib/permissions.ts)
  is a list of small pure functions (`can.editTool`, `can.manageLoanAsLender`, …). Each
  mutation loads the record, then asserts the rule before touching anything.
- **Admin is not a superuser.** Admin gets exactly the three capabilities in the brief.
  It cannot edit other people's listings or decide their requests.
- **The UI hides what you cannot do, but that is only cosmetic.** `src/proxy.ts` and the
  hidden Admin link are for UX; the tests call the Convex functions directly as the wrong
  user and assert they are refused.
- **No self-service escalation.** `users.store` takes no arguments and never writes
  `role` or `isTrustedLender`. The first admin is created with `users:setRole`, which is
  an internal function.

## Automation design

### Workflow 1 — Request notification (Convex → n8n)

1. A mutation changes a loan and, **in the same transaction**, writes a row to the
   `loanEvents` outbox. An event exists if and only if the change committed.
2. A scheduled action builds the payload, signs it, and POSTs it to n8n.
3. n8n verifies the signature over the raw body, answers `200` straight away, then
   **claims** the event in Convex, sends the email, and writes back `sent` or `failed`.

Events: `request.created` and `request.cancelled` go to the lender; `request.approved`,
`request.declined`, and `loan.returned` go to the borrower; `loan.cancelled` (an approved
loan called off before it starts) goes to whichever party did not cancel.

### Workflow 2 — Overdue reminders (n8n → Convex)

Runs daily at 09:00 UTC. It calls `GET /n8n/overdue-loans`, and for each loan: claim →
send reminder → write back. One loan failing does not stop the others.

### Workflow 3 — Error handler

Workflows 1 and 2 name it as their error workflow. On any failed execution it posts the
error to Convex (`POST /n8n/errors`), where it shows up under **Admin → Automation**, and
emails the ops address.

### Helper — Signed Convex request

A small sub-workflow the other three call for every request to Convex. It builds the body
once, signs that exact string, and sends it, so the signing logic exists in one place
instead of being copied into each workflow.

### Signing

Both directions use the same scheme, with **different secrets per direction**:

```
X-LendLoop-Timestamp: <unix seconds>
X-LendLoop-Signature: sha256=<hex HMAC-SHA256(secret, "<timestamp>.<raw body>")>
```

- The receiver recomputes the MAC over the **raw bytes** and compares in constant time.
- The timestamp is inside the signed string and must be within 5 minutes, which bounds
  replay.
- Two secrets mean a message signed for one direction is useless in the other, and
  leaking one does not compromise both.
- Convex fails closed: if its secret is not configured, the endpoints return `503`
  rather than accepting unsigned requests.

### Idempotency

Every notification and reminder has an idempotency key issued by Convex:
`notification:<eventId>` or `reminder:<loanId>:<date>`. All write-backs go through one
mutation, `automation.recordActivity`, which keeps one row per key:

| n8n sends | Convex does                                                                                                |
| --------- | ---------------------------------------------------------------------------------------------------------- |
| `claimed` | Creates the row and answers `proceed: true` — or `proceed: false` if that key is already sent or in flight |
| `sent`    | Marks it sent. Terminal; repeating it changes nothing                                                      |
| `failed`  | Records the error. The key can be claimed again by a later run                                             |

So a retried webhook, a duplicated execution, or running the reminder workflow twice in a
day cannot send a second email or create a second record. Loans with a reminder already
sent today are also left out of `GET /n8n/overdue-loans`. A claim that is never confirmed
(n8n died mid-run) expires after 10 minutes so the reminder is not lost.

### Failure handling

| Failure                                               | What happens                                                                                                                         |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| n8n is down or returns non-2xx                        | Convex retries the webhook 5 times with exponential backoff (30 s → 4 min)                                                           |
| Still failing after 5 attempts                        | Event is marked `failed`, logged, and listed in **Admin → Automation** with a **Retry** button                                       |
| n8n is not configured, or the recipient has no email  | Event is marked `skipped` with the reason, logged, and listed in **Admin → Automation** (retryable once fixed)                       |
| The delivery action itself dies mid-flight            | A cron job ([`convex/crons.ts`](convex/crons.ts)) re-queues events stuck in `pending` for more than 15 minutes                       |
| n8n answers `200` but never reports the email as sent | Listed in **Admin → Automation** as `unconfirmed` after 15 minutes. Retrying is safe because n8n claims each event id before sending |
| A node fails inside n8n                               | Node-level retries first; then the execution fails and the error workflow reports it                                                 |
| Email could not be sent                               | Written back as `failed`; visible on the loan and re-claimable on the next run                                                       |
| Convex is down when n8n writes back                   | n8n retries the HTTP node; if that fails the error workflow fires and emails ops                                                     |

## Security and data-minimization decisions

**Access control**

- All authorization is server-side in Convex (see above), with tests that attack it.
- Convex functions declare argument **and return** validators, so a function cannot
  return a field by accident: adding `email` to a response is a type error and a runtime
  error.
- Expected errors use `ConvexError` with a code and a safe message. Unexpected errors are
  redacted by Convex in production, so stack traces and internals do not reach clients.
- All input is validated on the server: lengths, enums, real calendar dates, date order,
  maximum loan length, no borrowing your own tool, no double booking.
- Double booking is prevented inside the mutation. Convex mutations are serializable
  transactions, so two approvals for the same dates cannot both succeed.

**Data minimization**

- **Public page:** `tools.listPublic` returns `_id`, `name`, `category`. Nothing about
  the owner, not even a first name. A test asserts the exact key set. The pegboard
  beside the headline is a static illustration with made-up names and tools
  ([`hero-preview.tsx`](src/app/_components/hero-preview.tsx)); it reads no data and is
  hidden from assistive technology.
- **Signed-in users** see other people's **first name** and Trusted Lender mark. Never
  an email address, a user id, or a Clerk id.
- **Stored profile:** first name and email only. No surname, photo, or phone number,
  even when Clerk provides them. An email Clerk reports as unverified is not stored.
- **Webhook payload to n8n:** the recipient's first name and email, the other party's
  first name, the tool name, and the dates. No user ids, no second email address, no
  listing description, and never the borrower's note.
- **Overdue list for n8n:** borrower first name and email, tool name, due date, days
  overdue.
- **Admins** see all loans but not the private note between borrower and lender, and see
  member emails masked (`a***@example.com`).
- **Listings are soft-deleted** so loan history and the audit trail stay intact.

**Secrets**

- No secret is in the repository, in workflow JSON, or in client code. Convex secrets are
  deployment environment variables. In n8n the two HMAC secrets are **encrypted n8n
  credentials** used by the built-in Crypto node, so workflow JSON refers to them by id
  only and Code nodes never see a key; the container entrypoint also removes them from the
  n8n process environment, so a workflow cannot read them through `$env`. `.env*` files are
  git-ignored (only `*.example` templates are committed).
- The only values exposed to the browser are the Convex URL and the Clerk publishable
  key, which are public by design.

**Web**

- Security headers on every response (`X-Frame-Options: DENY`, `nosniff`,
  `Referrer-Policy`, `Permissions-Policy`); `X-Powered-By` removed.
- React escapes all user content; there is no `dangerouslySetInnerHTML`.
- Admin actions are written to an append-only `auditLog` table.

## Testing

```bash
npm run check     # lint + typecheck + tests
npm test          # tests only
```

The tests run the real Convex functions against an in-memory backend
([convex-test](https://docs.convex.dev/testing/convex-test)), including the HTTP
endpoints and the scheduler. They cover:

- **RBAC** — every mutation called as the wrong user, as a bystander, and as an admin
  where admin should _not_ be allowed; unauthenticated access; the exact fields exposed
  publicly; no privilege escalation through `users.store`.
- **Loan rules** — the state machine, date validation, double booking, overdue tools,
  stale requests, cancelling before the start date, auto-declining overlapping requests,
  removing listings.
- **Webhook delivery** — the payload is exactly the minimal shape, the signature
  verifies, retries with backoff, parking as `failed`, admin retry, and the skipped /
  stuck / unconfirmed cases showing up in the health panel.
- **n8n endpoints** — unsigned, wrong secret, the other direction's secret, tampered
  body, stale timestamp, malformed signature; claim/sent/failed idempotency; fail-closed
  when unconfigured.

The n8n workflows were tested end to end against a local Convex backend and Mailpit; see
[`n8n/README.md`](n8n/README.md).

## What I would change for production

**Identity and access**

- Sync users with **Clerk webhooks** (`user.created/updated/deleted`, verified with
  Svix) instead of on first page load, and delete or anonymize the Convex row when a
  user deletes their account.
- Add an admin UI for role changes with **step-up authentication**, and require MFA for
  admins in Clerk.
- Add **rate limiting** on mutations (per user) and on the HTTP endpoints.

**Integration**

- **Rotate HMAC secrets** without downtime: accept two secrets during a rotation window
  and add a key id to the signature header.
- Put n8n behind TLS on a private network or an allow-listed ingress, run it in **queue
  mode** with Postgres and Redis, and pin and back up its encryption key.
- Store HMAC secrets in a secrets manager (AWS Secrets Manager / n8n external secrets)
  rather than container environment variables.
- Add a **dead-letter alert**: page someone when `loanEvents` has `failed` rows or the
  error workflow fires, instead of relying on an admin opening a page.
- Send email through a real provider (SES, Postmark) with SPF/DKIM/DMARC, bounce
  handling, and unsubscribe/notification preferences.

**Observability**

- Structured logs with a correlation id (the event id) carried from Convex through n8n
  and back; ship Convex logs to Datadog via log streams; Sentry in Next.js and Convex.
- Dashboards and alerts on webhook failure rate, retry counts, reminder volume, and
  endpoint 401s (a spike means a bad secret or an attack).

**Data and privacy**

- A **retention policy**: purge finished loans, automation activity, and audit rows on a
  schedule; document what is kept and why.
- Data export and deletion for users; a privacy notice.
- Extend the audit log to cover every state change, and make it tamper-evident (or ship
  it to write-once storage).

**App**

- A **Content Security Policy** with nonces (Clerk's middleware can generate one).
- **Pagination** on every list. They are capped at 200 rows today.
- Separate dev / staging / production deployments for Convex, Clerk, and n8n, with CI
  running `npm run check`, a preview deployment, and `convex deploy` on merge.
- End-to-end browser tests (Playwright with Clerk's testing tokens).
- Per-neighborhood tenancy, if more than one community uses it.

## Trade-offs and known limitations

- **Dates are whole days in UTC on the server.** The UI uses the viewer's local date and
  the server allows one day of slack for the start date. A real product would store a
  neighborhood time zone.
- **Only the lender marks a loan returned.** The person who gets the tool back is the one
  who can confirm it. Either party can cancel an approved loan before its start date; once
  it has started, a borrower cannot close their own loan.
- **A late write-back can reopen an idempotency key.** If one n8n run stalls for more than
  the 10-minute claim window, a second run takes over, and the first then reports
  `failed`, a third run could send again. Tying each write-back to a claim token would
  close this; at one run per day it is not worth the extra moving part here.
- **Signed GET requests have an empty body**, so the signature covers only the timestamp.
  Inside the 5-minute window a captured request could be replayed to read the overdue
  list again. Over TLS that needs a compromised endpoint; in production I would also sign
  the method and path.
- **Availability queries do one lookup per tool.** Fine at this size; at scale I would
  denormalize the next open loan onto the tool.
- **The landing-page sign-in uses Clerk's modal**, and protected routes redirect to
  Clerk's hosted sign-in page. Dedicated `/sign-in` and `/sign-up` routes would be the
  next step for a branded flow.
- **Dark mode follows the system setting; there is no in-app toggle.** Clerk's own UI
  (the sign-in modal and the user menu) is not themed to match, so it stays light on a
  dark page.
- **Page transitions are a progressive enhancement too.** Moving between signed-in pages
  cross-fades the content and slides the marker under the active tab, using React's
  `<ViewTransition>` ([`app-shell.tsx`](src/components/app-shell.tsx)). Browsers without
  view transitions swap the page instantly, and all of it is switched off under
  `prefers-reduced-motion`.
- **Fonts are self-hosted at build time.** Bricolage Grotesque (headings) and Instrument
  Sans (everything else) come through `next/font`, so the browser makes no request to
  Google.
- **Dialog exit transitions are a progressive enhancement.** They rely on transitioning
  `display` and `overlay`; browsers without that close the dialog instantly. Opening,
  focus handling and click-outside-to-close work everywhere.
