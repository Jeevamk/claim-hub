# API reference

Base URL: `/api` (in Docker, `http://localhost:8080/api`; in development, `http://localhost:5000/api` or through the Vite proxy).

## Conventions

- **Auth**: `Authorization: Bearer <token>` from `POST /auth/login`. A Super Admin adds `X-Organization-Id: <id>` to work inside an organization.
- **Success**: `{ "success": true, "data": ..., "meta"?: { "page", "limit", "total", "totalPages" } }`.
- **Error**: `{ "success": false, "error": { "code", "message", "details"? } }`. Validation details are `[{ "path", "message" }]`.
- **Lists**: `page` (default 1), `limit` (default 20, max 100), `sort` from an allow-list (`-` prefix for descending), `search` where offered.
- **Scope**: every route marked *org* works inside the caller's organization only. Ids from another organization answer 404.
- **Permissions** are listed per route; the role → permission matrix is in `backend/src/modules/auth/permissions.ts`.

| Permission | Super Admin | Org Admin | Claims Officer | Reviewer | Customer |
| --- | :-: | :-: | :-: | :-: | :-: |
| organization:manage | ✓ | | | | |
| user:manage, product:manage, form:manage/publish, workflow:manage/publish, rule:manage, policy:manage, audit:read | ✓ | ✓ | | | |
| claim:read_all, dashboard:view | ✓ | ✓ | ✓ | ✓ | |
| claim:assign, report:view | ✓ | ✓ | ✓ | | |
| claim:review, document:upload | ✓ | | ✓ | | ✓ (upload) |
| claim:decide, document:verify | ✓ | | ✓ | ✓ | |
| claim:create, claim:read_own, policy:read_own | ✓ | | | | ✓ |

## Auth

| Method | Path | Who | Body / query | Returns |
| --- | --- | --- | --- | --- |
| POST | /auth/login | anyone (10 per 15 min per IP) | `{ email, password }` | `{ token, user }` |
| POST | /auth/register | anyone | `{ name, email, password, organizationSlug }` | `{ token, user }` (customer) |
| POST | /auth/forgot-password | anyone (5 per 15 min per IP) | `{ email }` | 202 `{ message }`, always the same; emails a reset link if an active account exists |
| POST | /auth/reset-password | anyone (10 per 15 min per IP) | `{ token, password }` | `{ message }`; 400 `INVALID_RESET_TOKEN` if the link is unknown, used or expired |
| GET | /auth/me | signed in | | `{ user, organization, permissions }` |

## Organizations

| Method | Path | Who | Body / query |
| --- | --- | --- | --- |
| GET | /organizations | organization:manage | `search`, `status`, `sort=name\|createdAt` |
| POST | /organizations | organization:manage | `{ name, slug, contactEmail?, admin: { name, email, password } }` (creates the first admin in the same transaction) |
| GET | /organizations/:id | organization:manage | |
| PATCH | /organizations/:id | organization:manage | `{ name?, contactEmail?, status? }` |
| GET | /organizations/current | organization:read, org | |

## Users (org)

| Method | Path | Who | Body / query |
| --- | --- | --- | --- |
| GET | /users | user:read | `search`, `role`, `isActive=true\|false`, `sort` |
| POST | /users | user:manage | `{ name, email, password, role }` (any role except super_admin) |
| GET | /users/:id | user:read | |
| PATCH | /users/:id | user:manage | `{ name?, role?, isActive? }` (not your own role or status) |

## Products (org)

| Method | Path | Who | Body / query |
| --- | --- | --- | --- |
| GET | /products | product:read | `search`, `insuranceType`, `status` (managers see archived too) |
| POST | /products | product:manage | `{ name, code, insuranceType, coverage: { maxClaimAmount, currency?, deductible?, claimWindowDays? }, eligibilityRules?, requiredDocuments?, formId?, fieldMapping?, workflowId? }` |
| GET | /products/:id | product:read | |
| PATCH | /products/:id | product:manage | any of the above; linking a form re-checks the field mapping against its latest version |
| GET | /products/:id/claim-form | product:read | product rules and documents plus the latest form version |

Required document: `{ key, label, description?, acceptedTypes[], mandatory, requiredWhen? }`. Eligibility rule: `{ key, name, expression, message }`.

## Policies (org)

| Method | Path | Who | Body / query |
| --- | --- | --- | --- |
| GET | /policies | policy:read (all) or policy:read_own (own) | `search` (policy number), `customerId`, `productId`, `status`, `sort` |
| POST | /policies | policy:manage | `{ customerId, productId, startDate, endDate, sumInsured, insuredItem? }` |
| GET | /policies/:id | as GET list | |
| PATCH | /policies/:id | policy:manage | `{ endDate?, sumInsured?, status?, insuredItem? }` |

## Forms (org)

| Method | Path | Who | Body / query |
| --- | --- | --- | --- |
| GET | /forms | form:manage | `search`, `status`, `sort` |
| POST | /forms | form:manage | `{ name, description?, schema? }` → `{ form, issues }` |
| GET | /forms/:id | form:manage | → `{ form, issues }` (draft and its current problems) |
| PATCH | /forms/:id | form:manage | `{ name?, description?, status? }` |
| PUT | /forms/:id/draft | form:manage | `{ schema, revision }` → `{ form, issues }`; 409 `REVISION_CONFLICT` if stale |
| POST | /forms/:id/publish | form:publish | `{ revision, changeNote? }` → the new version; 409 `NO_CHANGES` / `PUBLISH_CONFLICT`, 422 `FORM_INVALID` |
| GET | /forms/:id/versions | form:read | list (without schemas) |
| GET | /forms/:id/versions/:version | form:read | one version with its schema |

