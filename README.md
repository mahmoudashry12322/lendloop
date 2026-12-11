# LendLoop

A neighbourhood tool-lending board: neighbours list tools they are willing to lend, request to
borrow them, and n8n handles the notifications and the overdue reminders.

Fictional company, real stack: **Next.js (App Router) · TypeScript · Clerk · Convex · n8n**.

```
Browser
  │  server-rendered pages + server actions (no client-side data fetching)
  ▼
Next.js (App Router)
  │  Clerk session → short-lived JWT (template "convex")
  ▼
Convex  ──signed webhook──►  n8n (request notifications, overdue sweep)
  ▲                              │
  └──────signed write-back───────┘
```

Every authorization decision happens in a Convex function. The browser sends form fields only:
it never sends a user id, a role, or a loan status it could forge.

## What is in here

| Path | What it is |
| --- | --- |
| `app/` | App Router pages: public board, signed-in board, my listings, my requests, incoming requests, admin |
| `app/actions.ts` | Server actions — the only mutation entry points |
| `convex/` | Schema, queries, mutations, HTTP endpoints, the n8n automation action |
| `convex/lib/domain.ts` | Pure rules (RBAC, state machine, HMAC, idempotency keys) shared by the backend and the tests |
| `n8n/*.json` | The three exported workflows |
| `scripts/verify-flows.ts` | End-to-end check of the rules above |
| `docker-compose.yml` | Self-hosted n8n |

## Data model

- `users` — `tokenIdentifier` (from the verified Clerk JWT), name, email, `role` (`user` | `admin`), `trustedLender`
- `tools` — owner, name, category, condition, description, `removed` flag (soft delete keeps loan history intact)
- `requests` — tool, owner, borrower, date range, `status` (`pending` → `approved` → `returned`, plus `declined` / `cancelled`)
- `activity` — append-only automation trail, unique per `idempotencyKey`
- `auditLog` — admin actions (listing removal, trust changes)

Availability is derived, not stored: a tool is out from the moment a loan is approved until it is
marked returned or cancelled. That keeps one source of truth for the board and for the admin table.

## Roles

| Action | user | admin |
| --- | --- | --- |
| Create / edit / delete own listing | ✅ | ✅ |
| Request to borrow | ✅ | ✅ |
| Approve / decline requests on own tools | ✅ | ✅ |
| Mark own loan returned | ✅ | ✅ |
| Remove **any** listing | ❌ | ✅ |
| View all loans | ❌ | ✅ |
| Mark a lender as trusted | ❌ | ✅ |

Enforced in `convex/requests.ts`, `convex/tools.ts` and `convex/admin.ts` via `assertTransition`,
`assertOwnsTool` and `assertAdmin`. The UI hides what a role cannot do, but hiding is cosmetic — the
check that counts runs on the server.

## Automation

### 1. Request notifications (`n8n/request-notification.json`)

`requests.create` and `requests.respond` commit the change, then schedule
`internal.automation.notifyRequest`. The action builds a **minimal** payload (tool name, category,
dates, and the one recipient address the notification needs — no user ids, no descriptions), signs
it, and posts it to the n8n webhook. n8n verifies the signature before doing anything, logs the
notification, then signs its own write-back to `/automation/activity`.

### 2. Overdue reminders (`n8n/overdue-reminders.json`)

Daily at 09:00 the workflow signs a request to `/automation/overdue`, gets the loans past their
return date, sends one reminder per borrower, and writes `reminder_sent` back to Convex. The
write-back carries `requestId:reminder:<dueDate>` as its idempotency key, so a retried run records
nothing twice.

### 3. Error workflow (`n8n/error-handler.json`)

Set as the error workflow on both others. A failed run reports itself to `/automation/activity` as
`automation_error`, so failures show up in the loan's activity trail instead of dying in an n8n
execution log nobody opens.

### Securing the integration in both directions

- **HMAC-SHA256** over `<unix-timestamp>.<raw-body>`, secret from `$env.LENDLOOP_HMAC_SECRET` in n8n
  and from the Convex deployment environment on the other side. Never in code, never in the exported
  JSON.
- **Replay protection**: a timestamp older than 5 minutes is rejected, and because the timestamp is
  inside the signed string a captured request cannot be re-signed.
- **Constant-time comparison** (`safeEqualHex`, and `crypto.timingSafeEqual` in the n8n code nodes).
- **Idempotency**: every write-back carries a deterministic key; Convex mutations are serializable,
  so the check-then-insert in `recordActivity` cannot race, and a duplicate returns
  `{ recorded: false }` with a 200 so n8n stops retrying.
- **Retries**: HTTP nodes retry 3 times with a wait, and route to the error output rather than
  failing silently.

## Running it

### 1. Convex + Clerk

```bash
npm install
npx convex dev            # creates the deployment, generates convex/_generated, prints NEXT_PUBLIC_CONVEX_URL
```

