# Known Issues & Scope Limits — Transport Feedback System

No open product defects (see `bug-reports.md` for everything found and fixed). The items
below are **deliberate scope decisions** or sandbox limitations, recorded honestly.

## Deliberate scope limits

1. **No feedback deletion.** Feedback and its activity trail are an audit record; the API
   exposes no `DELETE /feedback/:id`. Test/E2E residue carries a unique `E2E <epoch>` marker
   and is cleaned up directly by test code when needed — production rows are never purged.
2. **No password reset / email delivery.** There is no mail provider in this sandbox;
   passwords are set at creation and changed by an admin (`PATCH /auth/users/:id`).
   Accounts are demo/local.
3. **The 14-day window is final.** There is no admin override to reopen a closed window —
   `FEEDBACK_WINDOW_DAYS` is a constant in `lib/access.ts`, not a per-route setting.
   Making it configurable would be a future feature (needs a migration for a settings table).
4. **Response edits are not versioned.** Staff can rewrite the official response while the
   entry is not `open`; only the `responded` event is logged, not each rewrite's content.
   Status changes are fully versioned (`from_value`/`to_value`); response text history is not.
5. **No attachments / file uploads.** Comments are text-only (≤ 2000 chars), so there is no
   upload scanning, virus checking or object storage to claim.
6. **Owner edits while `open` are not individually audited.** `feedback_events` records
   `created`, `responded` and `status_changed`; a rating/comment tweak before acknowledgment
   updates `updated_at` but writes no event (the schema's event types predate the decision —
   adding `edited` needs a migration). The response and status lifecycle — the operationally
   significant moves — are all audited.
7. **Aggregate route ratings are visible to all signed-in roles** (`avgRating`,
   `feedbackCount` on `/api/routes`). They leak no individual comment or passenger, and the
   detail rows behind them stay scoped — but per-route averages are not staff-only.
8. **No logout-CSRF token.** `POST /logout` is protected by the same custom-header +
   Origin-match scheme as every other mutation; no separate synchroniser token is used.

## Sandbox limitations (this environment)

- **Fonts / Chromium** are reinstalled per session restore (see `PORTFOLIO-PROGRESS.md`
  environment notes); the E2E runner bootstraps both before launching.
- **The E2E runner does not rebuild** (`run-p8-e2e.sh` starts `dist/` as-is, matching the
  P6/P7 runners) — run `npm run build` first when source changed, or you will verify a stale
  bundle (this exact trap is ENV-002 in `bug-reports.md`).
- **Login limiter restart:** the suite signs in several times per account, which can trip the
  production 10/15-min limiter on repeated runs; the runner restarts the process to clear the
  in-memory store rather than weakening the shipped limit.
- **No mobile-viewport E2E section.** P8's suite has no 390×844 checks (P6/P7 did); the
  layout uses the same shared CSS system, but responsive behaviour was not asserted
  automatically this project.
