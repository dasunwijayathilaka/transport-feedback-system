import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, errorMessage, type PageMeta } from '../api';
import { useAuth } from '../auth';
import { EmptyState, ErrorBanner, LoadingBlock, Pagination, Stars, statusBadge } from '../components/ui';
import { CATEGORIES, CATEGORY_LABELS, RATINGS, STATUSES, type Feedback, type Route } from '../types';

const EMPTY_META: PageMeta = { page: 1, pageSize: 20, total: 0, totalPages: 1 };

function formatWhen(iso: string): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return iso;
  return new Date(t).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export default function FeedbackPage() {
  const { user } = useAuth();
  const staff = user!.role === 'admin' || user!.role === 'staff';
  const [params, setParams] = useSearchParams();
  const [rows, setRows] = useState<Feedback[] | null>(null);
  const [meta, setMeta] = useState<PageMeta>(EMPTY_META);
  const [error, setError] = useState('');

  const status = params.get('status') ?? '';
  const rating = params.get('rating') ?? '';
  const category = params.get('category') ?? '';
  const routeId = params.get('routeId') ?? '';
  const scope = params.get('scope') ?? 'all';
  const q = params.get('q') ?? '';
  const page = Number(params.get('page') ?? '1');
  const [searchDraft, setSearchDraft] = useState(q);
  const [routes, setRoutes] = useState<Route[]>([]);

  useEffect(() => {
    let cancelled = false;
    api
      .get<Route[]>('/api/routes')
      .then((data) => {
        if (!cancelled) setRoutes(data);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const update = useCallback(
    (patch: Record<string, string>) => {
      const next = new URLSearchParams(params);
      for (const [key, value] of Object.entries(patch)) {
        if (value) next.set(key, value);
        else next.delete(key);
      }
      if (!('page' in patch)) next.delete('page');
      setParams(next);
    },
    [params, setParams]
  );

  useEffect(() => {
    let cancelled = false;
    const query = new URLSearchParams({ page: String(page), pageSize: '20' });
    if (status) query.set('status', status);
    if (rating) query.set('rating', rating);
    if (category) query.set('category', category);
    if (routeId) query.set('routeId', routeId);
    if (q) query.set('q', q);
    if (staff && scope !== 'all') query.set('scope', scope);

    api
      .list<Feedback>('/api/feedback?' + query.toString())
      .then(({ data, meta: m }) => {
        if (!cancelled) {
          setRows(data);
          setMeta(m);
        }
      })
      .catch((e) => {
        if (!cancelled) setError(errorMessage(e));
      });
    return () => {
      cancelled = true;
    };
  }, [status, rating, category, routeId, scope, q, page, staff]);

  const onSearch = (event: React.FormEvent) => {
    event.preventDefault();
    update({ q: searchDraft.trim() });
  };

  if (error && !rows) return <ErrorBanner message={error} />;
  if (!rows) return <LoadingBlock label="Loading feedback" />;

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>{staff ? 'All feedback' : 'My feedback'}</h1>
          <p className="muted">
            {staff
              ? 'Every rating from every passenger — filter by status, score, line or free text.'
              : 'Every journey you have rated, with the official responses.'}
          </p>
        </div>
        <div className="table-actions">
          <Link className="btn btn-primary" to="/routes">
            Rate a journey
          </Link>
        </div>
      </div>
      <ErrorBanner message={error} onDismiss={() => setError('')} />

      <div className="card">
        <div className="filters">
          <form className="inline-form" onSubmit={onSearch} role="search">
            <input
              id="filter-search"
              type="search"
              placeholder="Search comments, responses, lines…"
              value={searchDraft}
              onChange={(e) => setSearchDraft(e.target.value)}
              aria-label="Search feedback"
            />
            <button className="btn btn-ghost btn-sm" type="submit">
              Search
            </button>
          </form>
          <select id="filter-status" aria-label="Filter by status" value={status} onChange={(e) => update({ status: e.target.value })}>
            <option value="">All statuses</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <select id="filter-rating" aria-label="Filter by rating" value={rating} onChange={(e) => update({ rating: e.target.value })}>
            <option value="">All ratings</option>
            {RATINGS.slice()
              .reverse()
              .map((r) => (
                <option key={r} value={String(r)}>
                  {r} star{r === 1 ? '' : 's'}
                </option>
              ))}
          </select>
          <select id="filter-category" aria-label="Filter by category" value={category} onChange={(e) => update({ category: e.target.value })}>
            <option value="">All categories</option>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {CATEGORY_LABELS[c]}
              </option>
            ))}
          </select>
          <select id="filter-route" aria-label="Filter by route" value={routeId} onChange={(e) => update({ routeId: e.target.value })}>
            <option value="">All routes</option>
            {routes.map((r) => (
              <option key={r.id} value={r.id}>
                {r.code} {r.name}
              </option>
            ))}
          </select>
          {staff && (
            <select id="filter-scope" aria-label="Filter by author" value={scope} onChange={(e) => update({ scope: e.target.value })}>
              <option value="all">Everyone's feedback</option>
              <option value="mine">Written by me</option>
            </select>
          )}
          <button
            className="btn btn-ghost btn-sm"
            id="btn-clear-filters"
            type="button"
            onClick={() => setParams(new URLSearchParams())}
            disabled={!status && !rating && !category && !routeId && !q && scope === 'all'}
          >
            Clear
          </button>
        </div>

        {rows.length === 0 ? (
          <EmptyState
            title="No feedback matches"
            hint="Adjust the filters, or rate a journey you have taken."
            action={
              <Link className="btn btn-primary" to="/routes">
                Rate a journey
              </Link>
            }
          />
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
                  <th>Response</th>
                  <th>Given</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((f) => (
                  <tr key={f.id} data-status={f.status}>
                    <td className="cell-title">
                      <span className="mono muted">{f.route_code}</span> {f.route_name}
                      <div className="cell-sub">departs {formatWhen(f.departs_at)}</div>
                    </td>
                    <td>
                      <Stars value={f.rating} label={`${f.rating} out of 5`} />
                    </td>
                    <td>{CATEGORY_LABELS[f.category]}</td>
                    <td>{statusBadge(f.status)}</td>
                    {staff && <td>{f.passenger_name}</td>}
                    <td>
                      {f.response ? (
                        <span className="badge badge-success">official response</span>
                      ) : (
                        <span className="muted">—</span>
                      )}
                    </td>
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
        <Pagination meta={meta} onChange={(p) => update({ page: String(p) })} />
      </div>
    </div>
  );
}
