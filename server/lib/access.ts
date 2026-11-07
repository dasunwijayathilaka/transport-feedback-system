import type { QueryResult, QueryResultRow } from 'pg';
import { notFound } from './errors';

/**
 * Anything that can run parameterised SQL: the pool-level helper in db/pool.ts
 * or a transaction client.
 */
export type QueryFn = <T extends QueryResultRow = QueryResultRow>(
  text: string,
  params?: unknown[]
) => Promise<QueryResult<T>>;

export type FeedbackStatus = 'open' | 'acknowledged' | 'resolved';
export type TransportMode = 'bus' | 'metro' | 'tram' | 'ferry';
export type FeedbackCategory = 'punctuality' | 'cleanliness' | 'safety' | 'staff' | 'information' | 'comfort';

export const FEEDBACK_STATUSES: FeedbackStatus[] = ['open', 'acknowledged', 'resolved'];
export const TRANSPORT_MODES: TransportMode[] = ['bus', 'metro', 'tram', 'ferry'];
export const FEEDBACK_CATEGORIES: FeedbackCategory[] = [
  'punctuality',
  'cleanliness',
  'safety',
  'staff',
  'information',
  'comfort'
];

/**
 * A passenger may rate a trip from departure until this many days after it.
 * Before departure there is nothing to experience; long after, the record has
 * left the reporting window. Enforced server-side against the server clock.
 */
export const FEEDBACK_WINDOW_DAYS = 14;

/** Legal status moves. Anything else (incl. same-status) is a 409. */
export const ALLOWED_TRANSITIONS: Record<FeedbackStatus, FeedbackStatus[]> = {
  open: ['acknowledged', 'resolved'],
  acknowledged: ['open', 'resolved'],
  resolved: ['acknowledged']
};

export interface FeedbackRow {
  id: string;
  trip_id: string;
  passenger_id: string;
  rating: number;
  category: FeedbackCategory;
  comment: string;
  status: FeedbackStatus;
  response: string;
  responded_by: string | null;
  responded_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface FeedbackAccess {
  feedback: FeedbackRow;
  /** Staff and admins — the only callers allowed to respond or change status. */
  isStaff: boolean;
  /** The passenger who wrote the feedback. */
  isOwner: boolean;
}

/**
 * Resolves a feedback entry and the caller's relationship to it.
 *
 * The rule this exists to enforce: feedback is visible only to the passenger
 * who wrote it and to support staff (staff/admins). Anyone else gets 404
 * rather than 403, so feedback ids cannot be probed for existence.
 */
export async function resolveFeedback(
  db: QueryFn,
  feedbackId: string,
  user: { id: string; role: string }
): Promise<FeedbackAccess> {
  const result = await db<FeedbackRow>(
    `SELECT id, trip_id, passenger_id, rating, category, comment, status, response,
            responded_by, responded_at, created_at, updated_at
       FROM feedback WHERE id = $1`,
    [feedbackId]
  );
  const feedback = result.rows[0];
  if (!feedback) throw notFound('Feedback not found');

  const isStaff = isStaffRole(user.role);
  const isOwner = feedback.passenger_id === user.id;
  if (!isStaff && !isOwner) throw notFound('Feedback not found');
  return { feedback, isStaff, isOwner };
}

export function isStaffRole(role: string): boolean {
  return role === 'staff' || role === 'admin';
}

export type WindowVerdict = 'not_departed' | 'closed' | null;

/**
 * Feedback window check against the server clock: open at departure, closed
 * FEEDBACK_WINDOW_DAYS later. Pure so both route handlers and tests can call it.
 */
export function feedbackWindow(departsAt: Date | string | number, now = Date.now()): WindowVerdict {
  const departs = new Date(departsAt).getTime();
  if (Number.isNaN(departs)) return 'closed';
  if (now < departs) return 'not_departed';
  if (now > departs + FEEDBACK_WINDOW_DAYS * 86400_000) return 'closed';
  return null;
}
