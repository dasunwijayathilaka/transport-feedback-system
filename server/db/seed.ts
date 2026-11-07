import { pool, query } from './pool';
import { hashPassword } from '../lib/password';

const PASSWORD: string = (() => {
  const value = process.env.ADMIN_PASSWORD;
  if (!value || value.length < 16) {
    throw new Error('ADMIN_PASSWORD must contain at least 16 characters.');
  }
  return value;
})();

type Mode = 'bus' | 'metro' | 'tram' | 'ferry';
type Status = 'open' | 'acknowledged' | 'resolved';
type Category = 'punctuality' | 'cleanliness' | 'safety' | 'staff' | 'information' | 'comfort';

async function ensureUser(email: string, displayName: string, role: string): Promise<string> {
  const existing = await query<{ id: string }>('SELECT id FROM users WHERE lower(email) = lower($1)', [email]);
  if (existing.rows.length > 0) return existing.rows[0].id;
  const hash = await hashPassword(PASSWORD);
  const inserted = await query<{ id: string }>(
    'INSERT INTO users (email, password_hash, display_name, role) VALUES ($1, $2, $3, $4) RETURNING id',
    [email.toLowerCase(), hash, displayName, role]
  );
  return inserted.rows[0].id;
}

interface RouteRow {
  id: string;
  created_at: string;
}

async function ensureRoute(code: string, name: string, mode: Mode): Promise<RouteRow> {
  const existing = await query<RouteRow>('SELECT id, created_at FROM routes WHERE lower(code) = lower($1)', [code]);
  if (existing.rows.length > 0) return existing.rows[0];
  const inserted = await query<RouteRow>(
    'INSERT INTO routes (code, name, mode) VALUES ($1, $2, $3) RETURNING id, created_at',
    [code, name, mode]
  );
  return inserted.rows[0];
}

/**
 * Trip times are anchored to midnight UTC of the route's creation day plus a
 * fixed offset, so re-running the seed recomputes the *same* timestamps and the
 * existence check below always matches - no duplicated trips on repeat runs,
 * and the feedback window ([depart, depart + 14d]) stays meaningful forever.
 */
async function ensureTrip(route: RouteRow, dayOffset: number, hourUtc: number): Promise<string> {
  const midnight = new Date(route.created_at);
  midnight.setUTCHours(0, 0, 0, 0);
  const departsAt = new Date(midnight.getTime() + dayOffset * 86400_000 + hourUtc * 3600_000);
  const existing = await query<{ id: string }>('SELECT id FROM trips WHERE route_id = $1 AND departs_at = $2', [
    route.id,
    departsAt.toISOString()
  ]);
  if (existing.rows.length > 0) return existing.rows[0].id;
  const inserted = await query<{ id: string }>('INSERT INTO trips (route_id, departs_at) VALUES ($1, $2) RETURNING id', [
    route.id,
    departsAt.toISOString()
  ]);
  return inserted.rows[0].id;
}

interface FeedbackSpec {
  tripId: string;
  passengerId: string;
  rating: number;
  category: Category;
  comment: string;
  /** Hours after departure when the feedback was written. */
  hoursAfterDepart: number;
  status?: Status;
  response?: string;
  respondedBy?: string;
  respondHoursAfter?: number;
}

