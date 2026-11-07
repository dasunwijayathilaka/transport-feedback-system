# Bug Reports — Transport Feedback System

All defects found while building and verifying project 8. "Product" = shipped-code defect;
"test" = defect in the verification code; "environment" = sandbox/tooling issue.

## BUG-001 — Product (high): staff card offered a single mislabelled transition button

- **Where:** `client/src/pages/FeedbackDetailPage.tsx`, staff actions card.
- **Symptom:** the card rendered one "legal move" button built from
  `ALLOWED_TRANSITIONS[status][0]`. For `acknowledged` that first entry is `open`, so the
  only primary button offered was **"Resolve → open"** — a mislabelled control that would
  have *reopened* the entry, while the actually-desired `→ resolved` move was not offered at
  all. The server's rules were always correct; the UI misrepresented them.
- **Found:** while writing the E2E lifecycle (design review of the button logic), before the
  first browser run.
- **Fix:** the card now renders **one button per legal target** (`#btn-transition-open`,
  `#btn-transition-resolved`), each disabled until the response box has words for targets
  beyond `open`. E2E checks *both* buttons exist with the right labels
  (`acknowledged state offers Reopen and Resolve`) and walks each move.

## BUG-002 — Product (medium): detail-page classes shipped with no CSS at all

- **Where:** `client/src/styles.css` vs `client/src/pages/FeedbackDetailPage.tsx`.
- **Symptom:** the detail page used `.event-trail`, `.event-time`, `.entry-rating`,
  `.entry-comment` and `.response-card`, none of which existed in the stylesheet. The
  activity-trail timestamps ran into their text (`05:15 AMRated 4 stars`), and the official
  response card had no visual distinction from a plain card.
- **Found:** by visually reviewing the captured screenshot rather than trusting the
  33/33 check count — the checks passed because they assert content, not layout.
- **Fix:** appended the missing rules (flex rows with explicit gaps, a fixed timestamp
  column, left-border accent for the response card). Rebuilt and re-captured; the new
  screenshot shows column-aligned timestamps.

## ENV-001 — Environment: session restore silently wiped three dependencies of the run

- **Where:** sandbox after archive/restore.
- **Symptom chain:** (a) `project-08/node_modules` gone → the restarted server died with
  `Cannot find module 'express'` and every login 500'd; (b) `~/.cache/ms-playwright` empty →
  `browserType.launch: Executable doesn't exist`; (c) the PostgreSQL **process** died with
  the session (data directory `.pgdata` intact) → `connect ECONNREFUSED 127.0.0.1:55432`.
- **Root cause:** restore brings back files, not running processes or package installs.
- **Fix:** `npm ci`, `npx playwright install chromium-headless-shell`, and
  `pg_ctl -D .pgdata -o "-p 55432 -k /tmp" start` (with `LD_LIBRARY_PATH` pointing at the
  user-space `pgroot`). All three re-verified: health 200, login 201, 6 users present.

## ENV-002 — Environment (high impact): E2E ran green against a stale client bundle

- **Where:** `run-p8-e2e.sh` (does not build) + `client/dist` last built 2026-10-19.
- **Symptom:** after fixing BUG-002 the suite still reported 33/33 and the screenshot still
  showed the old broken layout — because `vite build` had never re-run: the one build attempt
  this session executed **while `node_modules` was wiped**, so its failure was easy to miss
  in piped output, and the runner script starts `dist/server` as-is (matching P6/P7's
  runner convention).
- **Root cause:** verification ran against assets older than the source fix; a green
  check count proved behaviour, not freshness.
- **Fix:** re-ran `npm run build` with an explicit exit-status check (typecheck + tsc +
  vite all green, `event-trail` confirmed present in the hashed CSS), restarted the server,
  and re-ran the suite: **33/33 again on the rebuilt bundle**, screenshot re-verified.
  Recorded so future sessions build *before* trusting runner output.

## Notes

- No integration-test defects were needed this project: 42/42 passed from the first run and
  stayed green ×3.
- The lone recorded HTTP failure in the E2E report (`403 /api/auth/login`) is the
  **asserted** deactivated-login refusal (check 33), not a defect.
