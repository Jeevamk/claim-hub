# Architecture

ClaimHub is an npm workspaces monorepo with three packages and one rule that shapes everything: **the logic that decides what is valid lives in one shared package, used by both the API and the web app.**

## Packages

```
claim-hub/
├── packages/shared   @claimhub/shared: pure TypeScript, no Node or browser APIs
│   ├── expressions/  the rule language: types, operators, evaluate, validate
│   ├── forms/        form schema (Zod), static analysis, runtime, submission validation
│   ├── workflows/    workflow schema, static analysis, approval engine, simulator
│   ├── rules/        claim context variables, eligibility rules, rule evaluation
│   └── auth.ts       role and permission names
├── backend           Express 5 API (CommonJS build of shared)
└── frontend          React 19 + Vite app (ESM build of shared)
```

`packages/shared` is compiled twice (`dist/cjs` for the API, `dist/esm` for Vite); every backend and frontend script builds it first (`predev`, `pretest`, ...).

| Shared module | Used by the API to... | Used by the web app to... |
| --- | --- | --- |
| Expression language | Validate saved rules; evaluate eligibility, routing, business rules | Edit conditions; evaluate show/hide and calculations live |
| Form engine | Analyze forms before publishing; validate drafts and submissions | Render forms; check answers before saving; builder problem list |
| Workflow engine | Start workflows and apply staff actions; analyze before publishing | Builder problem list and the "Try a claim" simulator |
| Role and permission names | Permission matrix (`backend/.../permissions.ts`) | Typed permission checks in navigation and routes |

## Runtime topology

```
                    ┌──────────────── Docker ────────────────────────────────────┐
Browser ──:8080──▶  │  web (nginx)  ──/api──▶  api (Express)  ──▶  mongo (rs0)   │
                    │  static React app         + SLA timer         replica set   │
                    │                           + uploads volume                  │
                    │  seed: runs once on an empty database, then exits           │
                    └─────────────────────────────────────────────────────────────┘
```

In development the Vite server (port 5173) proxies `/api` to the API (port 5000), so the browser always calls its own origin.

## Request lifecycle (API)

1. `helmet` security headers; CORS limited to `CLIENT_URL`; JSON bodies up to 1 MB.
2. `authenticate`: verify the JWT (it carries only the user id), reload the user and organization from the database, reject inactive users and suspended organizations, open the **request context** (AsyncLocalStorage: user, role, organization).
3. `requireOrganization` for tenant routes (a Super Admin selects one with `X-Organization-Id`).
4. `authorize("permission")`.
5. `validate({ body, query, params })` with Zod: parsed, typed, stripped input or a 400 with field details.
6. Controller → service. Mongoose queries pass through the **tenant plugin**, which adds the organization to every query.
7. Any error → one error handler → `{ success: false, error: { code, message, details } }`.

## Data model

All tenant collections carry `organizationId` (stamped automatically).

| Collection | Holds | Notes |
| --- | --- | --- |
| organizations | Name, slug, status (active/suspended) | Platform-level |
| users | Name, email (unique platform-wide), role, active flag | Super Admins have no organization |
| products | Coverage, eligibility rules, required documents, formId + field mapping, workflowId | |
| policies | Policy number, customer, product, dates, sum insured, status | |
| forms / formversions | Editable draft (schema + revision) / immutable published versions | Versions reject updates |
| workflows / workflowversions | Same pattern for workflow definitions | |
| businessrules | Condition, actions, products, order, enabled | |
| claims | Answers, pinned form/workflow versions, workflow state, stage, SLA times, flags, priority, documents snapshot, info requests, decision | Optimistic concurrency |
| claimdocuments | File metadata, checksum, storage key (never exposed), verification, comments | |
| auditlogs | Actor, action, field changes, details, internal flag | Append-only |
| notifications | Recipient, type, message, claim, read time | |
| counters | Per-organization sequences for claim and policy numbers | |

```
Organization ─┬─ Users (staff, customers)
              ├─ Product ──▶ Form ──▶ FormVersion (v1, v2 …)
              │     └──────▶ Workflow ──▶ WorkflowVersion (v1, v2 …)
              ├─ Policy (customer × product)
              └─ Claim (policy) ──▶ pinned FormVersion + WorkflowVersion
                    ├─ ClaimDocuments
                    ├─ AuditLog entries
                    └─ Notifications
```

## Core mechanisms

| Mechanism | Where | In one line |
| --- | --- | --- |
| Organization isolation | `backend/src/plugins/tenantPlugin.ts`, `context/requestContext.ts` | Every query is scoped automatically; no context means an error, not all data |
| Permissions | `backend/src/modules/auth/permissions.ts` | Routes check actions (`claim:decide`), never role names |
| Rule language | `packages/shared/src/expressions` | JSON expressions, operator whitelist, limits, known variables only, no code execution |
| Form engine | `packages/shared/src/forms` | One JSON definition drives the builder, renderer and both validations |
| Workflow engine | `packages/shared/src/workflows` | Pure functions from state + action to new state or a refusal code |
| Versioning | `backend/src/utils/versioning.ts` | Draft with revision (compare-and-set), publish in a transaction, immutable versions |
| Transactions | claim, document, publish services | Claim change + audit + notifications commit together or not at all |
| Escalation | `backend/src/server.ts`, `claim.actions.ts` | A timer escalates claims past their stage's escalation time every 5 minutes |

## Design decisions

The reasoning behind these choices, with their costs, is in the **Decisions** section of the root [README](../README.md#decisions).
