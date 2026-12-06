# Feature guide

What ClaimHub does, by role. Every account below exists after `npm run seed` (or the first `docker compose up`); the password for all of them is `Password123!`.

## The roles at a glance

| Role | Demo account | Starts on | Can | Cannot |
| --- | --- | --- | --- | --- |
| Super Admin | superadmin@claimhub.test | Organizations | Create and suspend organizations; work inside any organization | See organization data without choosing an organization first |
| Organization Admin | admin@northwind.test | Dashboard | Configure products, forms, workflows, business rules, users and policies; see all claims, reports and the audit log | Approve or reject claims (separation of duties) |
| Claims Officer | officer@northwind.test | Intake queue | Review claims in officer stages, request information, verify documents, approve or reject, assign claims, see reports | Configure the organization |
| Reviewer | reviewer@northwind.test | Review queue | Approve or reject claims in reviewer stages, verify documents | Approve two stages of the same claim; see reports |
| Customer | customer@northwind.test | My claims | File claims against own policies, upload documents, answer information requests, follow progress | See other customers' claims or staff-only notes |

The sidebar only shows the screens a role can use. Opening a screen outside your role (an old link, a bookmark) takes you to your home page with a short note. The API checks every request on its own, whatever the screen shows.

## A claim from start to finish

1. **Customer starts a claim** (*New claim*, or *Start a claim* on a policy). The claim is tied to the product's current form version.
2. **Customer fills in the form.** Questions appear and disappear with the answers, totals calculate themselves, and the draft saves automatically.
3. **Customer uploads documents.** Each required document has its own slot; conditional ones (a police report for theft) appear when the answers need them.
4. **Customer submits.** The server re-checks every answer, the product's eligibility rules and the documents, applies business rules (flags, priority), gives the claim a number such as `CLM-2026-000123` and starts the product's workflow.
5. **Staff work the claim** in their queue: verify documents, request information, approve or reject. Stages, roles and routing come from the workflow.
6. **Customer replies** to an information request; the claim returns to the same stage.
7. **Decision.** The claim is approved or rejected; the customer is notified and sees the outcome and reason.

Every step is written to the audit log, and the people involved get notifications.

## Customer

### My claims
- Table of the customer's claims: number, product, status, amount, last update.
- Each row offers the next step: **Continue** (draft), **Reply** (information requested) or **View**.
- On wider screens the selected claim's progress timeline shows underneath.

### My policies
- One card per policy: product, policy number, insured item, cover period, sum insured, status.
- Active policies have **Start a claim**.

### New claim and the claim form
- **Choose a policy** (only active policies are listed).
- **The form** follows the product's form definition: conditional questions, calculated totals (read-only), repeatable rows (*Add item*), all field types.
- **Autosave**: every change is checked in the browser with the same rules as the server and saved about a second after typing stops. The status shows *Draft saved*, *Saving…*, *Fix highlighted fields to save* or *Could not save*.
- **Documents**: one slot per required document with its accepted file types; *Other documents* for anything extra; pending uploads can be removed.
- **Checklist**: *Form complete* and *Required documents (n/m)*.
- **Submit**: problems are shown next to their fields and the page scrolls to the first one. If the server still refuses, its reasons are listed in full (every failed eligibility rule, missing documents).
- **Delete draft** asks for confirmation.

