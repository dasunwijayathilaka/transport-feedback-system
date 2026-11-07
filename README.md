<p align="center">
  <img src="docs/readme/hero-banner.png" alt="Transport Feedback System — role-based public transport feedback platform" width="100%" />
</p>

<h1 align="center">Transport Feedback System</h1>

<p align="center">
  A full-stack public transport feedback platform for passengers, transport staff, and administrators.<br />
  Built to demonstrate secure workflows, role-based authorization, PostgreSQL integrity, and systematic software QA.
</p>

<p align="center">
  <img alt="React 19" src="https://img.shields.io/badge/React-19-087ea4?style=flat-square&logo=react&logoColor=white" />
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-3178c6?style=flat-square&logo=typescript&logoColor=white" />
  <img alt="Express 5" src="https://img.shields.io/badge/Express-5-222222?style=flat-square&logo=express&logoColor=white" />
  <img alt="PostgreSQL 16" src="https://img.shields.io/badge/PostgreSQL-16-336791?style=flat-square&logo=postgresql&logoColor=white" />
  <img alt="Vitest" src="https://img.shields.io/badge/Vitest-42%2F42_passed-16803c?style=flat-square&logo=vitest&logoColor=white" />
  <img alt="License MIT" src="https://img.shields.io/badge/License-MIT-0b628f?style=flat-square" />
</p>

<p align="center">
  <a href="#overview">Overview</a> ·
  <a href="#feature-highlights">Features</a> ·
  <a href="#product-showcase">Showcase</a> ·
  <a href="#getting-started">Setup</a> ·
  <a href="#quality-assurance">QA</a> ·
  <a href="#security-and-data-isolation">Security</a> ·
  <a href="#technical-documentation">Docs</a>
</p>

---

## Overview

**Transport Feedback System** is QA portfolio project **08 of 10**. It allows passengers to rate journeys on real departures, monitor feedback responses, and review an activity timeline. Transport staff handle reports with a controlled response workflow, while administrators manage routes, departures, and user access.

The most important rules are enforced on the **server and in PostgreSQL**, not merely by hiding buttons in the browser. This includes feedback ownership, time windows, uniqueness, valid status transitions, and user access permissions.

| Key capability | Implementation |
| --- | --- |
| Three user roles | Passenger, transport staff, administrator |
| Passenger reporting | 1–5 star rating, category, comment, activity history |
| Submission window | Departed trips only; within 14 days, based on server time |
| Response lifecycle | `open → acknowledged → resolved`, with permitted reopen transitions |
| Administration | Route/trip timetable and user lifecycle management |
| Quality assurance | Integration tests, security tests, UI verification, documented test scenarios |
| Isolation | Dedicated development/test PostgreSQL databases and guarded test reset |

## Product Showcase

<p align="center">
  <img src="docs/readme/product-showcase.png" alt="Transport Feedback — overview collage of login, admin dashboard, routes, user management, passenger view, and staff workflow" width="100%" />
</p>

> **Visual note:** The banner and showcase above are designed promotional composites based on the app's UI. The original, unretouched test-evidence screenshots are available in the [Screenshot Gallery](#screenshot-gallery) and [`docs/screenshots/`](docs/screenshots/).

## Feature Highlights

### Passenger experience

- Browse routes and their actual or scheduled departures.
- Submit a **1–5 star** rating with a category and comment, on an eligible departed trip and within **14 days** of departure.
- Submit no more than **one feedback entry per passenger per trip**; duplicate submissions are rejected by the server/database.
- View **only their own** feedback records, including official responses and activity history.
- Edit rating, category, and comment while the feedback is still `open`; edits are restricted after acknowledgment.

### Staff experience

- View the network-wide feedback inbox with free-text search, filters, and pagination.
- Write an official response and move feedback through permitted status transitions.
- Track events such as creation, response, and status changes in the audit trail.
- Follow status rules enforced server-side, including the requirement for a written response when acknowledging or resolving.

### Administrator experience

- Access network feedback reporting and route-level performance.
- Create and manage transport routes and departures.
- Create users, manage roles, and deactivate/reactivate accounts.
- Revoke active sessions when accounts are deactivated.

### Feedback lifecycle

```text
Passenger submits feedback
          |
          v
         OPEN
          |
          | Staff writes an official response
          v
     ACKNOWLEDGED <-------- RESOLVED
          |      \          ^
          |       \ resolve  |
          |        ----------+
          v
        OPEN   (reopen)
```

