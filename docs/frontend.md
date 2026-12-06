# Frontend

React 19 + TypeScript + Vite 6, Tailwind CSS 4, React Router 7, TanStack Query 5, Radix primitives, dnd-kit (form builder), sonner (toasts), lucide icons. Charts are hand-made SVG.

## Folder layout

```
frontend/src
├── main.tsx              providers: theme, React Query, auth, toaster
├── App.tsx               routes (lazily loaded screens)
├── auth/                 AuthProvider (session, profile, permissions), guards, access.ts (screen → permissions)
├── layout/               AppShell, Topbar (organization switcher, bell, theme, user menu), Sidebar, navigation.ts
├── components/
│   ├── ui/               button, input/field, select, dialog, confirm-dialog, sheet, tabs, table, badge, card, pagination, feedback
│   ├── rules/            ConditionEditor (shared by forms, products, workflows, rules)
│   ├── versioning/       publish dialog, versions list, problems bar (form and workflow builders)
│   └── charts/           StatTile, SegmentedBar, StackedColumns, Meter, Legend, ChartOrTable
├── features/
│   ├── claims/           queue, claim page, my claims, new claim, claim form, evidence, decision panel, timeline
│   ├── forms/            FormRenderer, forms list, builder/ (model, expressions, canvas, settings, page)
│   ├── workflows/        model, flow view, routes editor, builder page, list
│   ├── products/ rules/ users/ policies/ organizations/ audit/ reports/
├── hooks/                useListParams (filters in the URL), useDebouncedValue, useMediaQuery
├── lib/                  api client, session storage, formatting helpers
├── pages/                login, forgot password, reset password, settings, not found
├── styles/index.css      design tokens (light and dark)
└── test/                 setup, renderPage + fakeApi helpers
```

Each feature folder holds its screens, its components and an `api.ts` with React Query hooks.

## Talking to the API

`lib/api.ts` is a thin `fetch` wrapper:

- calls `/api/...` on the same origin (Vite proxies to port 5000 in development; nginx in Docker);
- adds `Authorization: Bearer <token>` and, for a Super Admin working in an organization, `X-Organization-Id`;
- unwraps `{ success, data, meta }`; `api.page()` returns rows plus paging metadata;
- turns errors into `ApiError` with `status`, `code`, `message`, `details` and `fieldErrors` (path → message) for forms;
- a 401 fires an event that signs the user out;
- `api.blob()` downloads files and CSV with the token (no public file URLs).

**Server state** lives in React Query. Keys are grouped per feature (`["claims", "detail", id]`); mutations invalidate their group (any claim change refreshes every claim list and page). Lists keep the previous page on screen while the next loads. Retries skip 4xx errors.

## Sign-in, session and access

- **AuthProvider** keeps the token (localStorage, see the README decision on this trade-off), loads `GET /auth/me` (user, organization, permissions) and exposes `can(...permissions)`, `login`, `logout` and `switchOrganization` (Super Admin; clears cached data of the previous organization).
- **access.ts** lists which screen needs which permissions. It feeds both the routes and `canVisit()`.
- **Guards**:
  - `RequireAuth`: sends signed-out visitors to the login page, remembering where they were;
  - `RedirectIfAuthenticated`: after sign-in, goes back to the remembered page **only if the new user may open it**, otherwise to their home page;
  - `RequirePermission`: a screen outside the role redirects home with a short message; a Super Admin without an organization sees "Choose an organization".
- **Signed-out pages** share `layout/AuthLayout.tsx`. `/forgot-password` (signed-out only) posts the email and always shows *Check your email*; `/reset-password?token=…` (open even when signed in, because the link comes from an email) checks length and confirmation before posting, signs out a session in this browser after success and explains a used or expired link with *Request a new link*. Password boxes use `PasswordInput` (the eye button) from `components/ui/input.tsx`.
- **Navigation** (`layout/navigation.ts`) builds the sidebar from permissions and role; labels follow the job (*Intake queue* for officers, *Review queue* for reviewers).

These checks only shape the interface; the API authorizes every request.

## Routing and loading

Every screen is `lazy()`-loaded behind one `Suspense` in the shell, so signing in does not download the builders or the form engine. The main bundle holds React, the router, React Query and Radix; screens are 2–35 KB gzipped each.

## Design system and theming

