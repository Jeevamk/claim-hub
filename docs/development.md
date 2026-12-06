# Development guide

How to run, change, test and ship ClaimHub.

## Requirements

- Node.js 20 or newer (CI uses 22) and npm 10
- Docker Desktop (for MongoDB locally, or for the whole stack)

## Run it

### Everything in Docker

```bash
cp .env.example .env
docker compose up --build
```

Open http://localhost:8080. Services: `mongo` (replica set), `seed` (runs once on an empty database, then exits), `api`, `web` (nginx serving the app and forwarding `/api`).

| Task | Command |
| --- | --- |
| Status | `docker compose ps` |
| Follow the API log | `docker compose logs -f api` |
| Database log (kept out of `up` output) | `docker compose logs mongo` |
| Rebuild one service after a change | `docker compose up -d --build web` |
| Stop, keep data | `docker compose down` |
| Stop and delete data (next start re-seeds) | `docker compose down -v` |

### Local development (hot reload)

```bash
npm install
docker compose up -d mongo                    # database only
cp backend/.env.example backend/.env          # points at the local database
cp frontend/.env.example frontend/.env
npm run seed                                  # wipes and fills the database in backend/.env
npm run dev                                   # API :5000 + web :5173
```

`npm run seed` replaces all data in the database named in `backend/.env`; check `MONGODB_URI` before running it.

## Scripts

| Root command | What it does |
| --- | --- |
| `npm run dev` | API (`tsx watch`) and web (Vite) together |
| `npm test` | Shared, backend and frontend tests |
| `npm run typecheck` | `tsc --noEmit` on every package and its tests |
| `npm run build` | Production builds of every package |
| `npm run seed` | Reset the database to the demo data |

Per package: `npm run <script> -w @claimhub/shared | claim-hub-backend | claim-hub-frontend`. The backend and frontend scripts build the shared package first, so its changes are always picked up.

## Project conventions

- **TypeScript strict everywhere**; no `any` in application code.
- **Validation at the edge**: every route validates body, query and params with Zod; services receive typed, parsed input.
- **Services hold the logic**; controllers only translate HTTP. Tests and the seeder call services directly.
- **Permissions, not roles**, in routes and in the UI (`authorize("x:y")`, `can("x:y")`).
- **Never filter by organization by hand**; the tenant plugin does it. Use `runAsSystem` / `runInOrganization` only in trusted internal code.
- **Errors**: throw `AppError(status, CODE, message, details?)`; the handler formats it.
- **Multi-document writes** go in `transaction(...)`, with their audit entries and notifications.
- **Frontend data** goes through a React Query hook in the feature's `api.ts`; mutations invalidate their query group.
- **Comments explain why**, not what.
- **Commits**: small, one concern each, conventional prefixes (`feat:`, `fix:`, `test:`, `refactor:`, `docs:`, `build:`, `ci:`).

## Common tasks

### Add an API module

1. `backend/src/modules/<name>/` with `*.model.ts` (spread `organizationField` into the schema and add `tenantPlugin`), `*.validation.ts`, `*.service.ts`, `*.controller.ts`, `*.routes.ts`.
2. Routes: `authenticate`, `requireOrganization`, `authorize("<permission>")`, `validate({...})`.
3. Mount in `backend/src/app.ts`.
4. Tests in `backend/tests/<name>.test.ts` using the helpers (`createTwoOrganizations`, `as(user)`): cover permissions per role and that organization B cannot see organization A's records.

### Add or change a permission

1. Add the name to `PERMISSIONS` in `packages/shared/src/auth.ts`.
2. Grant it in `ROLE_PERMISSIONS` in `backend/src/modules/auth/permissions.ts`.
3. Use it in routes (`authorize`) and, for screens, in `frontend/src/auth/access.ts` and `layout/navigation.ts`.
4. Update `backend/tests/permissions.test.ts`.

### Add a screen

