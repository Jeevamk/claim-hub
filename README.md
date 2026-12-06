# ClaimHub

A multi-tenant insurance claims platform. Each insurance company configures its own products, claim forms and approval workflows without code; customers file claims; staff review and decide them through versioned, audited workflows.

**Stack:** React 19 + Vite + TypeScript + Tailwind (frontend) · Node.js + Express 5 + TypeScript (API) · MongoDB + Mongoose (replica set, for transactions) · Zod · Vitest.

---

## Quick start (Docker): 4 commands

```bash
git clone <repository-url> claim-hub
cd claim-hub
cp .env.example .env
docker compose up --build
```

Open **http://localhost:8080**. The first start seeds demo data (about 15 seconds); later starts keep your data. Emails the app sends (password reset links) land in the Mailpit inbox at **http://localhost:8025**.

## Local development: 6 commands

Requires Node.js 20+ and Docker (for MongoDB only).

```bash
npm install
docker compose up -d mongo
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env
npm run seed
npm run dev
```

Web app: http://localhost:5173 · API: http://localhost:5000/api. `npm run seed` **replaces all data** in the configured database and refuses to run when `NODE_ENV=production`. Without an SMTP server, password reset emails are printed to the API log; to see them in an inbox instead, run `docker compose up -d mailpit` and set `SMTP_HOST=localhost` in `backend/.env`.

## Test logins

Every account uses the password **`Password123!`**. The login page also lists one account per role; click one to fill it in.

| Role | Email | Organization |
| --- | --- | --- |
| Super Admin | superadmin@claimhub.test | Platform |
| Organization Admin | admin@northwind.test | Northwind Insurance |
| Claims Officer | officer@northwind.test | Northwind Insurance |
| Reviewer | reviewer@northwind.test, reviewer2@northwind.test | Northwind Insurance |
| Customer | customer@northwind.test | Northwind Insurance |
| Organization Admin | admin@harbor.test, admin@summit.test | Harbor Mutual, Summit Assurance |

The seed creates 3 organizations, 20 users, 5 products with 5 forms and 5 workflows, 6 business rules, 10 policies and 100 claims spread over 5 months (36 approved, 22 rejected, 25 in review of which 6 escalated, 9 waiting for the customer, 8 drafts). Each organization has its own `officer@`, `reviewer@`, `reviewer2@`, `customer@` and `customer2@` accounts.

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | API and web app together, with reload |
| `npm test` | All tests (shared engines, API, web app) |
| `npm run typecheck` | TypeScript across every package and test |
| `npm run build` | Production builds |
| `npm run seed` | Reset the database to the demo data |

## Documentation

Detailed guides live in [`docs/`](docs/README.md):

| Guide | Covers |
| --- | --- |
| [Feature guide](docs/features.md) | What each role can do, screen by screen |
| [Architecture](docs/architecture.md) | Packages, request flow, data model, core mechanisms |
| [Backend](docs/backend.md) | Modules, isolation, auth, rule/form/workflow engines, claims, documents, reports, errors, configuration |
| [Frontend](docs/frontend.md) | Structure, access control, data fetching, theming, renderer, builders, charts |
| [API reference](docs/api.md) | Every endpoint with its permission, input and output |
| [Development guide](docs/development.md) | Running, testing, adding features, Docker, CI, troubleshooting |
| [Deployment](docs/deployment.md) | Hosting on Vercel (web app), Render (API) and MongoDB Atlas, then on your own domain |

---

## Features

| Area | What it does |
| --- | --- |
| Roles and isolation | 5 roles (Super Admin, Organization Admin, Claims Officer, Reviewer, Customer). Permissions are checked on every API route; every query is scoped to the caller's organization. |
| Products | Coverage limits, eligibility rules, required documents (optionally conditional), linked form and workflow. |
| Form builder | Drag and drop fields and sections; conditional visibility and requirement; section branching; calculated fields; validation rules (limits, patterns, custom checks that compare fields); repeatable groups; live preview; circular dependencies flagged on the fields involved and blocked from publishing. |
| Forms everywhere | Stored as JSON, rendered and validated in the browser and validated again on the server by the same shared engine. |
| Workflow builder | Stages with assigned roles, parallel approvals, approval conditions, conditional routing on claim amount, insurance type, business-rule flags or submitted answers, rejection and information-request rules, SLA targets and escalation; a simulator shows the path a sample claim would take. |
| Rule engine | One JSON expression language for every condition, with an operator whitelist and no code execution. |
| Versioning | Forms and workflows have a draft and immutable published versions. A claim keeps the form version it started with and the workflow version it was submitted under. |
| Claim lifecycle | Draft with autosave → submit (validation, eligibility, documents, business rules) → workflow stages → approved or rejected, with information requests in between. |
| Documents | Type detected from file content, per-slot accepted types, duplicate detection, access control, verification with reasons, staff-only internal comments. |
| Audit and notifications | Every change audited (field-level differences) in the same transaction; in-app notifications for each step. |
| Accounts | Sign in with a show/hide password button; *Forgot password?* emails a one-time link that expires in 30 minutes; a reset signs out every other session. |
| Dashboard and reports | Headline figures, SLA deadlines, claim volume by period and status, per-product approval rates and processing times, CSV export; filters for date, insurance type, status and product. Search, filters and pagination run on the server. |