async function ensureFeedback(spec: FeedbackSpec, departsAt: Date): Promise<void> {
  const existing = await query(
    'SELECT 1 FROM feedback WHERE trip_id = $1 AND passenger_id = $2',
    [spec.tripId, spec.passengerId]
  );
  if (existing.rows.length > 0) return;

  const createdAt = new Date(departsAt.getTime() + spec.hoursAfterDepart * 3600_000);
  const status = spec.status ?? 'open';
  const response = spec.response ?? '';
  const respondedAt =
    status === 'open' ? null : new Date(createdAt.getTime() + (spec.respondHoursAfter ?? 1) * 3600_000);

  const inserted = await query<{ id: string }>(
    `INSERT INTO feedback (trip_id, passenger_id, rating, category, comment, status, response, responded_by, responded_at, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
    [
      spec.tripId,
      spec.passengerId,
      spec.rating,
      spec.category,
      spec.comment,
      status,
      response,
      (status === 'open' ? null : spec.respondedBy) ?? null,
      respondedAt,
      createdAt,
      respondedAt ?? createdAt
    ]
  );
  const id = inserted.rows[0].id;

  await query(
    `INSERT INTO feedback_events (feedback_id, actor_id, type, to_value, created_at)
     VALUES ($1, $2, 'created', $3, $4)`,
    [id, spec.passengerId, String(spec.rating), createdAt]
  );
  if (status !== 'open') {
    // Deterministic order: respond first, then the status change lands.
    await query(
      `INSERT INTO feedback_events (feedback_id, actor_id, type, created_at)
       VALUES ($1, $2, 'responded', $3)`,
      [id, spec.respondedBy ?? null, new Date(respondedAt!.getTime() - 60_000)]
    );
    await query(
      `INSERT INTO feedback_events (feedback_id, actor_id, type, from_value, to_value, created_at)
       VALUES ($1, $2, 'status_changed', 'open', $3, $4)`,
      [id, spec.respondedBy ?? null, status, respondedAt]
    );
  }
}

async function main(): Promise<void> {
  const admin = await ensureUser('admin@transit.local', 'Avery Admin', 'admin');
  const staff = await ensureUser('staff@transit.local', 'Sam Staff', 'staff');
  const staff2 = await ensureUser('staff2@transit.local', 'Robin Rails', 'staff');
  const p1 = await ensureUser('passenger@transit.local', 'Casey Commuter', 'passenger');
  const p2 = await ensureUser('passenger2@transit.local', 'Jordan Journey', 'passenger');
  void admin;

  const m1 = await ensureRoute('M1', 'Harbour — Airport Express', 'metro');
  const b42 = await ensureRoute('B42', 'Crosstown Local', 'bus');
  const t3 = await ensureRoute('T3', 'Riverside Tram', 'tram');
  const f7 = await ensureRoute('F7', 'Bay Island Ferry', 'ferry');

  const midnight = (route: RouteRow, dayOffset: number, hourUtc: number): Date => {
    const d = new Date(route.created_at);
    d.setUTCHours(0, 0, 0, 0);
    return new Date(d.getTime() + dayOffset * 86400_000 + hourUtc * 3600_000);
  };

  // M1: two recent departures inside the window, one upcoming, one far past
  // (outside the 14-day feedback window - the negative fixture).
  const m1a = await ensureTrip(m1, -1, 8);
  const m1b = await ensureTrip(m1, -3, 17);
  await ensureTrip(m1, 1, 8);
  await ensureTrip(m1, -30, 8);
  // B42: one recent, one upcoming. T3 and F7: recent departures.
  const b42a = await ensureTrip(b42, 0, 6); // earlier today
  await ensureTrip(b42, 1, 7);
  const t3a = await ensureTrip(t3, -1, 12);
  const f7a = await ensureTrip(f7, -3, 9);

  // 9 entries: ratings 1..5, four statuses across open/acknowledged/resolved,
  // every category represented at least once.
  await ensureFeedback(
    {
      tripId: m1a,
      passengerId: p1,
      rating: 2,
      category: 'punctuality',
      comment: 'Departure left 18 minutes late with no platform announcement.',
      hoursAfterDepart: 3
    },
    midnight(m1, -1, 8)
  );
  await ensureFeedback(
    {
      tripId: m1a,
      passengerId: p2,
      rating: 4,
      category: 'comfort',
      comment: 'Clean and quiet, seats were comfortable even at rush hour.',
      hoursAfterDepart: 5
    },
    midnight(m1, -1, 8)
  );
  await ensureFeedback(
    {
      tripId: b42a,
      passengerId: p1,
      rating: 5,
      category: 'staff',
      comment: 'Driver waited for a passenger running for the stop. Lovely touch.',
      hoursAfterDepart: 2,
      status: 'acknowledged',
      response: 'Thank you! We passed your compliment on to the driver — much appreciated.',
      respondedBy: staff,
      respondHoursAfter: 20
    },
    midnight(b42, 0, 6)
  );
  await ensureFeedback(
    {
      tripId: b42a,
      passengerId: p2,
      rating: 1,
      category: 'cleanliness',
      comment: 'Bins were overflowing and the floor was sticky at the rear doors.',
      hoursAfterDepart: 4,
      status: 'resolved',
      response: 'Deep-cleaned the vehicle the same evening and added an extra mid-route check.',
      respondedBy: staff2,
      respondHoursAfter: 26
    },
    midnight(b42, 0, 6)
  );
  await ensureFeedback(
    {
      tripId: t3a,
      passengerId: p1,
      rating: 3,
      category: 'information',
      comment: 'Stop display flickered and showed the wrong destination once.',
      hoursAfterDepart: 1,
      status: 'acknowledged',
      response: 'Display unit T3-04 is scheduled for a firmware swap this week.',
      respondedBy: staff,
      respondHoursAfter: 18
    },
    midnight(t3, -1, 12)
  );
  await ensureFeedback(
    {
      tripId: m1b,
      passengerId: p2,
      rating: 4,
      category: 'safety',
      comment: 'Good lighting on the platform; the stairs were wet though.',
      hoursAfterDepart: 6
    },
    midnight(m1, -3, 17)
  );
  await ensureFeedback(
    {
      tripId: f7a,
      passengerId: p1,
      rating: 5,
      category: 'comfort',
      comment: 'Smooth crossing, plenty of seating on the upper deck.',
      hoursAfterDepart: 3
    },
    midnight(f7, -3, 9)
  );
  await ensureFeedback(
    {
      tripId: t3a,
      passengerId: p2,
      rating: 2,
      category: 'punctuality',
      comment: 'Tram sat at the terminus for ten minutes past departure time.',
      hoursAfterDepart: 2
    },
    midnight(t3, -1, 12)
  );
  await ensureFeedback(
    {
      tripId: m1b,
      passengerId: p1,
      rating: 4,
      category: 'information',
      comment: 'App estimates matched the arrival board all journey.',
      hoursAfterDepart: 4
    },
    midnight(m1, -3, 17)
  );

  console.log('Demo users seeded; passwords are not displayed.');
  console.log('  admin@transit.local    role=admin');
  console.log('  staff@transit.local    role=staff');
  console.log('  staff2@transit.local   role=staff');
  console.log('  passenger@transit.local role=passenger');
  console.log('  passenger2@transit.local role=passenger');
  console.log('Seeded 4 routes, 8 trips (2 upcoming, 1 outside the window), 9 feedback entries.');
}

main()
  .then(async () => {
    await pool.end();
  })
  .catch(async (error) => {
    console.error(error);
    await pool.end();
    process.exit(1);
  });
