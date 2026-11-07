import { Router } from 'express';
import { z } from 'zod';
import { query } from '../../db/pool';
import { badRequest, conflict, notFound } from '../../lib/errors';
import { offset, pageMeta, paginationQuery } from '../../lib/pagination';
import { TRANSPORT_MODES } from '../../lib/access';
import { validate } from '../../lib/validate';
import { requireAuth, requireRole } from '../../middleware/auth';

const uuid = z.string().uuid('Invalid id');
const modeEnum = z.enum(['bus', 'metro', 'tram', 'ferry']);

const routeSchema = z.object({
  code: z.string().trim().min(2).max(12),
  name: z.string().trim().min(2).max(120),
  mode: modeEnum
});

const updateRouteSchema = routeSchema
  .partial()
  .extend({ isActive: z.boolean().optional() })
  .refine((value) => Object.values(value).some((v) => v !== undefined), {
    message: 'At least one field must be provided'
  });

const tripSchema = z.object({
  routeId: uuid,
  departsAt: z.string().datetime({ offset: true, message: 'departsAt must be an ISO-8601 timestamp' })
});

const updateTripSchema = z
  .object({ departsAt: z.string().datetime({ offset: true }) })
  .refine((value) => value.departsAt !== undefined, { message: 'departsAt is required' });

const tripListQuery = paginationQuery.extend({ routeId: uuid.optional() });

/**
 * Route rows with their aggregates: average rating, feedback volume and trip
 * counts. Aggregates are public (they leak no individual comment); per-row
 * feedback content lives behind the feedback endpoints.
 */
const ROUTE_SELECT = `
  SELECT r.id, r.code, r.name, r.mode, r.is_active, r.created_at, r.updated_at,
         (SELECT count(*)::int FROM trips t WHERE t.route_id = r.id) AS trip_count,
         (SELECT count(*)::int FROM trips t
           WHERE t.route_id = r.id AND t.departs_at <= now()) AS departed_trip_count,
         COALESCE((SELECT round(avg(f.rating), 1) FROM feedback f
                     JOIN trips t ON t.id = f.trip_id
                    WHERE t.route_id = r.id), 0)::float AS avg_rating,
         (SELECT count(*)::int FROM feedback f
            JOIN trips t ON t.id = f.trip_id WHERE t.route_id = r.id) AS feedback_count
    FROM routes r`;

export const catalogRouter = Router();

/** Every signed-in role may browse the timetable; only admins may change it. */
catalogRouter.get('/routes', requireAuth, async (_req, res) => {
  const result = await query(`${ROUTE_SELECT} ORDER BY r.is_active DESC, r.code ASC`);
  res.json({ data: result.rows });
});

catalogRouter.get(
  '/routes/:id',
  requireAuth,
  validate({ params: z.object({ id: uuid }) }),
  async (req, res) => {
    const { id } = req.params as { id: string };
    const result = await query(`${ROUTE_SELECT} WHERE r.id = $1`, [id]);
    const row = result.rows[0];
    if (!row) throw notFound('Route not found');
    res.json({ data: row });
  }
);

catalogRouter.post('/routes', requireRole('admin'), validate({ body: routeSchema }), async (req, res) => {
  const body = req.body as z.infer<typeof routeSchema>;
  try {
    const inserted = await query<{ id: string }>(
      'INSERT INTO routes (code, name, mode) VALUES ($1, $2, $3) RETURNING id',
      [body.code.toUpperCase(), body.name, body.mode]
    );
    const created = await query(`${ROUTE_SELECT} WHERE r.id = $1`, [inserted.rows[0].id]);
    res.status(201).json({ data: created.rows[0] });
  } catch (error) {
    if ((error as { code?: string }).code === '23505') {
      throw conflict('A route with that code already exists');
    }
    throw error;
  }
});

catalogRouter.patch(
  '/routes/:id',
  requireRole('admin'),
  validate({ params: z.object({ id: uuid }), body: updateRouteSchema }),
  async (req, res) => {
    const { id } = req.params as { id: string };
    const body = req.body as Partial<z.infer<typeof routeSchema>> & { isActive?: boolean };

    const sets: string[] = [];
    const params: unknown[] = [];
    const add = (column: string, value: unknown) => {
      params.push(value);
      sets.push(`${column} = $${params.length}`);
    };
    if (body.code !== undefined) add('code', body.code.toUpperCase());
    if (body.name !== undefined) add('name', body.name);
    if (body.mode !== undefined) add('mode', body.mode);
    if (body.isActive !== undefined) add('is_active', body.isActive);
    if (sets.length === 0) throw badRequest('No fields to update');
    sets.push('updated_at = now()');
    params.push(id);

    try {
      const updated = await query(
        `UPDATE routes SET ${sets.join(', ')} WHERE id = $${params.length} RETURNING id`,
        params as never
      );
      if ((updated.rowCount ?? 0) === 0) throw notFound('Route not found');
    } catch (error) {
      if ((error as { code?: string }).code === '23505') {
        throw conflict('A route with that code already exists');
      }
      throw error;
    }
    const row = await query(`${ROUTE_SELECT} WHERE r.id = $1`, [id]);
    res.json({ data: row.rows[0] });
  }
);