## Architecture

```
claim-hub/
├── packages/shared   Pure TypeScript engines used by BOTH the API and the web app
│                     expressions · form schema/analysis/runtime · workflow analysis/engine
│                     claim context and rules · role and permission names
├── backend           Express API: one folder per module (model, validation, service, controller, routes)
├── frontend          React app: one folder per feature, shared UI components
└── docker-compose.yml  mongo (replica set) · seed (once) · api · web (nginx)
```

```
Browser ──▶ nginx (web) ──/api──▶ Express API ──▶ MongoDB (replica set)
   │                                │
   └── @claimhub/shared ◀───────────┘  same validation, rules and workflow engine on both sides
```

**One API request:** `helmet` and CORS → `authenticate` (verify the JWT, reload the user, open the request context with user and organization) → `authorize("permission")` → Zod validation of body, query and params → controller → service → Mongoose, where the tenant plugin adds the organization to every query → one error handler that always answers `{ success: false, error: { code, message, details } }`.

**Frontend:** React Router with lazily loaded screens, React Query for server data, URL-based list filters, Radix primitives for menus and dialogs, a light and a dark theme from one set of design tokens, responsive from phone to desktop.

---

## Decisions

The choices that shape the system, and what each one costs.

1. **The rule, form and workflow engines live in one shared package.** The browser gives instant feedback and the server enforces the same rules, so the two can never disagree. *Cost:* the shared code must stay free of Node and browser specifics, and it is built twice (CommonJS for the API, ESM for the web app).

2. **Organization isolation is enforced in the data layer, not in route handlers.** A Mongoose plugin reads the organization from AsyncLocalStorage and adds it to every query, aggregation and new document; without a context the query throws instead of returning everything. A forgotten filter cannot leak data. *Cost:* trusted internal code (login, seeder, SLA timer) must opt out explicitly, and `$lookup` sub-pipelines are not scoped (the one use joins ids already scoped).

3. **Conditions are a JSON expression language, never code.** Admins write eligibility rules, form logic, routes and business rules; executing their code on the server would be remote code execution. Expressions are checked against an operator whitelist, size and depth limits and a catalog of known variables when they are saved. *Cost:* less expressive than a scripting language; complex logic is written as nested JSON (the editors cover the common shapes).

4. **Drafts and immutable published versions; claims pin versions.** A claim pins the form version at creation and the workflow version at submission, so changing a form or workflow never changes claims already in progress. Draft saves use a revision number (409 on a stale save); publishing runs in a transaction and refuses invalid definitions. *Cost:* more documents, and an admin must publish before customers see a change.

5. **Business rules decide facts; workflows decide routing.** Rules set flags, priority and extra documents at submission; workflow routes read those flags (`contains(claim.flags, "senior_approval")`). A threshold can change without touching the approval flow.

6. **The workflow engine is pure functions.** `startWorkflow` and `applyAction` take state and return new state or a refusal code (not assigned, separation of duties, condition failed...). They are unit tested without a database and reused by the simulator in the browser.

7. **Separation of duties.** Organization admins design approval rules but cannot approve claims, and one person cannot approve two stages of the same claim.

8. **The JWT carries only the user id.** Role and the user's and organization's status are reloaded on every request, so deactivating a user or suspending an organization takes effect immediately. *Cost:* one indexed lookup per request.

9. **Multi-document changes run in MongoDB transactions, with optimistic concurrency on claims.** A submission writes the claim, its audit entries and notifications together or not at all; two staff acting at once get 409 instead of overwriting each other. *Cost:* MongoDB must run as a replica set, even locally (Docker and the tests do).

10. **Files are checked by content and served only through the API.** The real type comes from the file's bytes; storage keys are server-generated (no path traversal) behind a storage interface that an S3 driver could implement. There are no public file URLs.

11. **Reports are MongoDB aggregations.** The dashboard is one `$facet` query; data is computed where it lives instead of being loaded into Node. CSV cells that start with `=`, `+`, `-` or `@` are prefixed so spreadsheets never run them as formulas.

12. **The frontend is Vite + React, not Next.js.** It is an application behind a login with no SEO or server rendering needs, and Vite consumes the shared package directly. The browser calls `/api` on its own origin (Vite proxy in development, nginx in Docker), so those setups need no CORS. The hosted setup (Vercel web app, Render API) sets `VITE_API_URL`, and the API allows only the web app's addresses (`CLIENT_URL`, `CORS_ORIGINS`).

