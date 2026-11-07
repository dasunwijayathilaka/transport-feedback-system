# Transport Feedback System

## 1. Project Overview

A public-transport passenger-feedback platform with a **server-enforced feedback lifecycle and
reporting window**: passengers rate trips that actually departed — once, within 14 days — and may
edit only while their entry is still `open`; staff acknowledge or resolve with an official
response the passenger can read; every status move, ownership check and window rule is decided on
the server from the database, never from what the browser believes.

This is portfolio project 8 of 10. It reuses the verified engineering patterns of projects 1–7
(Express 5 + Zod + PostgreSQL, React 19 SPA, Vitest integration tests, headless-browser E2E)
but has an **independent database, business rules, tests, and documentation**.

**Roles:** `passenger` (rate departed trips, edit own open entries, read staff responses),
`staff` (network-wide list, respond, walk the status lifecycle), `admin` (everything + timetable
and user management).

## 2. Features

**Passenger**
- Rates a trip (1–5 stars + category + comment) **from the moment of departure until 14 days
  after it** — earlier or later is **409** against the server clock, and the feedback window is
  closed for good after that
- **One rating per trip**: a duplicate insert hits a unique key and is turned into **409**
- Sees only their own entries in their dashboard; anyone else's feedback id is **404
  server-side**, never 403, so UUIDs cannot be probed
- Can edit rating/category/comment **only while the entry is `open`** — once staff acknowledge,
  edits are **409**
- Reads the official response and the full activity trail