- **Tokens** in `styles/index.css`: surface, foreground, muted, border, primary (teal), accent, status colours (success, warning, danger, info) and chart colours, each defined for light and dark. Components use token classes (`bg-surface`, `text-muted-foreground`), so dark mode is one class on `<html>`.
- **ThemeProvider**: light, dark or system; saved in localStorage; a script in `index.html` applies it before the first paint (no flash).
- **Components** follow shadcn-style patterns: `cva` variants, `cn()` class merging, Radix for menus, dialogs, tabs and sheets (focus trapping, keyboard support).
- **Responsive**: sidebar from 1024 px; below that a drawer; tables scroll sideways; dialogs become bottom sheets on phones; multi-column layouts collapse.
- **Accessibility**: labelled fields with error text linked by `aria-describedby`, `aria-invalid` on bad inputs, skip link, focus rings, icons beside colour for statuses, confirmation dialogs that start on *Cancel*.

## Filters in the URL

`useListParams(keys)` reads and writes filters, sort and page in the query string. Changing a filter resets to page 1; empty values are removed. A filtered list survives reloads and works as a link. The dashboard and reports share the same filters.

## The form renderer

`features/forms/FormRenderer.tsx` renders any form definition with the shared `FormRuntime`:

- sections and fields appear only when visible; required stars follow `requiredWhen`;
- calculated fields are read-only outputs recomputed on every change;
- repeatable groups render one card per row with add and remove;
- file fields delegate to a `renderFile` prop (uploads on the claim page, a placeholder in the builder preview);
- errors are passed in by answer path and shown under their field; ids are derived from paths so the page can focus the first error.

The claim form (`ClaimFormPage.tsx`) runs `validateSubmission` in draft mode on every change and in submit mode on submit. Autosave runs 800 ms after typing stops, only when the draft check passes, and skips saves when nothing changed.

## The form builder

`features/forms/builder/`:

| File | Role |
| --- | --- |
| `model.ts` | Pure edits on the schema: create, insert, move, nudge, duplicate, rename key (updates references), set property, sections; `issueTargets` maps analyzer problems to field keys |
| `expressions.ts` | Converts simple condition rows and calculation choices to expressions and back; anything else stays JSON |
| `useHistory.ts` | Undo/redo stack |
| `Canvas.tsx` | Palette and sections with dnd-kit (draggable palette items, sortable fields, droppable sections) |
| `FieldSettings.tsx` / `editors.tsx` | Settings panel: basics, logic, options, calculations |
| `FormBuilderPage.tsx` | State, drag handling, live analysis, preview, save (revision), publish, versions, shortcuts |

Every edit is a pure function on the JSON, so undo is a stack of previous schemas and the edits are tested without a browser. `analyzeFormSchema` runs on every change; publishing is disabled while problems exist.

## The workflow builder

`features/workflows/`: `model.ts` (add, update, rename with route updates, remove with reconnection, move), `parts.tsx` (flow view, routes editor, conditions in words), `WorkflowBuilderPage.tsx` (stage settings, live `analyzeWorkflow`, simulator using the shared `simulateWorkflow`, save and publish).

## Condition editor

`components/rules/ConditionEditor.tsx` edits any condition as rows of *target / comparison / value*, joined by all or any. Targets are form fields (`fieldTargets`) or claim variables (`catalogTargets` from the shared catalog), with dropdowns for known values (insurance types, priorities). Shapes the rows cannot show open in a JSON editor that validates as you type.

## Charts

`components/charts/charts.tsx`: hand-made SVG, no library.

- Colours: three categorical slots validated for colour-blind separation and contrast against the light and dark surfaces; each status keeps its colour everywhere (Approved is slot 1).
- Thin bars with a 4 px rounded end and a 2 px gap between stacked segments; solid hairline grid.
- A legend for every multi-series chart, hover and keyboard tooltips per column, and a *Show table* view, so no value depends on colour or hovering.

## Testing

Vitest + Testing Library + jsdom.

- `test/render.tsx`: `renderPage(element, { path, route })` mounts a page with the real providers and the sign-in guard; `fakeApi({ "GET /claims": () => ok(...) })` answers requests and records them (unknown routes return 404 so unexpected calls fail loudly).
- `test/setup.ts`: jest-dom matchers, `matchMedia` and `scrollIntoView` stand-ins, cleanup.
- Covered: sign-in and guards, access rules, API client, navigation, claim screens and decisions, the claim form (autosave, checks, server errors), renderer, builder model and pages, products, rules, users, dashboard, reports, audit log, organizations, notifications, confirmation dialog.

Run: `npm test -w claim-hub-frontend`.