## Workflows (org)

Same shape as forms, with `definition` instead of `schema`.

| Method | Path | Who | Body / query |
| --- | --- | --- | --- |
| GET, POST | /workflows | workflow:manage | create: `{ name, description?, definition? }` (starts from a one-stage workflow) |
| GET, PATCH | /workflows/:id | workflow:manage | |
| PUT | /workflows/:id/draft | workflow:manage | `{ definition, revision }` |
| POST | /workflows/:id/simulate | workflow:manage | `{ context }` → `{ steps, outcome }` for the draft |
| POST | /workflows/:id/publish | workflow:publish | `{ revision, changeNote? }` |
| GET | /workflows/:id/versions, /workflows/:id/versions/:version | workflow:read | |

## Business rules (org, rule:manage)

| Method | Path | Body / query |
| --- | --- | --- |
| GET | /business-rules | `enabled=true\|false` |
| POST | /business-rules | `{ name, description?, enabled?, productIds?, condition, actions[], order? }` |
| GET, PATCH, DELETE | /business-rules/:id | |

Actions: `{ type: "add_flag", flag }`, `{ type: "set_priority", priority }`, `{ type: "require_document", documentKey, documentLabel }`.

## Claims (org)

| Method | Path | Who | Body / query |
| --- | --- | --- | --- |
| GET | /claims | claim:read_all (submitted claims) or claim:read_own (own) | `status` (comma list), `productId`, `insuranceType`, `priority`, `from`, `to`, `search`, `queue=actionable\|assigned`, `sort=submittedAt\|createdAt\|amount\|dueAt\|claimNumber` |
| GET | /claims/:id | as above | → `{ claim, formVersion, workflow, actions, history }` |
| POST | /claims | claim:create | `{ policyId }` → draft (pins the form version) |
| PATCH | /claims/:id/answers | claim:create (own draft) | `{ answers }` (draft-mode validation) |
| POST | /claims/:id/submit | claim:create (own draft) | → submitted claim; 422 `VALIDATION_FAILED`, `NOT_ELIGIBLE`, `MISSING_DOCUMENTS` (details list each problem) |
| DELETE | /claims/:id | claim:create (own draft) | |
| POST | /claims/:id/respond | claim:create (own) | `{ message, answers? }` while information is requested |
| POST | /claims/:id/actions | claim:decide (approve, reject) or claim:review/decide (request_info, escalate) | `{ type: "approve", note? }`, `{ type: "reject", reason? }`, `{ type: "request_info", message }`, `{ type: "escalate", reason? }`; refusals: 403 `NOT_ASSIGNED` / `SEPARATION_OF_DUTIES`, 409 `ALREADY_APPROVED` / `INVALID_STATE` / `CONCURRENT_UPDATE`, 422 `CONDITION_FAILED` / `NOT_ALLOWED`, 400 `REASON_REQUIRED` |
| GET | /claims/:id/assignees | claim:assign | active users who can act in the current stage |
| POST | /claims/:id/assign | claim:assign | `{ userId }` |

`actions` in the claim detail lists what the caller may do now: staff `assign`, `approve`, `reject`, `request_info`, `escalate`; customers `edit`, `submit`, `delete` (draft) or `respond`.

## Documents (org)

| Method | Path | Who | Body / query |
| --- | --- | --- | --- |
| POST | /claims/:id/documents | document:upload | multipart: `file`, `documentKey?` (a required document key or `other`), `fieldKey?` (form file field); 415 `UNSUPPORTED_FILE_TYPE`, 409 `DUPLICATE_DOCUMENT`, 413 `FILE_TOO_LARGE` |
| GET | /claims/:id/documents | can see the claim | internal comments removed for customers |
| GET | /documents/:id/download | can see the claim | streams the file |
| PATCH | /documents/:id/verification | document:verify | `{ status: "verified" \| "rejected", reason? }` (reason required to reject) |
| POST | /documents/:id/comments | can see the claim | `{ text, internal? }` (internal for staff only) |
| DELETE | /documents/:id | claim:create | own pending upload while the claim is editable |

## Notifications (org, signed in)

| Method | Path | Body / query |
| --- | --- | --- |
| GET | /notifications | `unread=true\|false`, paging; `meta.unread` is the unread count |
| PATCH | /notifications/:id/read | |
| POST | /notifications/read-all | |

## Audit log (org, audit:read)

| Method | Path | Query |
| --- | --- | --- |
| GET | /audit-logs | `entityType`, `entityId`, `action`, `actorId`, `from`, `to`, paging (newest first) |

## Dashboard and reports (org)

| Method | Path | Who | Query |
| --- | --- | --- | --- |
| GET | /dashboard/summary | dashboard:view | `from`, `to`, `insuranceType`, `status`, `productId`, `withinHours` (default 24) |
| GET | /reports/volume | report:view | the same filters + `interval=day\|week\|month` |
| GET | /reports/products | report:view | the same filters + `format=json\|csv` |

## Health

`GET /health` → `{ status: "ok", environment, timestamp }` (no auth).
