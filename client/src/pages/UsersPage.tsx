import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api, ApiError, errorMessage } from '../api';
import { useAuth } from '../auth';
import { Badge, EmptyState, ErrorBanner, Field, LoadingBlock, Modal } from '../components/ui';
import { ROLES, type AdminUser, type Role } from '../types';

const ROLE_LABELS: Record<Role, string> = {
  admin: 'Administrator',
  staff: 'Transport staff',
  passenger: 'Passenger'
};

/** Server validation failures arrive as details: [{ path, message }]. */
function fieldErrorsFrom(error: unknown): Record<string, string> {
  if (!(error instanceof ApiError) || !Array.isArray(error.details)) return {};
  const out: Record<string, string> = {};
  for (const issue of error.details as { path: string; message: string }[]) {
    if (issue?.path && issue.message && !(issue.path in out)) out[issue.path] = issue.message;
  }
  return out;
}

export default function UsersPage() {
  const { user: me } = useAuth();
  const [rows, setRows] = useState<AdminUser[] | null>(null);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const [draft, setDraft] = useState<{ email: string; displayName: string; password: string; role: Role } | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    try {
      setRows(await api.get<AdminUser[]>('/api/auth/users'));
      setError('');
    } catch (e) {
      setError(errorMessage(e));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const patch = async (id: string, body: Record<string, unknown>) => {
    setBusyId(id);
    setError('');
    try {
      await api.patch(`/api/auth/users/${id}`, body);
      await load();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusyId(null);
    }
  };

  const create = async (event: FormEvent) => {
    event.preventDefault();
    if (!draft) return;
    setCreating(true);
    setFieldErrors({});
    setFormError('');
    try {
      await api.post('/api/auth/users', {
        email: draft.email.trim(),
        displayName: draft.displayName.trim(),
        role: draft.role,
        password: draft.password
      });
      setDraft(null);
      await load();
    } catch (e) {
      setFieldErrors(fieldErrorsFrom(e));
      setFormError(errorMessage(e));
    } finally {
      setCreating(false);
    }
  };

  if (!rows) return <LoadingBlock label="Loading users" />;

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>User management</h1>
          <p className="muted">
            Create accounts, re-role them, or deactivate them — deactivation revokes every live
            session in the same request.
          </p>
        </div>
        <div className="table-actions">
          <button
            className="btn btn-primary"
            id="btn-create-user"
            onClick={() => {
              setDraft({ email: '', displayName: '', password: '', role: 'passenger' });
              setFieldErrors({});
              setFormError('');
            }}
          >
            + New user
          </button>
        </div>
      </div>
      <ErrorBanner message={error} onDismiss={() => setError('')} />

      <div className="card">
        {rows.length === 0 ? (
          <EmptyState title="No users yet" hint="Create the first account to get started." />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Email</th>
                  <th>Role</th>
                  <th>Status</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((u) => {
                  const isSelf = u.id === me!.id;
                  return (
                    <tr key={u.id} data-user={u.email}>
                      <td className="cell-title">
                        {u.displayName}
                        {isSelf && <span className="muted"> (you)</span>}
                      </td>
                      <td className="mono muted">{u.email}</td>
                      <td>
                        <select
                          aria-label={`Role for ${u.email}`}
                          value={u.role}
                          disabled={busyId === u.id || isSelf}
                          onChange={(e) => void patch(u.id, { role: e.target.value })}
                        >
                          {ROLES.map((r) => (
                            <option key={r} value={r}>
                              {ROLE_LABELS[r]}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td>
                        {u.isActive ? (
                          <Badge kind="success">active</Badge>
                        ) : (
                          <Badge kind="muted">deactivated</Badge>
                        )}
                      </td>
                      <td className="row-actions">
                        <button
                          className="btn btn-ghost btn-sm"
                          disabled={busyId === u.id || isSelf}
                          title={isSelf ? 'You cannot deactivate your own account' : undefined}
                          onClick={() => void patch(u.id, { isActive: !u.isActive })}
                        >
                          {u.isActive ? 'Deactivate' : 'Reactivate'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {draft && (
        <Modal title="New user" onClose={() => setDraft(null)}>
          <form onSubmit={create} noValidate>
            <ErrorBanner message={formError} onDismiss={() => setFormError('')} />
            <Field label="Role" htmlFor="user-role">
              <select
                id="user-role"
                value={draft.role}
                onChange={(e) => setDraft({ ...draft, role: e.target.value as Role })}
              >
                {ROLES.map((r) => (
                  <option key={r} value={r}>
                    {ROLE_LABELS[r]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Email" htmlFor="user-email" required error={fieldErrors.email}>
              <input
                id="user-email"
                type="email"
                required
                value={draft.email}
                onChange={(e) => setDraft({ ...draft, email: e.target.value })}
              />
            </Field>
            <Field label="Full name" htmlFor="user-name" required error={fieldErrors.displayName}>
              <input
                id="user-name"
                required
                value={draft.displayName}
                onChange={(e) => setDraft({ ...draft, displayName: e.target.value })}
              />
            </Field>
            <Field
              label="Password"
              htmlFor="user-password"
              required
              hint="At least 8 characters"
              error={fieldErrors.password}
            >
              <input
                id="user-password"
                type="password"
                required
                value={draft.password}
                onChange={(e) => setDraft({ ...draft, password: e.target.value })}
              />
            </Field>
            <div className="form-actions">
              <button type="button" className="btn btn-ghost" onClick={() => setDraft(null)} disabled={creating}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" id="btn-save-user" disabled={creating}>
                {creating ? 'Creating…' : 'Create user'}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