Allowed transitions include `open → acknowledged`, `acknowledged → resolved`, `acknowledged → open`, and `resolved → acknowledged`. Illegal or same-status transitions are rejected by the server.

## Technology Stack

| Layer | Technology |
| --- | --- |
| Runtime | Node.js 20.19+ (ESM) |
| Frontend | React 19, React Router 7, TypeScript, Vite, custom CSS |
| Backend/API | Express 5, Zod validation, Helmet, express-rate-limit |
| Data | PostgreSQL 16 via `pg` and parameterized SQL (no ORM) |
| Authentication | Cookie/session authentication; scrypt-based password hashing |
| Test automation | Vitest, Supertest, browser E2E script |
| Documentation | Test plan, test cases, results, bug reports, security notes, API reference |

## Architecture

```text
transport-feedback/
├── client/
│   └── src/
│       ├── components/          # Shared layout, components, charts
│       ├── pages/               # Dashboard, routes, feedback, login, users
│       ├── api.ts               # Client/server API integration
│       └── auth.tsx             # Client-side session state
├── server/
│   ├── app.ts                   # Middleware, routing, errors, SPA handling
│   ├── config.ts                # Environment validation
│   ├── db/                      # PostgreSQL pool, migration, seed
│   ├── lib/                     # Access rules, password/session helpers
│   ├── middleware/              # Auth, security, error handling
│   ├── modules/                 # Auth, catalog, feedback, dashboard routes
│   └── tests/                   # Four integration test suites
├── migrations/
│   └── 0001_init.sql            # Initial relational schema
├── scripts/                     # Dev and browser testing utilities
├── docs/
│   ├── screenshots/             # Ten original UI evidence screenshots
│   └── readme/                  # Designed README banner and showcase
├── .env.example                 # Empty-safe environment template
├── README.md
└── LICENSE
```

The API uses consistent JSON envelopes such as `{ data, meta? }` and `{ error: { code, message, details? } }`.

## Getting Started

### Requirements

- Node.js **20.19+** and npm
- PostgreSQL **16**
- Two **separate** PostgreSQL databases and appropriately scoped database users: one for development, one for testing

### Local installation (Windows PowerShell)

```powershell
npm.cmd ci
Copy-Item .env.example .env
```

Edit the private `.env` file locally. Supply **your own** credentials and values:

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Development PostgreSQL connection URL |
| `TEST_DATABASE_URL` | Dedicated, isolated test PostgreSQL connection URL |
| `SESSION_SECRET` | Cryptographically random secret used by sessions |
| `ADMIN_PASSWORD` | New, strong password (minimum 16 characters) required for initial seeding |
| `NODE_ENV` | Local development environment (for example, `development`) |
| `PORT` / `APP_ORIGIN` | Local server port and origin as required by `server/config.ts` |

**Never commit or share `.env`, user passwords, connection URLs with real passwords, or API tokens.** The `.env.example` template intentionally contains no real database credentials. User credentials from one local installation are not distributed with the repository.

For a **fresh, isolated development database only**:

```powershell
npm.cmd run migrate
npm.cmd run seed
npm.cmd run dev
```

> **Important:** Do not rerun the seed or database reset scripts against an existing populated database. Verify that the environment points to the intended project-specific database first. The test setup has explicit database identity protection.

The locally verified development URLs are:

- Frontend: `http://127.0.0.1:5178/`
- API: `http://127.0.0.1:3008/`

Seed-created local demonstration identities include `admin@transit.local`, `staff@transit.local`, `staff2@transit.local`, `passenger@transit.local`, and `passenger2@transit.local`. Their actual passwords are **not published**.

### Useful commands

| Command | Function |
| --- | --- |
| `npm.cmd run dev` | Start development API and Vite frontend |
| `npm.cmd run typecheck` | Run server and client TypeScript checks |
| `npm.cmd run build` | Build the server and browser application |
| `npm.cmd test` | Run the isolated integration test suite |
| `npm.cmd run migrate` | Apply the development database migration |
| `npm.cmd run seed` | Seed an **empty, intended** development database |
| `npm.cmd start` | Launch the compiled production build |

The repository also includes `scripts/e2e-ui.mjs` for browser-level test scenarios; see the test documentation before running it.

## Quality Assurance

### Independently verified on Windows — November 7, 2026

