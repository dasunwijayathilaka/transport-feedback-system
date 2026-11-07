# Test Cases — Transport Feedback System

Case IDs map to the Vitest suites (42 automated cases) and the Playwright E2E (33 checks).
"Automated" means the case runs on every `npm test`; E2E checks run via `run-p8-e2e.sh`.

## A. Authentication (suite `auth.test.ts`, 9 cases)

| ID | Case | Expected |
| --- | --- | --- |
| A-01 | Login with valid credentials | 201, safe user, cookie set; `/me` 200; logout then `/me` 401 |
| A-02 | Wrong password | 401 generic `Invalid email or password` — does not disclose which field failed |
| A-03 | Unknown email | 401 identical generic message (no enumeration) |
| A-04 | Malformed login payload | 400 with field details |
| A-05 | `GET /me` without session | 401 |
| A-06 | Deactivate user (admin) | 200; target's live session revoked immediately (next `/me` 401) |
| A-07 | Admin creates users | 201; duplicate email 409; weak password 400; list never returns password material |
| A-08 | Non-admin user admin endpoints | 403 for staff and passenger |
| A-09 | Admin self-deactivate / self-re-role | 400 both |

## B. Security (suite `security.test.ts`, 10 cases)

| ID | Case | Expected |
| --- | --- | --- |
| S-01 | Mutation without `X-Requested-With` | 403 (CSRF layer 1) |
| S-02 | Mutation from a foreign `Origin` | 403 (CSRF layer 2) |
| S-03 | Mutation whose `Origin` matches the host | accepted |
| S-04 | Security headers | CSP, nosniff, frame options, referrer policy present |
| S-05 | Unauthenticated response | never sets the session cookie |
| S-06 | Login cookie flags | `HttpOnly`, `SameSite=Lax`, `path=/` |
| S-07 | Foreign feedback id (valid UUID) | **404, not 403** — ids cannot be probed |
| S-08 | Repeated logins for one email | 429 from the limiter |
| S-09 | Malformed JSON body | 400, no crash |
| S-10 | Oversized payload | 413/rejected, no crash |

## C. Feedback domain (suite `feedback.test.ts`, 11 cases)

| ID | Case | Expected |
| --- | --- | --- |
| F-01 | Rate before departure / after 14-day window | 409 and 409 |
| F-02 | Rate within the window | 201 once; second rating for the same trip → 409 |
| F-03 | Rating bounds / category enum | 400 with field details |
| F-04 | Acknowledge or resolve without a response | 400 `An official response is required…` |
| F-05 | Lifecycle walk + illegal moves | legal path 200 at each step; illegal/same-status → 409 |
| F-06 | Owner edit lock | edit while `open` 200; edit after acknowledgment 409 |
| F-07 | Passenger sends staff fields (`status`, `response`) | 403 |
| F-08 | Activity trail | `created` / `responded` / `status_changed` rows with actor names |
| F-09 | List scoping | passenger sees only own entries; staff see all |
| F-10 | Staff list filters | `status`, `rating`, `category`, `q` all narrow correctly; invalid value → 400 |
| F-11 | Pagination | page 1/2 disjoint, honest `total`/`totalPages`; `page=0` → 400 |

## D. Catalog & dashboard (suite `catalog.test.ts`, 12 cases)

| ID | Case | Expected |
| --- | --- | --- |
| C-01 | Browse vs create | any signed-in role GETs routes; passenger POST → 403; admin POST → 201 |
| C-02 | Unique route codes | case-insensitive duplicate → 409 |
| C-03 | Route input validation | short code / unknown mode → 400 |
| C-04 | Unknown or foreign route id | 404; malformed UUID → 400 |
| C-05 | Route aggregates | `tripCount`, `avgRating`, `feedbackCount` computed in SQL |
| C-06 | Trips list | newest-first, `myRating` populated for the caller |
| C-07 | Trip scheduling | staff POST → 403; admin → 201; admin PATCH reschedules |
| C-08 | Retire route | `isActive=false` keeps history; no `DELETE` anywhere |
| C-09 | Mode enum | `/meta/modes` returns the four modes |
| C-10 | Passenger dashboard | scoped to the caller's own ratings |
| C-11 | Staff dashboard | network-wide counts + category mix + route performance |
| C-12 | Dashboard without session | 401 |

## E. Browser E2E (`e2e-ui.mjs`, 33 checks)

Self-marking (`E2E <epoch>` + unique route code), so repeat runs never collide.

| Section | Checks |
| --- | --- |
| 1. Admin timetable (6) | admin login lands on overview · nav includes Users · stat cards render · route performance table renders · new route appears in the timetable · scheduling a departure from the route page works |
| 2. Passenger rates (5) | personal dashboard · nav hides Users · departed trip shows *Rate trip* · modal lands on entry page · chosen rating shown |
| 3. Passenger edits (3) | entry `open` before any response · owner can edit while open · edit confirms with success banner |
| 4. Staff acknowledges (8) | network overview · list finds entry by route search · open badge · acknowledge disabled without words · resolve also offered and disabled · buttons enable once words are written · response card shown · activity trail lists the status change |
| 5. Passenger locked (3) | edit button gone after acknowledgment · passenger sees the staff response · staff action card absent from passenger DOM |
| 6. Staff resolves (4) | `acknowledged` offers **both** Reopen and Resolve · entry reaches resolved · `status=resolved` filter keeps it · `status=open` filter excludes it |
| 7. Admin users (3) | seeded accounts listed · created user appears · deactivation flips the row |
| 8. Guard (1) | deactivated account refused at login with a visible error |

Whole-run assertions: 0 console errors, 0 page errors, no unexpected HTTP failures
(the one recorded 403 is the deactivated-login refusal in section 8 itself).
