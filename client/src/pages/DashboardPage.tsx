import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, errorMessage } from '../api';
import { useAuth } from '../auth';
import { DonutChart } from '../components/charts';
import { ErrorBanner, LoadingBlock, StatCard, Stars, statusBadge } from '../components/ui';
import { CATEGORY_LABELS, type Dashboard, type FeedbackStatus } from '../types';

const STATUS_COLORS: Record<string, string> = {
  open: '#ef4444',
  acknowledged: '#0369a1',
  resolved: '#10b981'
};

const RATING_COLORS: Record<string, string> = {
  '1': '#dc2626',
  '2': '#f59e0b',
  '3': '#94a3b8',
  '4': '#0ea5e9',
  '5': '#10b981'
};

const CATEGORY_COLORS: Record<string, string> = {
  punctuality: '#dc2626',
  cleanliness: '#0369a1',
  safety: '#f59e0b',
  staff: '#10b981',
  information: '#8b5cf6',
  comfort: '#94a3b8'
};

function formatWhen(iso: string): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return iso;
  return new Date(t).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

export default function DashboardPage() {
  const { user } = useAuth();
  const staff = user!.role === 'admin' || user!.role === 'staff';
  const [data, setData] = useState<Dashboard | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    api
      .get<Dashboard>('/api/dashboard')
      .then((d) => {
        if (!cancelled) setData(d);
      })
      .catch((e) => {
        if (!cancelled) setError(errorMessage(e));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (error && !data) return <ErrorBanner message={error} />;
  if (!data) return <LoadingBlock label="Loading dashboard" />;

  const c = data.counts;
  const statusSlices = (['open', 'acknowledged', 'resolved'] as FeedbackStatus[]).map((s) => ({
    label: s,
    value: c[s],
    color: STATUS_COLORS[s]
  }));
  const ratingSlices = [5, 4, 3, 2, 1].map((r) => ({
    label: `${r} star${r === 1 ? '' : 's'}`,
    value: data.rating[String(r)] ?? 0,
    color: RATING_COLORS[String(r)]
  }));
  const categorySlices = Object.entries(data.category)
    .filter(([, v]) => v > 0)
    .map(([k, v]) => ({
      label: CATEGORY_LABELS[k as keyof typeof CATEGORY_LABELS] ?? k,
      value: v,
      color: CATEGORY_COLORS[k] ?? '#94a3b8'
    }));

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>{staff ? 'Network feedback overview' : 'My feedback'}</h1>
          <p className="muted">
            {staff
              ? 'Ratings, response backlog and performance across every line.'
              : 'The journeys you have rated and how the team responded.'}
          </p>
        </div>
        <div className="table-actions">
          <Link className="btn btn-primary" to="/routes">
            Rate a journey
          </Link>
          <Link className="btn btn-ghost" to="/feedback">
            {staff ? 'All feedback' : 'My feedback'}
          </Link>
        </div>
      </div>
      <ErrorBanner message={error} onDismiss={() => setError('')} />

      <div className="stats-grid">
        <StatCard
          label={staff ? 'Total feedback' : 'Journeys rated'}
          value={c.total}
          hint={staff ? 'across all lines' : 'by you'}
        />
        <StatCard label="Open" value={c.open} tone={c.open > 0 ? 'danger' : 'success'} hint={staff ? 'needs a response' : 'awaiting response'} />
        <StatCard label="Acknowledged" value={c.acknowledged} tone="info" />
        <StatCard label="Resolved" value={c.resolved} tone="success" />
        <StatCard
          label={staff ? 'Average rating' : 'My average given'}
          value={data.avg_rating === null ? '—' : data.avg_rating.toFixed(1)}
          tone={data.avg_rating !== null && data.avg_rating >= 4 ? 'success' : data.avg_rating !== null && data.avg_rating < 2.5 ? 'warning' : 'default'}
          hint="out of 5"
        />
        {staff && c.open > 0 && (
          <StatCard label="Response backlog" value={c.open} tone="warning" hint="open entries" />
        )}
      </div>

      <div className={staff ? 'grid-3' : 'grid-2'}>
        <div className="card">
          <div className="card-header">
            <h2>By status</h2>
          </div>
          <DonutChart slices={statusSlices} centerLabel="entries" />
        </div>
        <div className="card">
          <div className="card-header">
            <h2>Rating distribution</h2>
          </div>
          <DonutChart slices={ratingSlices} centerLabel="ratings" />
        </div>
        {staff && (
          <div className="card">
            <div className="card-header">
              <h2>By category</h2>
            </div>
            {categorySlices.length === 0 ? (
              <p className="muted">No feedback yet.</p>
            ) : (
              <DonutChart slices={categorySlices} centerLabel="entries" />
            )}
          </div>
        )}
      </div>

      {staff && data.routePerformance && (
        <div className="card">
          <div className="card-header">
            <h2>Route performance</h2>
            <span className="muted">average rating, best first</span>
          </div>
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Route</th>
                  <th>Mode</th>
                  <th className="num">Feedback</th>
                  <th>Average</th>
                  <th className="num">Open</th>
                </tr>
              </thead>
              <tbody>
                {data.routePerformance.map((r) => (
                  <tr key={r.id}>
                    <td className="cell-title">
                      <span className="mono muted">{r.code}</span> <Link to={`/routes/${r.id}`}>{r.name}</Link>
                    </td>
                    <td>{r.mode}</td>
                    <td className="num">{r.feedback_count}</td>
                    <td>
                      <Stars value={r.avg_rating} label={`${r.avg_rating} out of 5`} />{' '}
                      <span className="muted">{r.avg_rating.toFixed(1)}</span>
                    </td>
                    <td className="num">{r.open_count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="card">
        <div className="card-header">
          <h2>Recent activity</h2>
          <Link className="btn btn-ghost btn-sm" to="/feedback">
            View all
          </Link>
        </div>
        {data.recent.length === 0 ? (
          <p className="muted">No feedback yet — rate your first journey from Routes &amp; trips.</p>
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Route</th>
                  <th>Rating</th>
                  <th>Category</th>
                  <th>Status</th>
                  {staff && <th>Passenger</th>}
                  <th>Given</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {data.recent.map((f) => (
                  <tr key={f.id}>
                    <td className="cell-title">
                      <span className="mono muted">{f.route_code}</span> {f.route_name}
                      <div className="cell-sub">departs {formatWhen(f.departs_at)}</div>
                    </td>
                    <td>
                      <Stars value={f.rating} />
                    </td>
                    <td>{CATEGORY_LABELS[f.category]}</td>
                    <td>{statusBadge(f.status)}</td>
                    {staff && <td>{f.passenger_name}</td>}
                    <td className="muted">{formatWhen(f.created_at)}</td>
                    <td className="row-actions">
                      <Link className="btn btn-ghost btn-sm" to={`/feedback/${f.id}`}>
                        Open
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
