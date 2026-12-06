# Backend

Express 5 + TypeScript + Mongoose 9 + Zod 4, on MongoDB running as a replica set (transactions need one). Entry point: `backend/src/server.ts` (starts the HTTP server and the SLA timer); the app itself is `backend/src/app.ts`.

## Folder layout

```
backend/src
├── app.ts / server.ts      Express app (middleware, routes) / process start, SLA timer, graceful shutdown
├── config/                 env.ts (validated settings), db.ts (connection)
├── context/                requestContext.ts: who is acting, in which organization (AsyncLocalStorage)
├── middleware/             auth.ts, validate.ts, errorHandler.ts
├── plugins/                tenantPlugin.ts (isolation), immutablePlugin.ts (append-only models)
├── modules/<feature>/      model · validation · service · controller · routes
├── storage/                fileStorage.ts: FileStorage interface + LocalDiskStorage
├── utils/                  AppError, jwt, pagination helpers, versioning (drafts and versions)
└── seed/                   demo data: catalog, sample answers and files, seeder, CLI
```

A module's files have one job each:

| File | Job |
| --- | --- |
| `*.model.ts` | Mongoose schema, indexes, plugins |
| `*.validation.ts` | Zod schemas for body, query and params; exported input types |
| `*.service.ts` | Business logic and database work. No `req`/`res`, so the seeder and tests call services directly |
| `*.controller.ts` | Reads the request, calls the service, writes `{ success, data, meta? }` |
| `*.routes.ts` | URL → middleware chain → controller |

Modules: `auth`, `organizations`, `users`, `products`, `policies`, `forms`, `workflows`, `rules` (business rules), `claims`, `documents`, `audit`, `notifications`, `reports`, `counters`.

## Configuration

Validated with Zod when the process starts (`config/env.ts`); a bad value stops the server with every problem listed. An empty value counts as not set, so its default applies.

| Variable | Default | Meaning |
| --- | --- | --- |
| `NODE_ENV` | development | development, test or production |
| `PORT` | 5000 | HTTP port |
| `MONGODB_URI` | (required) | Connection string. Local Docker: `mongodb://localhost:27017/claimhub?directConnection=true` |
| `JWT_SECRET` | (required, ≥ 32 chars) | Signs access tokens |
| `JWT_EXPIRES_IN` | 1d | Token lifetime |
| `BCRYPT_ROUNDS` | 12 | Password hashing cost (tests use 4) |
| `UPLOAD_DIR` | uploads | Where documents are stored |
| `MAX_UPLOAD_MB` | 10 | Largest accepted upload |
| `CLIENT_URL` | http://localhost:5173 | The web app's public address: allowed by CORS and used in emailed links |
| `CORS_ORIGINS` | (empty) | More web app addresses allowed by CORS, comma-separated (e.g. the `*.vercel.app` address next to a custom domain) |
| `TRUST_PROXY` | 0 | Reverse proxies in front of the API (1 behind nginx) so rate limits use the real client IP |
| `SMTP_HOST` | (empty) | Mail server for outgoing email. Empty: development prints emails to the log, production only warns. Docker: `mailpit` |
| `SMTP_PORT` | 587 | Mail server port (Mailpit: 1025; 465 turns on TLS) |
| `SMTP_USER`, `SMTP_PASS` | (empty) | Mail server login, if it needs one |
| `MAIL_FROM` | ClaimHub <no-reply@claimhub.local> | Sender of outgoing email |
| `RESET_TOKEN_TTL_MINUTES` | 30 | How long a password reset link works |

## Organization isolation

The guarantee: one organization never reads or changes another's data, without relying on each query remembering a filter.