1. Create it under `frontend/src/features/<feature>/` with its hooks in `api.ts`.
2. Add its path and permissions to `SCREEN_ACCESS` in `frontend/src/auth/access.ts`, and its element to `SCREENS` in `App.tsx` (TypeScript errors until both match), lazily imported.
3. Add a sidebar item in `layout/navigation.ts` if it needs one.
4. Test with `renderPage` and `fakeApi` from `src/test/render.tsx`.

### Add a form field type

1. Schema in `packages/shared/src/forms/schema.ts`, value checks in `engine.ts` (`checkLeaf`), analysis rules in `analyze.ts` if any, and tests in `packages/shared/tests`.
2. Input in `frontend/src/features/forms/FormRenderer.tsx`, display in `features/claims/ClaimAnswers.tsx`, defaults in `features/forms/builder/model.ts` (`createField`), settings in `FieldSettings.tsx`, an icon in `Canvas.tsx`.

### Add a rule operator or claim variable

- Operator: `packages/shared/src/expressions/operators.ts` (spec and implementation) plus tests.
- Variable: `CLAIM_CONTEXT_VARIABLES` or `WORKFLOW_CONTEXT_VARIABLES` in `rules/claimContext.ts`, and fill it in `backend/src/modules/claims/claim.context.ts`. The condition editors offer it automatically.

### Change the demo data

Edit `backend/src/seed/catalog.ts` (organizations, people, forms, workflows, products, rules) or the claim scenarios in `seeder.ts`; `backend/tests/seed.test.ts` checks the totals the brief requires.

## Testing

| Package | Tools | Notes |
| --- | --- | --- |
| shared | Vitest | Pure unit tests |
| backend | Vitest, Supertest, mongodb-memory-server | Real HTTP and a real in-memory replica set; each file has its own database; collections are emptied after each test |
| frontend | Vitest, Testing Library, jsdom | Pages rendered with real providers; `fakeApi` answers and records requests |

```bash
npm test                                         # everything
npm test -w claim-hub-backend                    # one package
npx vitest run tests/claims.test.ts              # one file (inside the package folder)
npx vitest run -t "assigns to someone"           # tests whose name matches
npm run test:watch -w claim-hub-backend          # watch mode
```

The first backend run downloads a MongoDB binary (cached afterwards).

## Continuous integration

`.github/workflows/ci.yml` runs on pushes to `main` and on pull requests:

1. **Type check, test and build**: `npm ci`, `npm run typecheck`, `npm test`, frontend production build (Node 22; the test MongoDB binary is cached).
2. **Docker images**: builds the API and web images (not pushed), with layer caching.

## Deployment notes

- Set a strong `JWT_SECRET`, `NODE_ENV=production`, the real `CLIENT_URL`, and `TRUST_PROXY` to the number of proxies in front of the API.
- MongoDB must be a replica set (Atlas is).
- Build the web image with `--build-arg VITE_SHOW_DEMO_LOGINS=false` so the login page hides the demo accounts.
- Uploaded files live in `UPLOAD_DIR` (a volume in Docker); back it up with the database, or add an object-storage driver behind `FileStorage`.
- One API instance is assumed for SLA escalation (see backend docs).

## Troubleshooting

| Problem | Fix |
| --- | --- |
| `error during connect ... dockerDesktopLinuxEngine` | Start Docker Desktop and wait for "Engine running" |
| `port is already allocated` | Change `WEB_PORT` in `.env`, or stop a local MongoDB on 27017 |
| `Set JWT_SECRET in .env` | Run `cp .env.example .env` |
| API: "Transaction numbers are only allowed on a replica set" | Use the Docker MongoDB (replica set) or Atlas, not a standalone `mongod` |
| API: "Invalid environment configuration" | The message lists each bad variable; compare with `backend/.env.example` |
| Login works but every page is empty | The database is empty: run `npm run seed` (local) or `docker compose down -v && docker compose up` |
| A screen sends you to your home page | It is not part of your role; sign in with an account that has the permission |
| Frontend tests: "Not implemented: navigation" / `scrollIntoView` | jsdom limits; stub the call in the test (see `test/setup.ts`) |
| Windows: `spawn UNKNOWN` or `ENOTEMPTY` in backend tests | Re-run; antivirus or file locks can interrupt the in-memory database |