### Claim page (customer view)
- Status, amount, policy, incident date.
- Evidence (the customer's documents and any shared comments), the answers, and the progress timeline (internal steps are hidden).
- When information is requested: the question and a reply box; documents can be added before replying.

## Claims Officer and Reviewer

### Queue (*Intake queue* / *Review queue*)
- **Needs my action**: in-review claims waiting for the user's role, soonest deadline first.
- **All claims**: every submitted claim, with a status filter.
- Search by claim number or customer name/email; filter by product and priority; sort by deadline, date or amount. Filters live in the address, so a filtered view can be shared or reloaded.
- On wide screens a side card shows the selected claim with its decision buttons; on phones a tap opens the claim.

### Assigned to me / My reviews
The same list, limited to claims assigned to the user.

### Claim page (staff view)
- **Header**: number, status, priority, SLA badge (*Due in 5h* / *Overdue 3h*), *Escalated* badge.
- **Evidence**: open files, verify (✓) or reject (✗ with a reason the customer sees), comment on each file (tick *Internal note* to hide it from the customer), upload while the claim is in progress, and a *Still needed* list.
- **Claim details**: the answers laid out by the claim's own form version (option labels, units, calculated values; hidden answers stay hidden).
- **Decision card**: only the actions the workflow allows this user right now: *Approve* (optional note), *Request information*, *Reject* (reason required), *Escalate*, *Assign*. Otherwise it says what the claim is waiting for.
- **Progress**: the full history, including internal steps for staff.

Rules the workflow enforces: a stage may need several different approvers; one person cannot approve two stages of the same claim; a stage may require all documents to be verified before approval.

### Dashboard
- Filters: date range, insurance type, status, product (one row, applied to everything).
- Headline: claims waiting for a decision, claims submitted, approved amount, average time to decision.
- *Where claims stand*: one bar split into approved, rejected and waiting.
- *Deadlines*: overdue and due-soon counts and the ten most urgent claims.

### Reports (Claims Officer, Organization Admin)
- Claims submitted per day, week or month, split by status, with a table view.
- Per product: claims, approval rate, average and fastest/slowest processing time, requested and approved amounts.
- *Export CSV* with the same filters.

## Organization Admin

### Products
Product list on the left, tabs on the right:

| Tab | What you set |
| --- | --- |
| Coverage | Maximum claim amount, deductible (must be lower), claim window in days, currency, name, type, status |
| Eligibility | Rules that must all be true at submission, each with its failure message; *Use the standard rules* restores the defaults |
| Documents | Required documents with accepted file types; *Always required* or *Required only when…* a condition |
| Form | A published form, plus which field holds the claim amount (number fields) and the incident date (date fields) |
| Workflow | A published workflow |

The badge shows whether the product is *Accepting claims* (active, with a form and a workflow).

### Forms (form builder)
- **Build**: drag field types from the left onto a section (or click to add), drag the ⋮⋮ handle to reorder, ↑↓ to move with the keyboard; add and reorder sections.
- **Field settings → Basics**: label, key, help text, required, limits (lengths, min/max, unit, whole numbers, date limits including *today*), choices.
- **Field settings → Logic**: *Show only when*, *Also required when* (rows of field / comparison / value, joined by all or any) and *Calculated value* (add, subtract, multiply, total of a group column, days between dates, or a JSON formula).
- **Field settings → Validation**: a pattern (regular expression) and its message for text fields, and custom checks: a condition that must hold (against a value or **another field**, e.g. *Trip end is at least Trip start*), an optional *only check when*, and the message the customer sees.
- **Problems** are found on every change and listed at the top; the fields involved turn red. A circular calculation highlights every field in the loop and blocks publishing.
- **Preview** shows the form exactly as customers see it, with *Check answers*.
- **Save draft** (Ctrl+S), **Undo/Redo** (Ctrl+Z / Ctrl+Shift+Z), **Publish** with a change note, **Versions**. If someone else saved first you are told instead of overwriting their work.
- Publishing creates a new version for new claims; claims already started keep theirs.

### Workflows (workflow builder)
- **Flow** on the left: *Claim submitted*, then each stage with its roles, approvals, SLA and routes in plain words.
- **Stage settings** on the right: name, key, instructions; who works on it (claims officer and/or reviewer); approvals needed; approval condition and its message; routes on approval (*If / Else if / Otherwise*, the last never has a condition; conditions can use claim values, flags and the answers of the forms whose products use this workflow); rejection allowed and reason required; information requests allowed; SLA hours; escalation after N hours to extra roles.
- **Try a claim**: enter an amount, insurance type, priority, flags and document status and see the path immediately.
- Renaming a stage updates every route to it; deleting a stage reconnects its incoming routes.
- Same draft, problems, undo, publish and versions behaviour as forms.

### Business rules
- Checked in order at submission. Each rule has a condition and actions: *add a flag*, *set priority*, *ask for a document*; optionally limited to some products.
- Switch rules on and off; edit; delete (with confirmation).
- Flags are what workflows route on (for example claims flagged `senior_approval` go to two reviewers).

### Users
- Search, filter by role and status, add users (name, email, temporary password, role), change roles, deactivate and reactivate. Users are never deleted, and you cannot change your own role or deactivate yourself.

### Policies
- All policies with search and filters; *Issue policy* (customer, product, dates, sum insured, insured item).

### Audit log
- Every recorded change, newest first: when, who, what, and field-level differences (`claimAmount: 100 → 450`). Filter by action and date; claim entries link to the claim.

## Super Admin

- **Organizations**: search, create an organization together with its first admin, suspend (users are signed out, no data is deleted) and reactivate.
- **Work in an organization**: from the row menu or the switcher in the top bar. The sidebar then shows that organization's screens; *Platform* switches back.

## Everyone

- **Sign in**: the eye button shows or hides the typed password. *Forgot password?* asks for the email and sends a link (in Docker it arrives in the Mailpit inbox at http://localhost:8025); the link opens *Choose a new password*, works once, expires in 30 minutes and signs the person out everywhere else.
- **Notifications** (bell): unread count, the latest ten, click to open the claim, *Mark all read*; refreshed every minute.
- **Theme**: sun/moon button, or *Settings → Appearance* for Light, Dark or System.
- **Responsive**: sidebar on laptops; a menu drawer on tablets and phones; tables scroll sideways on narrow screens.
- **Confirmations** for destructive actions use an in-app dialog that starts on *Cancel*.

## Demo data

The seed creates 3 organizations (Northwind Insurance, Harbor Mutual, Summit Assurance), 20 users, 5 products (motor, home, travel, health, motor third party) each with its own form and workflow, 6 business rules, 10 policies and 100 claims spread over five months: 36 approved, 22 rejected, 25 in review (6 escalated), 9 waiting for the customer and 8 drafts. Version 2 of the motor form and of the third-party workflow were published part-way through, so older claims show version 1.