- **Request context** (`context/requestContext.ts`): `authenticate` stores `{ userId, role, organizationId, isSystem }` in AsyncLocalStorage. Code anywhere in the request can read it.
- **Tenant plugin** (`plugins/tenantPlugin.ts`), on every tenant model:
  - ANDs `organizationId` into every find, update, delete and count (the caller's filter is kept);
  - prepends `{ $match: { organizationId } }` to every aggregation;
  - stamps `organizationId` on new documents;
  - blocks `bulkWrite` and `estimatedDocumentCount` (they cannot be scoped);
  - throws when there is no context at all (fail closed).
- **Trusted internal code** opts out explicitly: `runAsSystem(fn)` (login, platform lists) or `runInOrganization(id, fn)` (seeder, SLA timer). Both await the query inside the context, because Mongoose queries are lazy and would otherwise run after the context ends.
- **Super Admin** has no organization; for tenant routes they send `X-Organization-Id`, which only Super Admins may use.
- **Known gap:** `$lookup` sub-pipelines are not scoped by the plugin. The only use (product report) joins ids taken from already scoped claims.

## Authentication and permissions

- **Login** (`auth.service.ts`): bcrypt compare; unknown emails are compared against a dummy hash so timing does not reveal which emails exist; inactive users and suspended organizations are refused; 10 attempts per 15 minutes per IP (`express-rate-limit`).
- **Token**: a JWT whose payload is only the user id (`sub`) and when it was issued (`iat`).
- **Every request** (`middleware/auth.ts`): the user, role and organization status are reloaded, so deactivation and suspension apply immediately. A token issued before the user's `passwordChangedAt` is refused (`SESSION_EXPIRED`).
- **Forgot password** (`passwordReset.service.ts`, `utils/mailer.ts`):
  - `POST /auth/forgot-password` replies at once with the same message for every email; the lookup and the email happen after the reply, so neither the answer nor its timing reveals which emails exist. Disabled users and suspended organizations get nothing.
  - The token is 32 random bytes (base64url) in the link; the user document stores only its SHA-256 hash and expiry. A new request overwrites both, so only the newest link works.
  - `POST /auth/reset-password` hashes the new password, then one `findOneAndUpdate` matches the token hash, expiry and active status, sets the password and `passwordChangedAt`, and removes the token: two requests with one link cannot both succeed.
  - Audit entries `user.password_reset_requested` and `user.password_reset` are written for organization users (Super Admins have no organization log). A "password changed" email follows the reset.
  - `sendMail` uses nodemailer over SMTP when `SMTP_HOST` is set; tests read the in-memory `outbox` instead.
- **Permissions** (`modules/auth/permissions.ts`): routes call `authorize("product:manage")`, never check role names. The role → permission matrix is the single place to change what a role can do. Permission names are shared with the frontend through `@claimhub/shared`.
- **Separation of duties**: the Organization Admin has no `claim:decide`; the workflow engine also refuses a person approving two stages of one claim.

## The rule language (shared)

`packages/shared/src/expressions`. Every condition in the system (form logic, calculations, eligibility, conditional documents, routes, approval conditions, business rules) is a JSON expression:

```json
{ "op": "and", "args": [
  { "op": ">", "args": [{ "var": "claim.amount" }, 10000] },
  { "op": "contains", "args": [{ "var": "claim.flags" }, "senior_approval"] }
] }
```

| Group | Operators |
| --- | --- |
| Logic | and, or, not, if (lazy) |
| Compare | ==, !=, >, >=, <, <= |
| Math | +, -, *, /, %, min, max, abs, round (division by zero gives null) |
| Lists and text | in, contains, isEmpty, count, sum (optionally by item field), concat |
| Dates (YYYY-MM-DD) | today, daysBetween, addDays |

Safety: unknown operators and wrong argument counts are rejected when saved; limits of 32 levels, 500 nodes, 1,000-character strings and 200-item lists; variable paths cannot use `__proto__`, `prototype` or `constructor`; nothing is ever passed to `eval` or `Function`.

**Claim context** (`rules/claimContext.ts`): the variables rules may read, checked by `validateContextExpression`:

| Root | Variables |
| --- | --- |
| claim | amount, incidentDate, filedDate, daysSinceIncident; in workflows also documentsPending, allDocumentsVerified, flags, priority |
| policy | status, startDate, endDate, sumInsured |
| product | insuranceType, maxClaimAmount, deductible, claimWindowDays |
| answers | any form field, `answers.<key>` |

## Form engine (shared)

`packages/shared/src/forms`.

- **Schema** (`schema.ts`): sections → fields. Types: text, textarea, number, date, select, radio, checkbox, file, group (repeatable rows, one level). Per field: required, requiredWhen, visibleWhen, rules (custom checks), limits, options, calculate.
- **Analysis** (`analyze.ts`, before publishing): structure, duplicate keys, unknown references, row fields used outside their group, invalid expressions, unsafe regex patterns, ranges, duplicate options, at most 300 fields, and **circular dependencies**. The dependency graph has a *value* node and a *visibility* node per field (edges from calculate, visibleWhen, group membership); a depth-first search reports each cycle with the fields involved.
- **Runtime** (`engine.ts`, `FormRuntime`): lazy, memoized evaluation of visibility, required-ness and calculated values; groups capped at 100 rows.
- **validateSubmission(schema, answers, { mode })**: `draft` skips required checks; `submit` applies everything. Both strip answers to hidden fields and recompute calculated fields, so a client cannot send a forged total or keep data in a hidden field. Errors carry exact paths (`damagedItems[1].cost`).

## Workflow engine (shared)

`packages/shared/src/workflows`.

- **Definition**: `entry` routes plus stages. A stage has `assigneeRoles` (claims_officer and/or reviewer), `requiredApprovals` (1–5), optional `approveWhen` (condition + message), `onApprove` routes (first match wins, last unconditional), `rejection` (allowed, reason required), `canRequestInfo`, `slaHours`, `escalation` (afterHours, toRoles). Routes go to a stage or to `approved` / `rejected`.
- **Analysis** (`analyze.ts`): unique keys, valid targets, unconditional last route, no loops, every stage reachable, a path to approval, conditions use known variables.
- **Engine** (`engine.ts`): `startWorkflow(definition, context)` picks the first stage; `applyAction(definition, state, action, actor, context)` returns the new state or one of: `NOT_ASSIGNED`, `ALREADY_APPROVED`, `SEPARATION_OF_DUTIES`, `CONDITION_FAILED`, `NOT_ALLOWED`, `REASON_REQUIRED`, `INVALID_STATE`. `simulateWorkflow` returns the path a context would take.
- The state stored on a claim: status, stageKey, approvals in the current stage, approvedBy (earlier stages), escalated, stageEnteredAt.

## Versioning (forms and workflows)

`utils/versioning.ts` is one generic implementation for both.

- **Draft**: content plus a `revision`. Saving names the revision it was based on; an atomic `findOneAndUpdate({ revision })` either saves (revision + 1) or the API answers **409 `REVISION_CONFLICT`**. Drafts may contain problems (they are returned as `issues`).
- **Publish** (in a transaction): revision must match; `NO_CHANGES` if nothing changed since the last version; full analysis must pass (`FORM_INVALID` / `WORKFLOW_INVALID` with issues); forms also check that no product's field mapping would break; version N+1 is inserted and the container's pointer moved with a compare-and-set (`PUBLISH_CONFLICT` on a race).
- **Versions are immutable**: `immutablePlugin` rejects updates and deletes.
- **Pinning**: a claim stores `formVersionId` when the draft is created and `workflowVersionId` at submission; later publishes never affect it.

## Claims

Files: `claim.service.ts` (drafts, submission, reading), `claim.actions.ts` (staff actions, assignment, escalation), `claim.context.ts` (rule context, stage fields), `claim.helpers.ts` (shared pieces, transaction helper).

**Statuses:** `draft` → `in_review` ⇄ `info_requested` → `approved` | `rejected`.

**Submission** (one transaction; any failure leaves a draft and writes nothing):
1. validate answers against the pinned form version (submit mode);
2. evaluate the product's eligibility rules (all failures returned together: `NOT_ELIGIBLE`);
3. check form file fields point to documents of this claim;
4. resolve required documents (mandatory + conditions), check uploads (`MISSING_DOCUMENTS`), snapshot them on the claim;
5. apply business rules (flags, priority, extra documents);
6. pin the latest workflow version, start it, assign the claim number (`CLM-2026-000123`, per-organization counter);
7. write audit entries and notify the customer and the first stage's staff.

**Staff actions** (`POST /claims/:id/actions`): approve, reject, request_info, escalate. The pinned workflow version and the engine decide; refusal codes map to 403/409/422/400. Customers answer with `POST /claims/:id/respond` (optionally correcting answers, re-validated).

**Concurrency:** claims use Mongoose optimistic concurrency; a stale save becomes **409 `CONCURRENT_UPDATE`**.

**Visibility:** customers see only their own claims and never internal audit entries; staff never see other people's drafts. `availableActions` tells the UI which buttons this user has right now.

**SLA and escalation:** entering a stage sets `dueAt` (slaHours) and `escalationDueAt` (escalation.afterHours). Every 5 minutes `escalateOverdueClaims` escalates overdue claims inside their own organization (more roles may act, they are notified). One API instance is assumed; several would need a job queue with a lock.

## Business rules

`modules/rules`. Ordered, optionally per product, enabled or not. Condition (claim context) → actions `add_flag`, `set_priority`, `require_document`. Applied at submission. Rules decide facts; workflows route on them.

## Documents

`modules/documents`.

- **Upload** (`POST /claims/:id/documents`, multipart field `file`): authentication runs before multer (memory storage); size limit `MAX_UPLOAD_MB`; the type is detected from the file's first bytes (PDF, JPEG, PNG, WebP only; executables, HTML and SVG rejected); per-slot accepted types; at most 30 per claim; SHA-256 duplicate check per claim; file names sanitized. The file is written first and removed if the database write fails.
- **Who may upload:** customers while the claim is a draft or waiting for their information; staff while it is in progress.
- **Storage** (`storage/fileStorage.ts`): `FileStorage` interface; `LocalDiskStorage` accepts only server-generated keys (`<organizationId>/<uuid>`), which blocks path traversal. Downloads stream through the API after an access check; there are no public URLs.
- **Verification:** verified or rejected (reason required, customer notified). Rejected uploads no longer count. `documentFacts` gives workflows `documentsPending` and `allDocumentsVerified`.
- **Comments:** per document; `internal` comments are removed from responses for customers.

## Audit log and notifications

- **Audit** (`modules/audit`): actor, role, action (`claim.submitted`, `document.verified`, ...), field changes `{ field, from, to }`, details, `internal` flag. Written inside the same transaction as the change. Append-only.
- **Notifications** (`modules/notifications`): created in the same transaction; types claim_submitted, claim_assigned, claim_approved, claim_rejected, info_requested, info_provided, claim_escalated, document_rejected. Staff notifications go to every active user whose role can act in the claim's stage. The list response includes the unread count.

## Search, pagination and reports

- **Lists**: `page`, `limit` (≤ 100) → `meta: { page, limit, total, totalPages }`; sorting from an allow-list (`?sort=-createdAt`); search text regex-escaped; staff claim search matches claim number or customer name/email; `strictQuery` drops unknown filter keys.
- **Dashboard** (`GET /dashboard/summary`): one aggregation with `$facet`: counts, amounts, average processing hours, deadlines (approaching within `withinHours`, overdue, ten most urgent).
- **Reports**: volume per day/week/month by status (`$dateTrunc`, UTC, weeks start Monday); per-product counts, approval rate, processing times and amounts; CSV export (RFC 4180, formula-injection protection).
- Drafts are never counted. Aggregations convert ids and dates explicitly (they do not cast like `find`).

## Errors

`middleware/errorHandler.ts` turns everything into `{ success: false, error: { code, message, details? } }`.

| Source | Status / code |
| --- | --- |
| Zod or Mongoose validation | 400 `VALIDATION_ERROR` with `[{ path, message }]` |
| Form answers | 422 `VALIDATION_FAILED` with field paths |
| Invalid id | 400 `INVALID_ID` |
| Duplicate key | 409 `DUPLICATE` with the fields |
| Optimistic concurrency | 409 `CONCURRENT_UPDATE` |
| Malformed JSON / body too large | 400 `MALFORMED_JSON` / 413 `PAYLOAD_TOO_LARGE` |
| Upload too large / other upload problem | 413 `FILE_TOO_LARGE` / 400 `INVALID_UPLOAD` |
| Unknown route | 404 |
| `AppError` from services | its own status and code (e.g. 403 `SEPARATION_OF_DUTIES`, 409 `REVISION_CONFLICT`) |
| Anything else | 500 `INTERNAL_ERROR` (the real error is logged, never sent) |

## Seeder

`backend/src/seed`. `npm run seed` wipes the configured database and builds the demo set; it refuses `NODE_ENV=production`; `--if-empty` skips a database that already has data (used by Docker). Claims go through the real services (draft, real PDF/PNG uploads, submission, staff actions), so audit trails, notifications and routing are genuine. A seeded random generator makes the data identical on every run; each step runs at a simulated time and its records are moved back to that time, giving five months of history.

## Testing

`backend/tests`, Vitest + Supertest + mongodb-memory-server.

- One in-memory **replica set** for the run (`globalSetup.ts`), so transactions really execute; each test file gets its own database; collections are emptied after every test.
- Tests drive the HTTP API with real tokens (`helpers.ts`: `as(user).get(...)`, factories for organizations, users, forms, workflows, products, policies, claims).
- Coverage: permissions per role, cross-organization isolation, tenant plugin, versioning scenarios (old claims keep old versions), concurrency conflicts, claim lifecycle and workflow rules, escalation, documents and file safety, business rules, reports and CSV, error handling, configuration, and the full seeder.

Run: `npm test -w claim-hub-backend` (the shared package builds first).
