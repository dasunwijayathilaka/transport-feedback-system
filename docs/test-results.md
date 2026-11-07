# Test Results — Transport Feedback System

Run date: **2026-10-20** (session verification of portfolio project 8).
Environment: user-space PostgreSQL 16 (`127.0.0.1:55432`), Node 24, Chromium (Playwright 1.64).

## 1. Static verification

| Check | Command | Result |
| --- | --- | --- |
| Server typecheck | `tsc --noEmit -p tsconfig.json` | **0 errors** |
| Client typecheck | `tsc --noEmit -p tsconfig.client.json` | **0 errors** |
| Production build | `npm run build` | **exit 0** — server → `dist/`, SPA `client/dist` **307.34 kB JS / 11.41 kB CSS** (hashed assets) |
| Dependency audit | `npm audit` (incl. dev) | **0 vulnerabilities** |

## 2. Integration suite (`npm test`)

**42/42 passed — 3 consecutive green runs** (suite ≈ 8 s, serial forks against the real
test database, schema recreated by `global-setup.ts`).

| Suite | Cases | Result |
| --- | --- | --- |
| `auth.test.ts` | 9 | ✅ all pass (each run) |
| `security.test.ts` | 10 | ✅ all pass |
| `feedback.test.ts` | 11 | ✅ all pass (incl. both window boundaries + 409 on re-rating) |
| `catalog.test.ts` | 12 | ✅ all pass |

## 3. Production runtime smoke (`NODE_ENV=production node dist/server/index.js`, port 3008)

| Check | Observed |
| --- | --- |
| `GET /api/health` | `200 {"data":{"status":"ok","service":"transport-feedback"}}` |
| `GET /` | `200 text/html` |
| `GET /feedback` (SPA fallback) | `200 text/html; charset=utf-8` |
| Hashed JS asset | `200 text/javascript` |
| Hashed CSS asset | `200 text/css` |
| CSP (production) | `script-src 'self'` — **no `unsafe-inline`**, `frame-ancestors 'none'`, `object-src 'none'`, `base-uri 'self'` |
| Other headers | `X-Content-Type-Options: nosniff`, `X-Frame-Options`, `Referrer-Policy: no-referrer` |
| `X-Powered-By` | absent |
| Unauthenticated `/api/auth/me` | **401** |
| Mutation without `X-Requested-With` | **403** |
| Mutation from a foreign `Origin` | **403** |
| Login limiter | 10×401 → **429** on the 11th attempt for one email, while another account still signs in **201** (keyed per IP+email) |

Business rules replayed against the live production build (curl):

| Rule | Observed |
| --- | --- |
| Rate before departure | **409** |
| Rate after the 14-day window | **409** |
| Second rating for the same trip | **409** |
| Acknowledge/resolve without a written response | **400** |
| Illegal status move (`resolved → resolved`, `open → open`) | **409** |
| `resolved → open` (skipping acknowledged) | **409** |
| Foreign feedback id | **404**, never 403 |
| Passenger sends `status`/`response` | **403** |

## 4. Browser E2E (`./run-p8-e2e.sh http://localhost:3008`)

**33/33 checks, exit 0, 3 consecutive green runs** (runs 2 and 3 on rebuilt bundles; run 1
pre-dated the BUG-002 fix — see ENV-002).

| Metric | Result |
| --- | --- |
| Checks | 33/33 ✅ (admin timetable 6, passenger 8, staff lifecycle 11, resolve+filters 4, user mgmt + guard 4) |
| Console errors | **0** |
| Page errors | **0** |
| Failed requests | 1 recorded: `403 /api/auth/login` — the *expected* deactivated-account refusal asserted by check 33 |
| Screenshots written | 10 on a green run (the 11th call site writes `aborted.png` only on failure) |

The run is self-marking: route code `E2E<epoch>` + marker `E2E <epoch>` in every artefact,
so re-runs never collide with previous residue. Full JSON report is printed at the end of
the run (also used as the pass/fail gate: `failures` empty ⇒ exit 0).

## 5. Secrets & docs

| Check | Result |
| --- | --- |
| gitleaks 8.30.1, commit payload (76 files: `git ls-files --cached --others --exclude-standard`) | **0 findings** (exit 0, re-scanned after the docs were added) |
| gitleaks over the raw project tree | 1 generic-api-key hit **inside the gitignored `.env`** (secret store, excluded from commits by gitignore — verified with `git check-ignore`) |
| `.env.example` | placeholders only |
| Docs | README + `docs/{api,test-plan,test-cases,test-results,bug-reports,security,known-issues}.md` + 10 screenshots |
