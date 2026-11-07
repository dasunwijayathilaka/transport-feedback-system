import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { api, errorMessage } from '../api';
import { useAuth } from '../auth';
import {
  EmptyState,
  ErrorBanner,
  Field,
  LoadingBlock,
  Modal,
  Stars,
  SuccessBanner,
  modeBadge
} from '../components/ui';
import { MODES, MODE_LABELS, type Route, type TransportMode } from '../types';

export default function RoutesPage() {
  const { user } = useAuth();
  const isAdmin = user!.role === 'admin';
  const [rows, setRows] = useState<Route[] | null>(null);
  const [draft, setDraft] = useState<{ code: string; name: string; mode: TransportMode } | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setRows(await api.get<Route[]>('/api/routes'));
    } catch (e) {
      setError(errorMessage(e));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const create = async (event: FormEvent) => {
    event.preventDefault();
    if (!draft) return;
    setBusy(true);
    setError('');
    try {
      await api.post('/api/routes', draft);
      setDraft(null);
      setNotice('Route created.');
      await load();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  if (!rows) return <LoadingBlock label="Loading routes" />;

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>Routes &amp; trips</h1>
          <p className="muted">
            {isAdmin
              ? 'Every line with its live average — manage routes and add departures.'
              : 'Browse the timetable and rate journeys you have taken.'}
          </p>
        </div>
        {isAdmin && (
          <div className="table-actions">
            <button className="btn btn-primary" id="btn-new-route" onClick={() => setDraft({ code: '', name: '', mode: 'bus' })}>
              + New route
            </button>
          </div>
        )}
      </div>
      <ErrorBanner message={error} onDismiss={() => setError('')} />
      <SuccessBanner message={notice} onDismiss={() => setNotice('')} />

      <div className="card">
        {rows.length === 0 ? (
          <EmptyState title="No routes" hint="The timetable is empty." />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Route</th>
                  <th>Mode</th>
                  <th className="num">Trips</th>
                  <th className="num">Departed</th>
                  <th>Average</th>
                  <th className="num">Feedback</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td className="cell-title mono">{r.code}</td>
                    <td>
                      <Link to={`/routes/${r.id}`}>{r.name}</Link>
                      {!r.is_active && <span className="badge badge-muted" style={{ marginLeft: 6 }}>retired</span>}
                    </td>
                    <td>{modeBadge(r.mode)}</td>
                    <td className="num">{r.trip_count}</td>
                    <td className="num">{r.departed_trip_count}</td>
                    <td>
                      {r.feedback_count > 0 ? (
                        <>
                          <Stars value={r.avg_rating} label={`${r.avg_rating} out of 5`} />{' '}
                          <span className="muted">{r.avg_rating.toFixed(1)}</span>
                        </>
                      ) : (
                        <span className="muted">no ratings yet</span>
                      )}
                    </td>
                    <td className="num">{r.feedback_count}</td>
                    <td className="row-actions">
                      <Link className="btn btn-ghost btn-sm" to={`/routes/${r.id}`}>
                        Trips
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {draft && (
        <Modal title="New route" onClose={() => setDraft(null)}>
          <form onSubmit={create} noValidate>
            <div className="form-grid">
              <Field label="Code" htmlFor="nr-code" required hint="2–12 characters, e.g. B42">
                <input
                  id="nr-code"
                  required
                  minLength={2}
                  maxLength={12}
                  value={draft.code}
                  onChange={(e) => setDraft({ ...draft, code: e.target.value })}
                />
              </Field>
              <Field label="Mode" htmlFor="nr-mode">
                <select
                  id="nr-mode"
                  value={draft.mode}
                  onChange={(e) => setDraft({ ...draft, mode: e.target.value as TransportMode })}
                >
                  {MODES.map((m) => (
                    <option key={m} value={m}>
                      {MODE_LABELS[m]}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <Field label="Name" htmlFor="nr-name" required>
              <input
                id="nr-name"
                required
                minLength={2}
                maxLength={120}
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              />
            </Field>
            <div className="form-actions">
              <button type="button" className="btn btn-ghost" onClick={() => setDraft(null)} disabled={busy}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" id="btn-save-route" disabled={busy}>
                {busy ? 'Saving…' : 'Create route'}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