13. **The session token is kept in localStorage.** It keeps the API stateless and simple. *Trade-off:* an injected script could read it, where an httpOnly cookie could not; React escapes output and no third-party scripts load. Moving to a cookie session is the upgrade path.

14. **Charts are hand-made SVG.** The app needs three simple forms; a chart library would add around 100 KB. Chart colors were validated for colorblind separation and contrast against both themes, and every chart has a table view.

15. **The seeder runs claims through the real services.** Demo claims are drafted, given real uploaded files, submitted and decided through the same code as live use, so their audit trails, notifications and routing are genuine. History is backdated step by step for a believable timeline.

16. **Forgot password sends a one-time link by email; Docker catches the email in Mailpit.** The token is 32 random bytes, only its SHA-256 hash is stored, it expires in 30 minutes, works once (one atomic update) and a new request replaces it. The request answers the same whether or not the email exists, and the work runs after the reply so timing does not tell either. A reset stamps `passwordChangedAt`, and tokens issued before it are refused, so every old session ends. Mailpit is a local SMTP inbox, so the real email path runs with no account or secret; production changes only the `SMTP_*` settings. *Cost:* one more container, and without SMTP (plain `npm run dev`) the link is printed to the API log.

### What I skipped, and why

| Skipped | Why | How it would fit |
| --- | --- | --- |
| Webhook integrations (bonus) | Time went to the required engines and their tests; a half-built integration would be worse than none | Notifications are created in one place per event; an outbox collection written in the same transaction plus a delivery worker with retries |
| PDF claim exports (bonus) | Not required; CSV covers report exports | Render the claim page's data (answers by form version, timeline, documents list) server-side to PDF |
| Reusable form templates (bonus) | Forms can be built quickly in the builder | A "templates" flag on forms and "create from template" copying the draft schema |
| A drag-and-drop node diagram for workflows | The flow view, stage editor and simulator cover editing and checking; a canvas adds effort without new rules | Render the same definition as nodes and edges; the model functions already handle every edit |
| Paid hosting with persistent uploads | The free hosting in [docs/deployment.md](docs/deployment.md) (Vercel, Render, Atlas) has no persistent disk, so uploads are lost when the API restarts | A Render disk at `/app/uploads`, or object storage behind the `FileStorage` interface |
| Notification emails/SMS, object storage, job queue | Local development scope (email itself exists, for password resets) | Plug-in points exist: `sendMail` called where notifications are created, the `FileStorage` interface, the escalation function |
| Single sign-on, two-factor sign-in, admin-issued invitations | Need an identity provider or SMS service; the brief asks for email and password | Staff would sign in through the company's SSO; invitations would reuse the reset-link mechanism |
| End-to-end browser tests | API and UI behaviour is covered by integration and component tests | Playwright against `docker compose` |

## Testing

| Package | Tests | What they cover |
| --- | --- | --- |
| `packages/shared` | 95 | Expressions and their safety limits, form analysis (cycles, scopes, keys), form runtime and validation, workflow analysis and engine |
| `backend` | 212 | Real HTTP requests (Supertest) against a real in-memory MongoDB replica set: permissions, password reset, organization isolation, versioning scenarios, concurrency conflicts, claim lifecycle, documents and file safety, reports, the full seeder |
| `frontend` | 68 | Sign-in, password reset and guards, API client, navigation by role, claim screens, the claim form (autosave, client checks, server errors), form and workflow builders, products, rules, users, dashboard, reports |

Continuous integration (`.github/workflows/ci.yml`) runs type checking, all tests and the production build, then builds both Docker images.

## Security notes

- Passwords hashed with bcrypt; login takes the same time for unknown emails; login is rate limited per client IP (`TRUST_PROXY=1` behind nginx so the real IP is used).
- Password reset: one-time links stored as hashes, 30-minute expiry, the same answer for unknown emails, 5 requests per 15 minutes per IP, every older session signed out, a "password changed" email, and audit entries for the request and the reset.
- Every input validated with Zod; unknown query filter keys are dropped; search input is regex-escaped; sort fields are allow-listed.
- `helmet` security headers, CORS limited to the web app, 1 MB JSON bodies, size-limited uploads.
- Audit log and published versions are append-only (updates and deletes are rejected by the model).
- Secrets come from the environment; only `.env.example` files are committed, and configuration is validated at startup.

## Known limits and next steps

- Notifications are in-app only; email (already used for password resets) or SMS would plug in where they are created.
- SLA escalation runs on a timer in the API process (one instance assumed); several instances would need a job queue with a lock.
- Documents are stored on a local volume; production would use object storage through the existing storage interface.
- Session in localStorage (see decision 13); end-to-end browser tests are not yet included.
