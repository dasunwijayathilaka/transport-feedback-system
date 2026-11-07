import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, errorMessage } from '../api';
import { useAuth } from '../auth';
import { ErrorBanner, Field, LoadingBlock, Modal, Stars, SuccessBanner, modeBadge } from '../components/ui';
import {
  CATEGORIES,
  CATEGORY_LABELS,
  FEEDBACK_WINDOW_DAYS,
  MODES,
  MODE_LABELS,
  RATINGS,
  type FeedbackCategory,
  type Route,
  type TransportMode,
  type Trip
} from '../types';

function formatWhen(iso: string): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return iso;
  return new Date(t).toLocaleString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

/** datetime-local value for a Date (for the admin trip editor). */
function toLocalInput(iso: string): string {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

type TripState = { kind: 'upcoming' } | { kind: 'expired' } | { kind: 'rated'; rating: number } | { kind: 'rateable' };

function tripState(trip: Trip, now = Date.now()): TripState {
  const departs = Date.parse(trip.departs_at);
  if (now < departs) return { kind: 'upcoming' };
  if (now > departs + FEEDBACK_WINDOW_DAYS * 86400_000) return { kind: 'expired' };
  if (trip.my_rating !== null) return { kind: 'rated', rating: trip.my_rating };
  return { kind: 'rateable' };
}

export default function RouteDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const isAdmin = user!.role === 'admin';

  const [route, setRoute] = useState<Route | null>(null);
  const [trips, setTrips] = useState<Trip[] | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  const [routeDraft, setRouteDraft] = useState<{ name: string; mode: TransportMode; isActive: boolean } | null>(null);
  const [tripDraft, setTripDraft] = useState<{ id?: string; departsAt: string } | null>(null);
  const [rateTarget, setRateTarget] = useState<Trip | null>(null);
  const [rating, setRating] = useState(0);
  const [category, setCategory] = useState<FeedbackCategory>('punctuality');
  const [comment, setComment] = useState('');

  const load = useCallback(async () => {
    const [r, t] = await Promise.all([
      api.get<Route>(`/api/routes/${id}`),
      api.list<Trip>(`/api/trips?routeId=${id}&pageSize=100`)
    ]);
    setRoute(r);
    setTrips(t.data);
  }, [id]);

  useEffect(() => {
    load().catch((e) => setError(errorMessage(e)));
  }, [load]);

  const run = async (action: () => Promise<unknown>, message: string) => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await action();
      await load();
      setNotice(message);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const saveRoute = (event: FormEvent) => {
    event.preventDefault();
    if (!routeDraft) return;
    void run(() => api.patch(`/api/routes/${id}`, routeDraft), 'Route updated.');
    setRouteDraft(null);
  };

  const saveTrip = (event: FormEvent) => {
    event.preventDefault();
    if (!tripDraft) return;
    const departsAt = new Date(tripDraft.departsAt).toISOString();
    const action = tripDraft.id
      ? () => api.patch(`/api/trips/${tripDraft.id}`, { departsAt })
      : () => api.post('/api/trips', { routeId: id, departsAt });
    void run(action, tripDraft.id ? 'Departure updated.' : 'Departure scheduled.');
    setTripDraft(null);
  };

  const submitRating = async (event: FormEvent) => {
    event.preventDefault();
    if (!rateTarget || rating < 1) {
      setError('Pick a star rating first.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const created = await api.post<{ id: string }>(`/api/trips/${rateTarget.id}/feedback`, {
        rating,
        category,
        comment: comment.trim()
      });
      navigate(`/feedback/${created.id}`);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  if (error && !route) return <ErrorBanner message={error} />;
  if (!route || !trips) return <LoadingBlock label="Loading route" />;

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <p className="muted" style={{ margin: 0 }}>
            <Link to="/routes">Routes &amp; trips</Link> / <span className="mono">{route.code}</span>
          </p>
          <h1 style={{ marginBottom: 6 }}>
            {route.name} {route.is_active ? null : <span className="badge badge-muted">retired</span>}
          </h1>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            {modeBadge(route.mode)}
            <span className="muted">
              {MODE_LABELS[route.mode]} · {route.trip_count} trips ·{' '}
              {route.feedback_count > 0 ? `${route.avg_rating.toFixed(1)} avg from ${route.feedback_count} ratings` : 'no ratings yet'}
            </span>
          </div>
        </div>
        {isAdmin && (
          <div className="table-actions">
            <button className="btn btn-ghost btn-sm" id="btn-edit-route" onClick={() => setRouteDraft({ name: route.name, mode: route.mode, isActive: route.is_active })}>
              Edit route
            </button>
            <button className="btn btn-primary btn-sm" id="btn-new-trip" onClick={() => setTripDraft({ departsAt: toLocalInput(new Date(Date.now() + 86400_000).toISOString()) })}>
              + New trip
            </button>
          </div>
        )}
      </div>

      <ErrorBanner message={error} onDismiss={() => setError('')} />
      <SuccessBanner message={notice} onDismiss={() => setNotice('')} />

      <div className="card">
        <div className="card-header">
          <h2>Departures</h2>
          <span className="muted">
            rate within {FEEDBACK_WINDOW_DAYS} days of departure
          </span>
        </div>
        {trips.length === 0 ? (
          <p className="muted">No departures scheduled yet.</p>
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Departs</th>
                  <th className="num">Ratings</th>
                  <th>Average</th>
                  <th>Your rating</th>
                  <th>Status</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {trips.map((t) => {
                  const state = tripState(t);
                  return (
                    <tr key={t.id}>
                      <td className="cell-title">{formatWhen(t.departs_at)}</td>
                      <td className="num">{t.feedback_count}</td>
                      <td>
                        {t.feedback_count > 0 ? (
                          <>
                            <Stars value={t.avg_rating} /> <span className="muted">{t.avg_rating.toFixed(1)}</span>
                          </>
                        ) : (
                          <span className="muted">—</span>
                        )}
                      </td>
                      <td>{state.kind === 'rated' ? <Stars value={state.rating} label={`You rated ${state.rating}`} /> : <span className="muted">not rated</span>}</td>
                      <td>
                        {state.kind === 'upcoming' && <span className="badge badge-info">upcoming</span>}
                        {state.kind === 'expired' && <span className="badge badge-muted">window closed</span>}
                        {state.kind === 'rated' && <span className="badge badge-success">rated</span>}
                        {state.kind === 'rateable' && <span className="badge badge-warning">rateable</span>}
                      </td>
                      <td className="row-actions">
                        {state.kind === 'rateable' && (
                          <button
                            className="btn btn-primary btn-sm"
                            data-rate={t.id}
                            id={`rate-trip-${t.id.slice(0, 8)}`}
                            onClick={() => {
                              setRateTarget(t);
                              setRating(0);
                              setCategory('punctuality');
                              setComment('');
                              setError('');
                            }}
                          >
                            Rate trip
                          </button>
                        )}
                        {isAdmin && (
                          <button
                            className="btn btn-ghost btn-sm"
                            onClick={() => setTripDraft({ id: t.id, departsAt: toLocalInput(t.departs_at) })}
                          >
                            Edit
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {routeDraft && (
        <Modal title="Edit route" onClose={() => setRouteDraft(null)}>
          <form onSubmit={saveRoute} noValidate>
            <Field label="Name" htmlFor="er-name" required>
              <input id="er-name" required minLength={2} value={routeDraft.name} onChange={(e) => setRouteDraft({ ...routeDraft, name: e.target.value })} />
            </Field>
            <Field label="Mode" htmlFor="er-mode">
              <select id="er-mode" value={routeDraft.mode} onChange={(e) => setRouteDraft({ ...routeDraft, mode: e.target.value as TransportMode })}>
                {MODES.map((m) => (
                  <option key={m} value={m}>
                    {MODE_LABELS[m]}
                  </option>
                ))}
              </select>
            </Field>
            <label style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 12 }}>
              <input id="er-active" type="checkbox" checked={routeDraft.isActive} onChange={(e) => setRouteDraft({ ...routeDraft, isActive: e.target.checked })} />
              Active (unchecked retires the line from new planning)
            </label>
            <div className="form-actions">
              <button type="button" className="btn btn-ghost" onClick={() => setRouteDraft(null)} disabled={busy}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" id="btn-save-route-edit" disabled={busy}>
                {busy ? 'Saving…' : 'Save changes'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {tripDraft && (
        <Modal title={tripDraft.id ? 'Edit departure' : 'New departure'} onClose={() => setTripDraft(null)}>
          <form onSubmit={saveTrip} noValidate>
            <Field label="Departs" htmlFor={tripDraft.id ? 'et-departs' : 'nt-departs'} required hint="Local time">
              <input
                id={tripDraft.id ? 'et-departs' : 'nt-departs'}
                type="datetime-local"
                required
                value={tripDraft.departsAt}
                onChange={(e) => setTripDraft({ ...tripDraft, departsAt: e.target.value })}
              />
            </Field>
            <div className="form-actions">
              <button type="button" className="btn btn-ghost" onClick={() => setTripDraft(null)} disabled={busy}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" id="btn-save-trip" disabled={busy}>
                {busy ? 'Saving…' : tripDraft.id ? 'Save departure' : 'Schedule trip'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {rateTarget && (
        <Modal title={`Rate ${rateTarget.route_code} · ${formatWhen(rateTarget.departs_at)}`} onClose={() => setRateTarget(null)}>
          <form onSubmit={submitRating} noValidate>
            <Field label="Overall rating" htmlFor="rate-picker" required>
              <div className="star-picker" id="rate-picker" role="radiogroup" aria-label="Star rating">
                {RATINGS.map((r) => (
                  <button
                    key={r}
                    type="button"
                    id={`rate-${r}`}
                    aria-label={`${r} star${r === 1 ? '' : 's'}`}
                    aria-pressed={rating === r}
                    className={rating >= r ? 'active' : ''}
                    onClick={() => setRating(r)}
                  >
                    {rating >= r ? '★' : '☆'}
                  </button>
                ))}
              </div>
            </Field>
            <Field label="Category" htmlFor="rate-category">
              <select id="rate-category" value={category} onChange={(e) => setCategory(e.target.value as FeedbackCategory)}>
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {CATEGORY_LABELS[c]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Comment" htmlFor="rate-comment" hint="Optional — what went well or badly?">
              <textarea
                id="rate-comment"
                rows={4}
                maxLength={2000}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="The platform display was wrong again…"
              />
            </Field>
            <div className="form-actions">
              <button type="button" className="btn btn-ghost" onClick={() => setRateTarget(null)} disabled={busy}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" id="btn-rate-submit" disabled={busy || rating < 1}>
                {busy ? 'Submitting…' : 'Submit rating'}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
