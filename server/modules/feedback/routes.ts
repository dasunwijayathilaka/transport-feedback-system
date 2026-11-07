import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../../db/pool';
import { badRequest, conflict, forbidden, notFound } from '../../lib/errors';
import { offset, pageMeta, paginationQuery } from '../../lib/pagination';
import { validate } from '../../lib/validate';
import {
  ALLOWED_TRANSITIONS,
  FEEDBACK_WINDOW_DAYS,
  feedbackWindow,
  isStaffRole,
  resolveFeedback,
  type FeedbackStatus
} from '../../lib/access';
import { requireAuth } from '../../middleware/auth';

const uuid = z.string().uuid('Invalid id');
const statusEnum = z.enum(['open', 'acknowledged', 'resolved']);
const categoryEnum = z.enum(['punctuality', 'cleanliness', 'safety', 'staff', 'information', 'comfort']);

const createSchema = z.object({
  rating: z.coerce.number().int().min(1, 'Rating must be between 1 and 5').max(5, 'Rating must be between 1 and 5'),
  category: categoryEnum,
  comment: z.string().max(2000, 'Comment must be at most 2000 characters').default('')
});

const listQuery = paginationQuery.extend({
  status: statusEnum.optional(),
  rating: z.coerce.number().int().min(1).max(5).optional(),
  category: categoryEnum.optional(),
  routeId: uuid.optional(),
  q: z.string().trim().max(120).optional(),
  scope: z.enum(['all', 'mine']).default('all')
});

const updateSchema = z
  .object({
    rating: z.coerce.number().int().min(1).max(5).optional(),
    category: categoryEnum.optional(),
    comment: z.string().max(2000).optional(),
    status: statusEnum.optional(),
    response: z.string().max(2000).optional()
  })
  .refine((value) => Object.values(value).some((v) => v !== undefined), {
    message: 'At least one field must be provided'
  });

const OWNER_FIELDS = ['rating', 'category', 'comment'] as const;
const STAFF_FIELDS = ['status', 'response'] as const;

const FEEDBACK_SELECT = `
  SELECT f.id, f.trip_id, f.passenger_id, f.rating, f.category, f.comment, f.status,
         f.response, f.responded_at, f.created_at, f.updated_at,
         t.departs_at,
         r.id AS route_id, r.code AS route_code, r.name AS route_name, r.mode AS route_mode,
         u.display_name AS passenger_name,
         ru.display_name AS responder_name
    FROM feedback f
    JOIN trips t ON t.id = f.trip_id
    JOIN routes r ON r.id = t.route_id
    JOIN users u ON u.id = f.passenger_id
    LEFT JOIN users ru ON ru.id = f.responded_by`;

async function detail(id: string): Promise<Record<string, unknown>> {
  const result = await query<Record<string, unknown>>(`${FEEDBACK_SELECT} WHERE f.id = $1`, [id]);
  const row = result.rows[0];
  if (!row) throw notFound('Feedback not found');
  return row;
}

export const feedbackRouter = Router();

/**
 * Feedback visible to the caller: passengers see only entries they wrote;
 * staff/admins see everything (or their own via scope=mine).
 */