**Staff / Admin**
- List with filters (status, rating, category, free text), scope (*everyone's / mine*),
  newest-first, paginated with honest totals
- **Official response travels with the status**: acknowledging or resolving without written
  words is **400**, so the passenger always gets an explanation
- **Lifecycle**: `open → acknowledged → resolved`, `acknowledged → open` (reopen),
  `resolved → acknowledged`. Anything else — including same-status — is **409**
- Activity trail records `created` / `responded` / `status_changed` with actor names

**Admin** — everything above, plus the timetable (routes + departures) and user management
(create, deactivate with immediate session revocation).

**Server-enforced invariants (never trusted to the client)**
- The **14-day window** is computed from `trips.departs_at` against the server clock
- **One-per-trip** is a database unique constraint, not an application check
- **Ownership** resolves to 404 for entries the caller may not see; role checks run before
  ownership on staff-only fields (403)
- **Illegal transitions** and edits-after-acknowledgment are 409; response-required is 400
- Route codes are **case-insensitively unique**; routes are retired via `is_active`, never
  deleted, so history survives

## 3. Technology Stack

| Layer | Choice |
| --- | --- |
| Runtime | Node.js ≥ 20.19 (ESM) |
| API | Express 5, Zod validation, Helmet, express-rate-limit, cookie-session auth |
| Database | PostgreSQL 16 (`pg`, parameterised SQL only — no ORM) |
| Frontend | React 19 + React Router 7, hand-rolled CSS design system, Vite build |
| Tests | Vitest 5 + Supertest (42 integration cases), Playwright (33 browser checks) |
| Passwords | scrypt from `node:crypto` (N=16384, r=8, p=1) |

## 4. Getting Started

### Prerequisites

- Node.js 20.19+ and npm
- PostgreSQL 16
- Separate development and test databases

### Windows PowerShell

```powershell
npm ci
Copy-Item .env.example .env
```

Configure the private `.env` file with:

- `DATABASE_URL` ? development database connection
- `TEST_DATABASE_URL` ? separate test database connection
- `SESSION_SECRET` ? cryptographically random value (32+ characters)
- `ADMIN_PASSWORD` ? strong password (16+ characters) required for seeding
- `NODE_ENV=development` and the appropriate local origin/port

**Never commit `.env`, API keys, database passwords, session secrets, or demo credentials.**

For a new, isolated database installation only:

```powershell
npm run migrate
npm run seed
npm run dev
```

Do not rerun the seed against an already-populated database.
The seed creates initial demonstration accounts. Change or rotate their
credentials before normal use; no working passwords are distributed
through this repository.

Local development uses the frontend at `http://127.0.0.1:5178/`
and the API on `127.0.0.1:3008`.

### Demo Account Roles

| Email | Role |
| --- | --- |
| `admin@transit.local` | Admin |
| `staff@transit.local` | Staff |
| `staff2@transit.local` | Staff |
| `passenger@transit.local` | Passenger |
| `passenger2@transit.local` | Passenger |

The included `.env.example` is intentionally free of actual credentials.

## 5. Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | API (tsx watch) + Vite dev server together |
| `npm run typecheck` | `tsc --noEmit` for **both** the server and client tsconfigs |
| `npm run build` | typecheck → emit server to `dist/` → bundle SPA to `client/dist/` |
| `npm start` | run the production build (`node dist/server/index.js`) |
| `npm test` | Vitest integration suite (42 cases, real HTTP + real PostgreSQL) |
| `npm run migrate` / `npm run migrate:test` / `npm run seed` | schema and demo data |
| `node scripts/e2e-ui.mjs <baseURL>` | browser E2E (33 checks) — see §7 |

## 6. Architecture

```
server/
  app.ts                 # middleware order: helmet → cors → json → cookies → CSRF →
                         # rate limits → session → routers → static SPA → errors
  config.ts              # zod-validated env; test/prod/dev switches
  db/{pool,migrate,seed}.ts
  lib/{errors,access,validate,pagination,password,session}.ts
  middleware/{auth,error,security}.ts
  modules/
    auth/routes.ts       # login/logout/me, admin user management
    catalog/routes.ts    # routes, trips, mode enum (timetable)
    feedback/routes.ts   # list/detail/create/patch + activity trail
    dashboard/routes.ts  # role-scoped overview + route performance
  tests/                 # helpers + 4 suites (auth, security, feedback, catalog)
client/src/
  pages/                 # Dashboard, Routes, RouteDetail, Feedback, FeedbackDetail, Users, Login
  components/            # Layout, ui (badges/modal/pagination/…), charts
  api.ts, auth.tsx, types.ts
migrations/0001_init.sql # users, sessions, routes, trips, feedback, feedback_events
scripts/e2e-ui.mjs       # browser E2E with marker-based self-cleanup
```

JSON everywhere is the envelope `{ data, meta? }` or `{ error: { code, message, details? } }`.

## 7. Verification and QA Evidence

### Verified on Windows ? 2026-11-07

- TypeScript validation: `npm run typecheck` passed.
- Production build: `npm run build` passed.
- Dependency audit: `npm audit` reported 0 vulnerabilities.
- Integration testing: **42/42 tests passed across 4 suites**.
  - Authentication: 9 tests
  - Security: 10 tests
  - Feedback domain: 11 tests
  - Catalog and dashboard: 12 tests
- Development database: initial migration applied and demo data seeded.
- Test database: independently configured with an identity guard.
- The development database fingerprint was unchanged after testing.
- Actual frontend/backend listeners were verified as localhost-only.
- Admin and passenger interfaces were manually checked in the browser.

The separate browser E2E suite contains 33 checks, as documented
in `docs/test-cases.md`. Its earlier recorded results are retained
in the project documentation; it has **not been rerun as part of the
2026-11-07 Windows verification**.

## 8. Security and Database Isolation

- Role-based access control for admin, staff, and passenger accounts.
- Server-side ownership checks, lifecycle validation, and input validation.
- CSRF protection, rate limiting, security headers, and session handling.
- Password hashing using the application's scrypt implementation.
- Separate PostgreSQL development/test databases and limited roles.
- Test schema reset is guarded by expected database and role identity.
- Frontend and backend development listeners bind to `127.0.0.1`.
- Private `.env` is ignored by Git; `.env.example` contains no credentials.
- Secret scanning is performed before GitHub publication.

See [Security Notes](docs/security.md) for implementation details.

## 9. Screenshots

Screenshots below illustrate the application's demo workflows.

| **Admin dashboard** | **Admin route management** |
| --- | --- |
| ![Admin dashboard](docs/screenshots/admin-dashboard.png) | ![Admin route management](docs/screenshots/admin-route-created.png) |

| **Admin user management** | **Passenger feedback** |
| --- | --- |
| ![Admin user management](docs/screenshots/admin-users.png) | ![Passenger feedback](docs/screenshots/passenger-entry.png) |

| **Passenger staff response** | **Staff feedback list** |
| --- | --- |
| ![Passenger staff response](docs/screenshots/passenger-responded.png) | ![Staff feedback list](docs/screenshots/staff-list.png) |

| **Staff filtering** | **Staff acknowledged feedback** |
| --- | --- |
| ![Staff filtering](docs/screenshots/staff-filtered.png) | ![Staff acknowledged feedback](docs/screenshots/staff-acknowledged.png) |

| **Staff resolved feedback** | **Access-control validation** |
| --- | --- |
| ![Staff resolved feedback](docs/screenshots/staff-resolved.png) | ![Access-control validation](docs/screenshots/login-refused.png) |

All images are stored locally under [`docs/screenshots/`](docs/screenshots/).

## 10. QA and Technical Documentation

| Document | Purpose |
| --- | --- |
| [API Reference](docs/api.md) | API routes and request/response contracts |
| [Security Notes](docs/security.md) | Security controls and limitations |
| [Test Plan](docs/test-plan.md) | Test approach and scope |
| [Test Cases](docs/test-cases.md) | Integration and E2E scenarios |
| [Test Results](docs/test-results.md) | Recorded test evidence |
| [Bug Reports](docs/bug-reports.md) | Documented defects and fixes |
| [Known Issues](docs/known-issues.md) | Scope limits and known issues |

Historical test reports may describe earlier environments or dates.
The verification section above distinguishes what was rerun locally.

## 11. License

Licensed under the [MIT License](LICENSE).

Copyright (c) 2026 dasunwijayathilaka.