In Clerk: create an application, then a JWT template named **convex** (the default template content
is fine). Put the values in `.env.local`:

```
NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_...
CLERK_SECRET_KEY=sk_...
CLERK_JWT_ISSUER_DOMAIN=https://your-app.clerk.accounts.dev
NEXT_PUBLIC_CONVEX_URL=https://your-deployment.convex.cloud
LENDLOOP_HMAC_SECRET=$(openssl rand -hex 32)
N8N_REQUEST_WEBHOOK_URL=http://localhost:5678/webhook/lendloop/request
LENDLOOP_CONVEX_BASE_URL=https://your-deployment.convex.site
```

*(Note: `NEXT_PUBLIC_CONVEX_URL` uses `.convex.cloud`, while Convex HTTP actions in `LENDLOOP_CONVEX_BASE_URL` use `.convex.site`.)*

Then tell Convex about the issuer and the shared secret:

```bash
npx convex env set CLERK_JWT_ISSUER_DOMAIN https://your-app.clerk.accounts.dev
npx convex env set LENDLOOP_HMAC_SECRET <same secret>
npx convex env set N8N_REQUEST_WEBHOOK_URL http://host.docker.internal:5678/webhook/lendloop/request
```

### 2. n8n

```bash
cp .env.n8n.example .env.n8n     # N8N_ENCRYPTION_KEY + LENDLOOP_HMAC_SECRET + LENDLOOP_CONVEX_BASE_URL (.convex.site)
docker compose --env-file .env.n8n up -d
```

Import the three JSON files from `n8n/`. Both `LENDLOOP_HMAC_SECRET` and `LENDLOOP_CONVEX_BASE_URL`
are passed into n8n via `docker-compose.yml`. After importing, select `LendLoop - automation errors`
as the Error Workflow in the settings of the other two workflows (n8n binds error workflows by ID
after import).

### 3. App

```bash
npm run dev
```

### 4. Without a Clerk/Convex account

If the Clerk keys and `NEXT_PUBLIC_CONVEX_URL` are empty, the app runs in **preview mode**: the same
pages and server actions, against a seeded in-memory store that applies the same
`convex/lib/domain.ts` rules and emits the same signed webhook. Useful for reviewing the UI and
running the checks without provisioning anything. It is a development affordance, not a second
product: no preview code path exists in the Convex functions.

```bash
npm run verify        # 6 groups of end-to-end checks against the domain rules + a real HMAC receiver
node scripts/n8n-mock.mjs   # stands in for the two workflows on :5678
```

## Checks

`npm run verify` proves, against a real HTTP receiver that verifies signatures the same way the
workflow does:

1. the public board exposes only `id`, `name`, `category` and hides tools that are out
2. a member cannot edit someone else's listing, read the admin loan table, grant trust, or borrow
   their own tool; an admin can remove any listing and set trust
3. a request goes pending → approved → returned, a borrower cannot approve their own request, and
   approving twice is rejected
4. every lifecycle event is delivered signed, a tampered body is rejected, a replayed timestamp is
   rejected, a wrong secret is rejected
5. a retried write-back is dropped (`recorded: false`)
6. the overdue sweep finds the overdue loan, skips pending ones, and emits a stable key

## Security and data-minimization decisions

- **Identity comes from the JWT only.** `users.sync` reads `ctx.auth.getUserIdentity()`; no mutation
  accepts a user id from the client, so a caller cannot act as someone else or set their own role.
- **The public board is a projection.** `tools.listPublic` returns three fields. Owner names,
  descriptions and loan details are not fetched into that response at all.
- **The notification payload is minimal.** n8n gets the tool name, dates and the recipient address —
  not user ids, not free text, not the other party's details.
- **Soft deletes.** `tools.remove` sets `removed: true`; loan history and the activity trail stay
  intact, which is what an audit needs.
- **Secrets stay out of artifacts.** The exported workflow JSON references `$env.*` only.
- **Least privilege in Convex.** Actions run with the deployment's own credentials; the n8n write-back
  endpoint is signature-gated and cannot be reached from a browser session.

## What I would change to run this in production

- **Rate limiting** on `requests.create` (per user and per tool) and on the public board.
- **Email delivery through a real provider** (Resend/SES) with a verified sender, instead of the
  logged mock node, plus per-user notification preferences and unsubscribe.
- **Real booking semantics**: date-range conflict detection, a waitlist, and a "hold until pickup"
  state; today an approval simply takes the tool off the shelf.
- **Trusted-lender rules with teeth**: require a trusted lender for high-value categories, and show
  trust history on the request.
- **Observability**: structured logs with request ids, Sentry on the Next.js side, Convex insights,
  and an alert when the error workflow fires.
- **Data retention**: purge activity rows and cancelled requests after N months; export/delete flow
  for a member leaving.
- **Tests in CI**: `npm run verify` plus Playwright for the flows the screenshots walk.