feedbackRouter.get('/feedback', requireAuth, validate({ query: listQuery }), async (req, res) => {
  const user = req.user!;
  const q = req.query as unknown as z.infer<typeof listQuery>;
  const staff = isStaffRole(user.role);

  const where: string[] = [];
  const params: unknown[] = [];
  const add = (clause: (n: number) => string, value: unknown) => {
    params.push(value);
    where.push(clause(params.length));
  };

  if (!staff || q.scope === 'mine') add((n) => `f.passenger_id = $${n}`, user.id);
  if (q.status) add((n) => `f.status = $${n}`, q.status);
  if (q.rating !== undefined) add((n) => `f.rating = $${n}`, q.rating);
  if (q.category) add((n) => `f.category = $${n}`, q.category);
  if (q.routeId) add((n) => `r.id = $${n}`, q.routeId);
  if (q.q) {
    params.push(`%${q.q}%`);
    const n = params.length;
    where.push(`(f.comment ILIKE $${n} OR f.response ILIKE $${n} OR r.name ILIKE $${n} OR r.code ILIKE $${n})`);
  }

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const countResult = await query<{ count: number }>(
    `SELECT count(*)::int AS count
       FROM feedback f
       JOIN trips t ON t.id = f.trip_id
       JOIN routes r ON r.id = t.route_id
       ${whereSql}`,
    params
  );
  const total = countResult.rows[0]?.count ?? 0;

  params.push(q.pageSize, offset(q));
  const list = await query<Record<string, unknown>>(
    `${FEEDBACK_SELECT} ${whereSql} ORDER BY f.created_at DESC, f.id DESC
      LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  );

  res.json({ data: list.rows, meta: pageMeta(q.page, q.pageSize, total) });
});

/**
 * Rate a trip. Server-enforced: the trip must have departed and still be
 * inside the 14-day window, and a passenger may rate any trip at most once
 * (unique index — concurrent duplicates resolve to exactly one 201).
 */
feedbackRouter.post(
  '/trips/:id/feedback',
  requireAuth,
  validate({ params: z.object({ id: uuid }), body: createSchema }),
  async (req, res) => {
    const user = req.user!;
    const { id } = req.params as { id: string };
    const body = req.body as z.infer<typeof createSchema>;

    const trip = await query<{ departs_at: string }>('SELECT departs_at FROM trips WHERE id = $1', [id]);
    if (trip.rows.length === 0) throw notFound('Trip not found');

    const verdict = feedbackWindow(trip.rows[0].departs_at);
    if (verdict === 'not_departed') throw conflict('This trip has not departed yet');
    if (verdict === 'closed') {
      throw conflict(`The feedback window closed ${FEEDBACK_WINDOW_DAYS} days after departure`);
    }

    const feedbackId = await withTransaction(async (client) => {
      try {
        const inserted = await client.query<{ id: string }>(
          `INSERT INTO feedback (trip_id, passenger_id, rating, category, comment)
           VALUES ($1, $2, $3, $4, $5) RETURNING id`,
          [id, user.id, body.rating, body.category, body.comment]
        );
        const newId = inserted.rows[0].id;
        await client.query(
          `INSERT INTO feedback_events (feedback_id, actor_id, type, to_value)
           VALUES ($1, $2, 'created', $3)`,
          [newId, user.id, String(body.rating)]
        );
        return newId;
      } catch (error) {
        if ((error as { code?: string }).code === '23505') {
          throw conflict('You have already rated this trip');
        }
        throw error;
      }
    });

    res.status(201).json({ data: await detail(feedbackId) });
  }
);

feedbackRouter.get(
  '/feedback/:id',
  requireAuth,
  validate({ params: z.object({ id: uuid }) }),
  async (req, res) => {
    const { id } = req.params as { id: string };
    await resolveFeedback(query, id, req.user!);
    res.json({ data: await detail(id) });
  }
);

/**
 * Owner edits (rating/category/comment) are allowed only while the feedback is
 * `open`; staff may respond and walk the status lifecycle. Transitioning beyond
 * `open` requires an official response to exist.
 */
feedbackRouter.patch(
  '/feedback/:id',
  requireAuth,
  validate({ params: z.object({ id: uuid }), body: updateSchema }),
  async (req, res) => {
    const user = req.user!;
    const { id } = req.params as { id: string };
    const access = await resolveFeedback(query, id, user);
    const body = req.body as Partial<z.infer<typeof updateSchema>>;

    const wantsOwnerField = OWNER_FIELDS.some((field) => body[field] !== undefined);
    const wantsStaffField = STAFF_FIELDS.some((field) => body[field] !== undefined);

    if (wantsOwnerField && !access.isOwner) {
      throw forbidden('Only the passenger who wrote this feedback can change its rating');
    }
    if (wantsStaffField && !access.isStaff) {
      throw forbidden('Only transport staff can respond or change the status');
    }
    if (wantsOwnerField && access.feedback.status !== 'open') {
      throw conflict('This feedback can no longer be edited after acknowledgment');
    }

    const fromStatus = access.feedback.status;
    const finalStatus = (body.status ?? fromStatus) as FeedbackStatus;
    if (body.status !== undefined && body.status !== fromStatus) {
      if (!ALLOWED_TRANSITIONS[fromStatus].includes(body.status as FeedbackStatus)) {
        throw conflict(`Cannot move feedback from ${fromStatus} to ${body.status}`);
      }
    }

    // The official response travels with the status: no acknowledgment or
    // resolution without words for the passenger.
    const finalResponse = body.response ?? access.feedback.response;
    if (finalStatus !== 'open' && finalResponse.trim() === '') {
      throw badRequest(`An official response is required before marking feedback ${finalStatus}`);
    }

    const responseChanged = body.response !== undefined && body.response !== access.feedback.response;
    // An empty response is only meaningful as a full clear - and only while the
    // entry is (back) open; the DB also requires responded_at to go with it.
    const clearingResponse = responseChanged && (body.response ?? '').trim() === '';

    const sets: string[] = [];
    const params: unknown[] = [];
    const add = (column: string, value: unknown) => {
      params.push(value);
      sets.push(`${column} = $${params.length}`);
    };
    if (body.rating !== undefined) add('rating', body.rating);
    if (body.category !== undefined) add('category', body.category);
    if (body.comment !== undefined) add('comment', body.comment);
    if (body.status !== undefined && body.status !== fromStatus) add('status', body.status);
    if (responseChanged) {
      add('response', clearingResponse ? '' : body.response);
      add('responded_by', clearingResponse ? null : user.id);
      add('responded_at', clearingResponse ? null : new Date().toISOString());
    }
    if (sets.length === 0) {
      throw conflict(
        body.status !== undefined
          ? `Feedback is already ${String(body.status).replace('_', ' ')}`
          : 'No fields to update'
      );
    }
    sets.push('updated_at = now()');
    params.push(id);

    await withTransaction(async (client) => {
      const updated = await client.query(
        `UPDATE feedback SET ${sets.join(', ')} WHERE id = $${params.length} RETURNING id`,
        params as never
      );
      if ((updated.rowCount ?? 0) === 0) throw notFound('Feedback not found');

      if (body.status !== undefined && body.status !== fromStatus) {
        await client.query(
          `INSERT INTO feedback_events (feedback_id, actor_id, type, from_value, to_value)
           VALUES ($1, $2, 'status_changed', $3, $4)`,
          [id, user.id, fromStatus, body.status]
        );
      }
      if (responseChanged && !clearingResponse) {
        await client.query(
          `INSERT INTO feedback_events (feedback_id, actor_id, type) VALUES ($1, $2, 'responded')`,
          [id, user.id]
        );
      }
    });

    res.json({ data: await detail(id) });
  }
);

/** Activity trail: created / status_changed / responded with actor names. */
feedbackRouter.get(
  '/feedback/:id/events',
  requireAuth,
  validate({ params: z.object({ id: uuid }) }),
  async (req, res) => {
    const { id } = req.params as { id: string };
    await resolveFeedback(query, id, req.user!);
    const result = await query(
      `SELECT e.id, e.feedback_id, e.actor_id, e.type, e.from_value, e.to_value, e.created_at,
              u.display_name AS actor_name
         FROM feedback_events e
         LEFT JOIN users u ON u.id = e.actor_id
        WHERE e.feedback_id = $1
        ORDER BY e.created_at ASC`,
      [id]
    );
    res.json({ data: result.rows });
  }
);
