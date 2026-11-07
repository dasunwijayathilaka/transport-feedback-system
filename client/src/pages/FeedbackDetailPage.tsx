import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, errorMessage } from '../api';
import { useAuth } from '../auth';
import { ErrorBanner, Field, LoadingBlock, Stars, statusBadge } from '../components/ui';
import {
  ALLOWED_TRANSITIONS,
  CATEGORIES,
  CATEGORY_LABELS,
  type Feedback,
  type FeedbackEvent,
  type FeedbackStatus
} from '../types';

const STATUS_VERBS: Record<FeedbackStatus, Partial<Record<FeedbackStatus, string>>> = {
  open: { acknowledged: 'Acknowledge', resolved: 'Acknowledge & resolve' },
  acknowledged: { open: 'Reopen', resolved: 'Resolve' },
  resolved: { acknowledged: 'Reopen' }
};

/** One button per legal target — the server refuses anything else with 409. */
function legalTargets(status: FeedbackStatus): FeedbackStatus[] {
  return ALLOWED_TRANSITIONS[status];
}

function formatWhen(iso: string | null): string {
  if (!iso) return '—';
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return iso;
  return new Date(t).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export default function FeedbackDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const staff = user!.role === 'admin' || user!.role === 'staff';

  const [entry, setEntry] = useState<Feedback | null>(null);
  const [events, setEvents] = useState<FeedbackEvent[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [response, setResponse] = useState('');
  const [busy, setBusy] = useState(false);

  const [editOpen, setEditOpen] = useState(false);
  const [editDraft, setEditDraft] = useState<{ rating: number; category: Feedback['category']; comment: string }>({
    rating: 5,
    category: 'punctuality',
    comment: ''
  });
  const [editError, setEditError] = useState('');

  const load = useCallback(async () => {
    try {
      const [found, trail] = await Promise.all([
        api.get<Feedback>(`/api/feedback/${id}`),
        api.list<FeedbackEvent>(`/api/feedback/${id}/events`)
      ]);
      setEntry(found);
      setResponse(found.response ?? '');
      setEvents(trail.data);
      setError('');
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  /**
   * A status move the staff UI offers, carrying the official response the
   * server requires before leaving `open`.
   */
  const transition = async (next: FeedbackStatus, event: FormEvent) => {
    event.preventDefault();
    if (!entry) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await api.patch(`/api/feedback/${entry.id}`, { status: next, response: response.trim() });
      await load();
      setNotice(`Feedback ${next}.`);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const saveEdit = async (event: FormEvent) => {
    event.preventDefault();
    if (!entry) return;
    setBusy(true);
    setEditError('');
    try {
      await api.patch(`/api/feedback/${entry.id}`, {
        rating: editDraft.rating,
        category: editDraft.category,
        comment: editDraft.comment.trim()
      });
      setEditOpen(false);
      await load();
      setNotice('Your rating has been updated.');
    } catch (e) {
      setEditError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  if (error && !entry) return <ErrorBanner message={error} />;
  if (!entry) return <LoadingBlock label="Loading entry" />;

  const isOwner = entry.passenger_id === user!.id;
  const ownerEditable = isOwner && entry.status === 'open';
  const targets = legalTargets(entry.status);
  // Moving beyond `open` requires words; reopening does not.
  const missingWords = response.trim().length === 0 && targets.some((t) => t !== 'open');

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <Link className="muted" to="/feedback">
            ← Back to {staff ? 'all feedback' : 'my feedback'}
          </Link>
          <h1>
            <span className="mono">{entry.route_code}</span> {entry.route_name}
          </h1>
          <p className="muted">
            {entry.route_mode} line · departed {formatWhen(entry.departs_at)} · rated by{' '}
            {staff ? entry.passenger_name : 'you'} on {formatWhen(entry.created_at)}
          </p>
        </div>
        {statusBadge(entry.status)}
      </div>
      <ErrorBanner message={error} onDismiss={() => setError('')} />
      {notice && (
        <div className="alert alert-success" role="status">
          <span>{notice}</span>
        </div>
      )}

      <div className="split">
        <div className="card">
          <div className="card-header">
            <h2>The rating</h2>
            {ownerEditable && (
              <button
                className="btn btn-ghost btn-sm"
                id="btn-edit-rating"
                onClick={() => {
                  setEditDraft({ rating: entry.rating, category: entry.category, comment: entry.comment });
                  setEditError('');
                  setEditOpen(true);
                }}
              >
                Edit my rating
              </button>
            )}
          </div>
          <div className="entry-rating">
            <Stars value={entry.rating} label={`${entry.rating} out of 5`} />
            <span className="badge">{CATEGORY_LABELS[entry.category]}</span>
          </div>
          {entry.comment ? (
            <p className="entry-comment">“{entry.comment}”</p>
          ) : (
            <p className="muted">No written comment was left for this journey.</p>
          )}
          <p className="muted small">
            Given {formatWhen(entry.created_at)}
            {entry.updated_at !== entry.created_at ? ` · edited ${formatWhen(entry.updated_at)}` : ''}
          </p>
        </div>

        {entry.response ? (
          <div className="card response-card">
            <h3>Response from operations</h3>
            <p>{entry.response}</p>
            {entry.responder_name && (
              <p className="muted small">
                {entry.responder_name} · {formatWhen(entry.responded_at)}
              </p>
            )}
          </div>
        ) : (
          staff && (
            <div className="card muted">
              <h3>Response</h3>
              <p>No official response yet — write one below to move this entry forward.</p>
            </div>
          )
        )}
      </div>

      {staff && (
        <div className="card" id="respond-card">
          <h3>Staff actions</h3>
          <ErrorBanner message={error} onDismiss={() => setError('')} />
          <form onSubmit={(e) => e.preventDefault()} noValidate>
            <Field
              label="Official response"
              htmlFor="staff-response"
              hint="Required before acknowledging or resolving — the passenger sees this text."
              error={missingWords ? 'Write a response of at least 1 character to move beyond open.' : undefined}
            >
              <textarea
                id="staff-response"
                rows={3}
                maxLength={2000}
                value={response}
                onChange={(e) => setResponse(e.target.value)}
                placeholder="Thank you for reporting. We have inspected the 22:10 departure…"
                disabled={busy}
              />
            </Field>
            <div className="form-actions">
              {targets.map((target) => {
                const needsWords = target !== 'open';
                return (
                  <button
                    key={target}
                    className={target === 'resolved' ? 'btn btn-primary' : 'btn btn-ghost'}
                    id={`btn-transition-${target}`}
                    type="button"
                    disabled={busy || (needsWords && response.trim().length === 0)}
                    onClick={(e) => void transition(target, e)}
                  >
                    {STATUS_VERBS[entry.status][target]} → {target}
                  </button>
                );
              })}
            </div>
          </form>
          <p className="muted small">
            The server only allows {targets.join(' or ')} from <strong>{entry.status}</strong>, and
            never beyond <strong>open</strong> without a written response.
          </p>
        </div>
      )}

      <div className="card">
        <h3>Activity trail</h3>
        <ul className="event-trail">
          {events.map((ev) => (
            <li key={ev.id}>
              <span className="event-time muted">{formatWhen(ev.created_at)}</span>
              <span>
                {ev.type === 'created' && `Rated ${ev.to_value ?? ''} stars${ev.actor_name ? ` — ${ev.actor_name}` : ''}`}
                {ev.type === 'responded' && `Official response written${ev.actor_name ? ` — ${ev.actor_name}` : ''}`}
                {ev.type === 'status_changed' &&
                  `Status ${ev.from_value} → ${ev.to_value}${ev.actor_name ? ` — ${ev.actor_name}` : ''}`}
              </span>
            </li>
          ))}
        </ul>
      </div>

      {editOpen && (
        <div className="modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && setEditOpen(false)}>
          <div className="modal" role="dialog" aria-modal="true" aria-label="Edit rating">
            <div className="modal-head">
              <h2>Edit your rating</h2>
              <button className="btn btn-ghost btn-sm" aria-label="Close dialog" onClick={() => setEditOpen(false)}>
                ×
              </button>
            </div>
            <div className="modal-body">
              <ErrorBanner message={editError} onDismiss={() => setEditError('')} />
              <p className="muted small">Editing is possible only while the entry is still open.</p>
              <form onSubmit={saveEdit} noValidate>
                <Field label="Overall rating" htmlFor="edit-rating" required>
                  <div className="star-picker" id="edit-rating" role="radiogroup" aria-label="Star rating">
                    {[1, 2, 3, 4, 5].map((r) => (
                      <button
                        key={r}
                        type="button"
                        id={`edit-rate-${r}`}
                        aria-label={`${r} star${r === 1 ? '' : 's'}`}
                        aria-pressed={editDraft.rating === r}
                        className={editDraft.rating >= r ? 'active' : ''}
                        onClick={() => setEditDraft({ ...editDraft, rating: r })}
                      >
                        {editDraft.rating >= r ? '★' : '☆'}
                      </button>
                    ))}
                  </div>
                </Field>
                <Field label="Category" htmlFor="edit-category">
                  <select
                    id="edit-category"
                    value={editDraft.category}
                    onChange={(e) => setEditDraft({ ...editDraft, category: e.target.value as Feedback['category'] })}
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {CATEGORY_LABELS[c]}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Comment" htmlFor="edit-comment" hint="Optional — 2000 characters max">
                  <textarea
                    id="edit-comment"
                    rows={4}
                    maxLength={2000}
                    value={editDraft.comment}
                    onChange={(e) => setEditDraft({ ...editDraft, comment: e.target.value })}
                  />
                </Field>
                <div className="form-actions">
                  <button type="button" className="btn btn-ghost" onClick={() => setEditOpen(false)} disabled={busy}>
                    Cancel
                  </button>
                  <button type="submit" className="btn btn-primary" id="btn-save-rating" disabled={busy}>
                    {busy ? 'Saving…' : 'Save changes'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
