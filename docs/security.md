# Security Notes — Transport Feedback System

## 1. Authentication & sessions

- Passwords hashed with **scrypt** from `node:crypto` (N=16384, r=8, p=1, 64-byte keys,
  per-user 16-byte salt, `timingSafeEqual` comparison). No custom cryptography.
- Login is **constant-shape**: unknown email still performs a dummy scrypt verification
  (`dummyVerify`) and returns the same `Invalid email or password` 401 — no user
  enumeration by status, message or timing class.
- Sessions: opaque 256-bit token in an **httpOnly, SameSite=Lax, path=/** cookie
  (`trans08_sid`, `Secure` in production). Only the **SHA-256 hash** of the token is
  stored (`sessions.token_hash`); the raw token never touches the database.
- Session rows expire (`expires_at`, 7 days) and `last_seen_at` is throttled to one
  write per 5 minutes. Deactivating a user revokes their live sessions immediately.
- Login throttling: **10 / 15 min per (IP + email)** via `express-rate-limit`
  (`keyGenerator = ip + lower(email)`), returning 429 with a JSON error. Probed against
  the production process: 10×401 → 429 while a different account still signs in 201.
  General API limiter: 600/min. Test env raises limits so the suite never weakens them.

## 2. CSRF & CORS

Cookie-based mutations are protected by two independent layers in `middleware/security.ts`:

1. **Custom header requirement** — every `POST/PUT/PATCH/DELETE` under `/api` must send
   `X-Requested-With: XMLHttpRequest`, which a cross-site form cannot set. Missing → **403**.
2. **Origin check** — when an `Origin` header is present, its host must equal the request
   `Host`; anything else → **403** `Cross-origin request blocked`. Malformed Origin → 403.

CORS is an explicit allowlist with `credentials: true` (app origin + the Vite dev ports);
unknown origins get **no CORS headers at all** rather than a permissive echo.

## 3. Authorization (RBAC + isolation)

- `requireAuth` / `requireRole(...)` run server-side on every protected operation; the
  session row is re-read from the database per request (never trusts client-supplied ids).
- **Passengers see only their own feedback.** The visibility resolver answers
  **404 (not 403)** for a well-formed id that belongs to someone else, so UUIDs cannot be
  probed for existence (`resolveFeedback` in `lib/access.ts`, used identically by the
  detail, PATCH and events routes).
- Staff-only fields (`status`, `response`) sent by a passenger → **403**; owner-only
  fields (rating/category/comment) sent by staff → **403**.
- Admin endpoints (`/auth/users`, `/routes`, `/trips` create/update) are role-gated
  before body validation. Admins cannot deactivate themselves or change their own role (400).
- Dashboard aggregation is scoped **in SQL** (`WHERE passenger_id = $1` for passengers),
  not filtered in the browser.

## 4. Input validation & error hygiene

- Every body/params/query is validated by Zod through `validate()`; failures → 400 with
  `details: [{ path, message }]` and **no stack or SQL in the response**.
- All SQL is parameterised (`pg` placeholders); no string-built queries anywhere.
- Status transitions are checked against `ALLOWED_TRANSITIONS` server-side — the client's
  button set is cosmetic.
- The response-required rule (`status != open` ⇒ non-empty `response`) is enforced on the
  server, so curl can skip the UI entirely and still gets 400.
- Malformed JSON → 400; oversized payloads rejected; unknown fields are stripped by Zod's
  default strip behaviour.
- Errors: `{ error: { code, message, details? } }` from `lib/errors.ts`; the error
  middleware logs internally and returns `internal_error` without leaking the cause.

## 5. Transport & browser hardening

- **helmet** with a strict CSP: `default-src 'self'`, `script-src 'self'` in production
  (no `unsafe-inline`), `frame-ancestors 'none'`, `object-src 'none'`, `base-uri 'self'`,
  `form-action 'self'`, `connect-src 'self'`. (Dev adds `unsafe-inline` for Vite HMR only.)
- `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`, frame options,
  `Cross-Origin-Resource-Policy: same-origin`, HSTS in production. `X-Powered-By` absent.
- Static SPA served with hashed asset filenames; API responses use `no-store` semantics
  for personalised data.

## 6. Verified live (2026-10-20)

Probed against the running production build, not just the test suite: CSRF 403 (both
layers), unauth 401, login limiter 10×401 → 429 with a sibling account still at 201,
foreign feedback id 404, passenger `status`/`response` attempt 403, response-required 400,
all illegal transitions 409, window violations 409, duplicate rating 409, strict CSP with
no `unsafe-inline`, nosniff/frame/referrer headers present, `X-Powered-By` absent.
Evidence: `test-results.md` §3.

`npm audit`: **0 vulnerabilities**. gitleaks on the 76-file commit payload: **0 findings**
(the only tree-level hit is the gitignored `.env` secret store).
