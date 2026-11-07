import { Router } from 'express';
import { query } from '../../db/pool';
import { isStaffRole } from '../../lib/access';
import { requireAuth } from '../../middleware/auth';

export const dashboardRouter = Router();

interface CountRow {
  total: number;
  open: number;
  acknowledged: number;
  resolved: number;
  avg_rating: number | null;
}

/**
 * One overview per role:
 *  - passengers see their own submissions (counts, the ratings they gave);
 *  - staff/admins see the fleet-wide picture: volume, average rating,
 *    rating/category distributions, route performance and the newest entries.
 */
dashboardRouter.get('/dashboard', requireAuth, async (req, res) => {
  const user = req.user!;
  const staff = isStaffRole(user.role);

  const countsResult = await query<CountRow>(
    `SELECT count(*)::int AS total,
            count(*) FILTER (WHERE status = 'open')::int AS open,
            count(*) FILTER (WHERE status = 'acknowledged')::int AS acknowledged,
            count(*) FILTER (WHERE status = 'resolved')::int AS resolved,
            round(avg(rating), 1)::float AS avg_rating
       FROM feedback
       ${staff ? '' : 'WHERE passenger_id = $1'}`,
    staff ? [] : [user.id]
  );
  const row = countsResult.rows[0];

  const ratingResult = await query<{ rating: number; count: number }>(
    `SELECT rating, count(*)::int AS count FROM feedback
      ${staff ? '' : 'WHERE passenger_id = $1'} GROUP BY rating ORDER BY rating`,
    staff ? [] : [user.id]
  );

  const categoryResult: { category: string; count: number }[] = staff
    ? (
        await query<{ category: string; count: number }>(
          'SELECT category, count(*)::int AS count FROM feedback GROUP BY category'
        )
      ).rows
    : [];

  const recentResult = await query<Record<string, unknown>>(
    `SELECT f.id, f.rating, f.category, f.status, f.comment, f.created_at,
            r.code AS route_code, r.name AS route_name, t.departs_at,
            u.display_name AS passenger_name
       FROM feedback f
       JOIN trips t ON t.id = f.trip_id
       JOIN routes r ON r.id = t.route_id
       JOIN users u ON u.id = f.passenger_id
      ${staff ? '' : 'WHERE f.passenger_id = $1'}
      ORDER BY f.created_at DESC, f.id DESC
      LIMIT 8`,
    staff ? [] : [user.id]
  );

  const counts: Record<string, number> = {
    total: row?.total ?? 0,
    open: row?.open ?? 0,
    acknowledged: row?.acknowledged ?? 0,
    resolved: row?.resolved ?? 0
  };
  const rating: Record<string, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  for (const r of ratingResult.rows) rating[String(r.rating)] = r.count;
  const category: Record<string, number> = {};
  for (const r of categoryResult) category[r.category] = r.count;

  let routePerformance: Record<string, unknown>[] | undefined;
  if (staff) {
    const perf = await query<Record<string, unknown>>(
      `SELECT r.id, r.code, r.name, r.mode,
              count(f.id)::int AS feedback_count,
              round(avg(f.rating), 1)::float AS avg_rating,
              count(f.id) FILTER (WHERE f.status = 'open')::int AS open_count
         FROM routes r
         LEFT JOIN trips t ON t.route_id = r.id
         LEFT JOIN feedback f ON f.trip_id = t.id
        GROUP BY r.id
       HAVING count(f.id) > 0
        ORDER BY avg(f.rating) DESC NULLS LAST, r.code ASC`
    );
    routePerformance = perf.rows;
  }

  res.json({
    data: {
      scope: staff ? 'all' : 'mine',
      counts,
      avg_rating: row?.avg_rating ?? null,
      rating,
      category,
      recent: recentResult.rows,
      ...(routePerformance ? { routePerformance } : {})
    }
  });
});