/** Trips for the timetable, newest departure first, with per-trip aggregates. */
catalogRouter.get('/trips', requireAuth, validate({ query: tripListQuery }), async (req, res) => {
  const q = req.query as unknown as z.infer<typeof tripListQuery>;
  const user = req.user!;

  // $1 for the count query is the route filter; the list query shifts it to $2
  // because $1 becomes the caller (for my_rating).
  const countParams: unknown[] = q.routeId ? [q.routeId] : [];
  const whereSql = q.routeId ? 'WHERE t.route_id = $1' : '';

  const countResult = await query<{ count: number }>(
    `SELECT count(*)::int AS count FROM trips t ${whereSql}`,
    countParams
  );
  const total = countResult.rows[0]?.count ?? 0;

  const listParams: unknown[] = [user.id];
  if (q.routeId) {
    listParams.push(q.routeId);
    listParams.push(q.pageSize, offset(q));
  } else {
    listParams.push(q.pageSize, offset(q));
  }
  const listWhere = q.routeId ? 'WHERE t.route_id = $2' : '';
  const result = await query<Record<string, unknown>>(
    `SELECT t.id, t.route_id, t.departs_at, t.created_at,
            r.code AS route_code, r.name AS route_name, r.mode AS route_mode,
            (SELECT count(*)::int FROM feedback f WHERE f.trip_id = t.id) AS feedback_count,
            COALESCE((SELECT round(avg(f.rating), 1) FROM feedback f WHERE f.trip_id = t.id), 0)::float AS avg_rating,
            (SELECT f.rating FROM feedback f WHERE f.trip_id = t.id AND f.passenger_id = $1)
              AS my_rating
       FROM trips t
       JOIN routes r ON r.id = t.route_id
       ${listWhere}
       ORDER BY t.departs_at DESC
       LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
    listParams
  );

  res.json({ data: result.rows, meta: pageMeta(q.page, q.pageSize, total) });
});

catalogRouter.post('/trips', requireRole('admin'), validate({ body: tripSchema }), async (req, res) => {
  const body = req.body as z.infer<typeof tripSchema>;
  const route = await query<{ id: string }>('SELECT id FROM routes WHERE id = $1', [body.routeId]);
  if (route.rows.length === 0) throw notFound('Route not found');
  try {
    const inserted = await query<{ id: string }>(
      'INSERT INTO trips (route_id, departs_at) VALUES ($1, $2) RETURNING id',
      [body.routeId, body.departsAt]
    );
    const created = await query(
      `SELECT t.id, t.route_id, t.departs_at, t.created_at,
              r.code AS route_code, r.name AS route_name, r.mode AS route_mode,
              0 AS feedback_count, 0::float AS avg_rating, NULL::int AS my_rating
         FROM trips t JOIN routes r ON r.id = t.route_id
        WHERE t.id = $1`,
      [inserted.rows[0].id]
    );
    res.status(201).json({ data: created.rows[0] });
  } catch (error) {
    if ((error as { code?: string }).code === '23505') {
      throw conflict('That trip is already scheduled');
    }
    throw error;
  }
});

catalogRouter.patch(
  '/trips/:id',
  requireRole('admin'),
  validate({ params: z.object({ id: uuid }), body: updateTripSchema }),
  async (req, res) => {
    const { id } = req.params as { id: string };
    const body = req.body as z.infer<typeof updateTripSchema>;
    const updated = await query(
      'UPDATE trips SET departs_at = $1, updated_at = now() WHERE id = $2 RETURNING id',
      [body.departsAt, id]
    );
    if ((updated.rowCount ?? 0) === 0) throw notFound('Trip not found');
    const row = await query(
      `SELECT t.id, t.route_id, t.departs_at, t.created_at,
              r.code AS route_code, r.name AS route_name, r.mode AS route_mode,
              (SELECT count(*)::int FROM feedback f WHERE f.trip_id = t.id) AS feedback_count,
              COALESCE((SELECT round(avg(f.rating), 1) FROM feedback f WHERE f.trip_id = t.id), 0)::float AS avg_rating,
              NULL::int AS my_rating
         FROM trips t JOIN routes r ON r.id = t.route_id
        WHERE t.id = $1`,
      [id]
    );
    res.json({ data: row.rows[0] });
  }
);

/** Modes are exposed so the client never hardcodes the enum. */
catalogRouter.get('/meta/modes', requireAuth, (_req, res) => {
  res.json({ data: TRANSPORT_MODES });
});

export { ROUTE_SELECT as routeSelect };
