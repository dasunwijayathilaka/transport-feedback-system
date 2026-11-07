# API Reference — Transport Feedback System

Base URL: `/api` · All responses use envelopes:

- Success: `{ "data": <payload>, "meta"?: { page, pageSize, total, totalPages } }`
- Error: `{ "error": { "code", "message", "details"?: [{ path, message }] } }`

**Conventions**

- Authentication is an httpOnly, SameSite=Lax session cookie (`trans08_sid`). No tokens in JS.
- Every mutation (`POST`/`PATCH`/`PUT`/`DELETE`) requires the custom header
  `X-Requested-With: XMLHttpRequest`, and an `Origin`, when present, must match the host.
- UUIDs are validated: malformed → **400** `Invalid id`; well-formed but invisible/unknown →
  **404** (never a 403 that would confirm existence).
- `role` values: `admin`, `staff`, `passenger`. *Staff* below = staff or admin.
- Status values: `open`, `acknowledged`, `resolved`.
  Legal moves: `open → {acknowledged, resolved}`, `acknowledged → {open, resolved}`,
  `resolved → {acknowledged}`; anything else (incl. same-status) → **409**.
- Feedback window: a trip may be rated from its `departs_at` until **14 days** after it,
  judged against the server clock. Once per trip (DB unique key → **409**).

## Health

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| GET | `/health` | none | `{ status: "ok", service: "transport-feedback" }` |

## Auth & users — `/api/auth`

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| POST | `/login` | none | `{ email, password }` → 201 + safe user + sets cookie. Generic 401 for wrong user **or** password; per (IP+email) limiter → 429 |
| POST | `/logout` | session | Destroys the session, clears the cookie (always 200) |
| GET | `/me` | session | Current safe user |
| GET | `/users` | admin | All users (`id, email, displayName, role, isActive`) — never `password_hash` |
| POST | `/users` | admin | Create `{ email, password ≥ 8, displayName, role }` → 201. Duplicate email → 409; weak password → 400 |
| PATCH | `/users/:id` | admin | Update `displayName`/`role`/`isActive`. Admin cannot deactivate themselves or change their own role → **400**. Deactivation revokes the target's live sessions immediately |

## Catalog (timetable) — `/api`

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| GET | `/routes` | session | All routes with aggregates (`tripCount`, `departedTripCount`, `avgRating`, `feedbackCount`). Any signed-in role |
| GET | `/routes/:id` | session | One route + aggregates; unknown/malformed id → 404/400 |
| POST | `/routes` | admin | `{ code (2–12), name (2–120), mode }` → 201. Duplicate code (case-insensitive) → 409; unknown mode → 400 |
| PATCH | `/routes/:id` | admin | Partial update incl. `isActive` (retire instead of delete — history survives) |
| GET | `/trips` | session | Departures newest-first, optional `routeId`, paginated; each row carries `myRating` for the caller |
| POST | `/trips` | admin | `{ routeId, departsAt: ISO-8601 with offset }` → 201 |
| PATCH | `/trips/:id` | admin | Reschedule (`departsAt` required) |
| GET | `/meta/modes` | session | `["bus","metro","tram","ferry"]` — the client never hardcodes the enum |

## Feedback — `/api`

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| GET | `/feedback` | session | Paginated list. Passengers see **only their own**; staff see everything (or `scope=mine`). Filters: `status`, `rating`, `category`, `q` (free text over route name/code + comment), `sort`. Invalid filter value → 400 |
| POST | `/trips/:id/feedback` | session | `{ rating 1–5, category, comment ≤ 2000 }` → 201 + detail. Trip unknown → 404; not departed yet → **409**; window closed → **409**; already rated → **409** |
| GET | `/feedback/:id` | session | Full detail (route, trip, passenger, response, timestamps). Not visible to caller → **404** |
| PATCH | `/feedback/:id` | session | Two field groups with different owners — see rules below → 200 + detail |
| GET | `/feedback/:id/events` | session | Activity trail: `created` / `responded` / `status_changed` with `from`/`to` and actor names. Same 404 visibility rule |

**PATCH rules (all server-enforced)**

| Field group | Who | When |
| --- | --- | --- |
| `rating`, `category`, `comment` | owner only (staff → 403) | only while `status = 'open'` (else 409) |
| `response` | staff only (owner → 403) | any status; clearing it is only allowed back on `open` |
| `status` | staff only | must be a legal transition (409 otherwise), and **`response` must be non-empty** for anything beyond `open` → **400** `An official response is required…` |

No fields at all → 409 `No fields to update`; same-status move → 409.

## Dashboard — `/api/dashboard`

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| GET | `/dashboard` | session | Passenger: own ratings only (total/status mix, avg rating, rating distribution, recent entries). Staff: network-wide picture **plus category mix and per-route performance** — aggregates are computed in SQL, never in the browser |