| Check | Recorded result |
| --- | --- |
| TypeScript typecheck | Passed |
| Production build | Passed |
| npm dependency audit | **0 reported vulnerabilities** at verification |
| Integration test suite | **42 / 42 passed**, four suites |
| Local backend/frontend listeners | Both verified on `127.0.0.1` |
| Development database | Unchanged by isolated test suite (fingerprint verified) |
| UI smoke checks | Admin and passenger screens manually reviewed |
| GitHub pre-publish secret scan | No findings in staged files / initial Git history |

### Automated test coverage

| Suite | Passed tests |
| --- | ---: |
| Authentication | 9 |
| Security and authorization | 10 |
| Feedback | 11 |
| Catalog and dashboard | 12 |
| **Total** | **42** |

The documentation also describes **33 browser E2E checks** from an earlier test environment. Those historical results are retained as prior evidence and **were not rerun as part of the November 7 Windows verification**. See [`docs/test-results.md`](docs/test-results.md) for scope and historical dates.

## Security and Data Isolation

This application demonstrates layered security controls:

- **Authentication and authorization:** role-based access controls for administrators, staff, and passengers.
- **Owner-based isolation:** passenger feedback records are restricted server-side; unauthorized record lookups do not expose another passenger's data.
- **Input protection:** Zod input validation, parameterized SQL, and normalized error responses.
- **Session and browser controls:** CSRF protection, rate limits, secure HTTP response headers, and session revocation on deactivation.
- **Business invariants:** 14-day server-clock submission window, database-backed uniqueness, and explicit feedback status transitions.
- **Safer development:** frontend and backend bind to `127.0.0.1` in the verified local configuration.
- **Test isolation:** separate database roles and databases; destructive test resets require identity verification.
- **Secret hygiene:** private `.env` excluded from Git, sanitized `.env.example`, and Gitleaks scans before publication.

These are **implemented and tested controls**, not a guarantee that a locally developed demo is production-ready. Review deployment security, TLS, secret management, backups, and monitoring before any production use.

See [`docs/security.md`](docs/security.md) and [`docs/known-issues.md`](docs/known-issues.md).

## Screenshot Gallery

The images below are the **original application screenshots captured for the QA portfolio** (not the designed promotional composites above).

| Admin dashboard | Route management |
| :---: | :---: |
| ![Admin dashboard](docs/screenshots/admin-dashboard.png) | ![Admin route creation](docs/screenshots/admin-route-created.png) |

| User management | Passenger feedback |
| :---: | :---: |
| ![User management](docs/screenshots/admin-users.png) | ![Passenger rating](docs/screenshots/passenger-entry.png) |

| Passenger response | Staff feedback list |
| :---: | :---: |
| ![Passenger response](docs/screenshots/passenger-responded.png) | ![Staff feedback list](docs/screenshots/staff-list.png) |

| Staff acknowledgment | Staff resolution |
| :---: | :---: |
| ![Staff acknowledgment](docs/screenshots/staff-acknowledged.png) | ![Staff resolution](docs/screenshots/staff-resolved.png) |

| Staff filtering | Deactivated login safeguard |
| :---: | :---: |
| ![Staff filtering](docs/screenshots/staff-filtered.png) | ![Deactivated account login](docs/screenshots/login-refused.png) |

## Technical Documentation

| Reference | Description |
| --- | --- |
| [API reference](docs/api.md) | API endpoints and response conventions |
| [Test plan](docs/test-plan.md) | Coverage, methodology, and exit criteria |
| [Test cases](docs/test-cases.md) | Authentication, security, domain, catalog, and browser scenarios |
| [Test results](docs/test-results.md) | Recorded validation evidence and earlier E2E runs |
| [Security notes](docs/security.md) | Authentication, CSRF, authorization, and hardening details |
| [Bug reports](docs/bug-reports.md) | Issues found and addressed during development |
| [Known issues and scope](docs/known-issues.md) | Known limitations and out-of-scope behavior |

## Portfolio Context

This repository is **project 08** in a multi-project software engineering and QA portfolio. It uses an independent application and database, allowing authentication, data correctness, security regression tests, and browser workflows to be assessed in isolation.

## License

Licensed under the [MIT License](LICENSE). Copyright © 2026 **dasunwijayathilaka**.

---

<p align="center"><strong>Designed, tested, and documented as a software QA portfolio project.</strong></p>
