# Test Plan — Transport Feedback System

## 1. Scope and goals

Verify that the three roles can complete their real work through the public interfaces, and
that every server-enforced invariant holds **regardless of what the client sends**:

1. Authentication & session lifecycle (login, logout, throttling, deactivation).
2. RBAC: passenger vs staff vs admin capabilities.
3. Cross-tenant isolation (IDOR): feedback entries, dashboards, activity trails.
4. The **14-day feedback window** and **one-rating-per-trip** rule against the server clock.
5. Lifecycle correctness: legal/illegal status transitions, response-required-before-status,
   owner edits locked after acknowledgment.
6. Catalog integrity: case-insensitive unique route codes, validation, retire-not-delete.
7. Input validation, error hygiene, security headers, CSRF.
8. Browser-level flows for all roles through the production build.

## 2. Test strategy (three layers)

| Layer | Tool | Target | Entry point |
| --- | --- | --- | --- |
| Integration | Vitest 5 + Supertest | Real Express app over real HTTP against a **real PostgreSQL test database** (`transit08_feedback_test`, schema recreated per run) | `npm test` |
| Production smoke | curl | Built server (`NODE_ENV=production`, port 3008): headers, content types, SPA fallback, 401/403/429 | see `test-results.md` |
| Browser E2E | Playwright (Chromium, headless) | Production build through the real UI: admin, staff, passenger, guard | `./run-p8-e2e.sh http://localhost:3008` |

No mocks anywhere: tests exercise the same routers, middleware, SQL and password hashing
that ship. The suite runs serially (`fileParallelism: false`) so database state is
deterministic.

## 3. Fixtures

- `server/tests/setup.ts` marks the run as test so `config.ts` selects `TEST_DATABASE_URL`
  and raises rate limits (the suite logs in many times without weakening production limits).
- `server/tests/global-setup.ts` drops and recreates the test schema before the suite.
- `server/tests/helpers.ts` builds the app, logs in once per role, and creates on-demand
  routes/trips/feedback with **unique suffixes** so parallel-safe re-runs never collide.

## 4. Layers and coverage

**Layer 1 — integration (`npm test`, 42 cases in 4 suites)**

| Suite | Cases | Focus |
| --- | --- | --- |
| `auth.test.ts` | 9 | login/logout/`me`, constant-shape 401, validation, session revocation on deactivation, admin user CRUD, self-protection rules, RBAC on `/users` |
| `security.test.ts` | 10 | CSRF header + Origin rules, security headers, cookie flags, 404-not-403 isolation, login limiter, malformed JSON, payload limits |
| `feedback.test.ts` | 11 | window boundaries, one-per-trip, validation, response-required, legal/illegal lifecycle, edit lock, staff-only fields, activity trail, scoping/filters/pagination |
| `catalog.test.ts` | 12 | browse vs create RBAC, case-insensitive uniqueness, validation, 404s, aggregates, trips + `myRating`, retire-not-delete, mode enum, dashboard scoping |

**Layer 2 — production smoke**: headers/CSP/content types/SPA fallback, unauth 401, CSRF
403, login limiter 429 (keyed per IP+email), plus the domain rules (window, one-per-trip,
response-required, illegal moves, ownership 404s) replayed against the live production
process with curl.

**Layer 3 — browser E2E (33 checks)**: a marker-based lifecycle through the real UI —
admin timetable set-up → passenger rates and edits an open entry → staff acknowledges with a
written response → passenger sees the response and loses the edit button → staff resolves →
filters prove the state → admin creates and deactivates a user → the deactivated account is
refused at login. Zero console/page errors and no unexpected HTTP failures are asserted for
the whole run.

## 5. Exit criteria

- Typecheck and production build exit 0.
- 42/42 integration tests green (repeat runs), zero skipped.
- Production smoke: every row in `test-results.md` §3 observed as stated.
- E2E: 33/33 green (repeatable), 0 console errors, 0 page errors; screenshots visually
  reviewed for real content (not blank pages).
- `npm audit` 0 vulnerabilities; gitleaks clean on the commit payload.
