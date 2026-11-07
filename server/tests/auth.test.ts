import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { app, createUser, login, req } from './helpers';
import { query } from '../db/pool';

describe('auth', () => {
  it('logs in, exposes /me, and logs out', async () => {
    const user = await createUser('passenger', 'auth');
    const loginRes = await request(app)
      .post('/api/auth/login')
      .set('X-Requested-With', 'XMLHttpRequest')
      .send({ email: user.email, password: user.password });
    expect(loginRes.status).toBe(201);
    expect(loginRes.body.data).toMatchObject({ email: user.email, role: 'passenger', displayName: user.displayName });
    expect(loginRes.body.data).not.toHaveProperty('password_hash');

    const cookies = (loginRes.headers['set-cookie'] ?? []) as unknown as string[];
    const cookie = cookies.map((c) => c.split(';')[0]).join('; ');
    expect(cookies[0]).toContain('trans08_sid');
    expect(cookies[0].toLowerCase()).toContain('httponly');

    const me = await req(cookie).get('/api/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.data).toMatchObject({ id: user.id, email: user.email });

    const out = await req(cookie).post('/api/auth/logout').send({});
    expect(out.status).toBe(200);
    const meAfter = await req(cookie).get('/api/auth/me');
    expect(meAfter.status).toBe(401);
  });

  it('rejects a wrong password with 401 and does not disclose which field failed', async () => {
    const user = await createUser('passenger', 'auth');
    const res = await request(app)
      .post('/api/auth/login')
      .set('X-Requested-With', 'XMLHttpRequest')
      .send({ email: user.email, password: 'WrongPassword!999' });
    expect(res.status).toBe(401);
    expect(res.body.error.message).toMatch(/invalid email or password/i);
  });

  it('rejects an unknown email with the same 401 message', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .set('X-Requested-With', 'XMLHttpRequest')
      .send({ email: `ghost-${Date.now()}@transit.test.local`, password: 'Whatever123!' });
    expect(res.status).toBe(401);
    expect(res.body.error.message).toMatch(/invalid email or password/i);
  });

  it('validates the login body', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .set('X-Requested-With', 'XMLHttpRequest')
      .send({ email: 'not-an-email', password: '' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('bad_request');
  });

  it('requires authentication for /me', async () => {
    const res = await request(app).get('/api/auth/me').set('X-Requested-With', 'XMLHttpRequest');
    expect(res.status).toBe(401);
  });

  it('deactivating an account revokes its live session immediately', async () => {
    const admin = await createUser('admin', 'auth-admin');
    const adminCookie = await login(admin);
    const target = await createUser('passenger', 'auth-target');
    const targetCookie = await login(target);

    // Session works before deactivation.
    expect((await req(targetCookie).get('/api/auth/me')).status).toBe(200);

    const patch = await req(adminCookie).patch(`/api/auth/users/${target.id}`).send({ isActive: false });
    expect(patch.status).toBe(200);
    expect(patch.body.data.isActive).toBe(false);

    // The same cookie is now dead.
    expect((await req(targetCookie).get('/api/auth/me')).status).toBe(401);
    // And a fresh login is refused.
    const relogin = await request(app)
      .post('/api/auth/login')
      .set('X-Requested-With', 'XMLHttpRequest')
      .send({ email: target.email, password: target.password });
    expect(relogin.status).toBe(403);

    // Session rows are gone, not merely expired.
    const sessions = await query('SELECT id FROM sessions WHERE user_id = $1', [target.id]);
    expect(sessions.rows).toHaveLength(0);
  });

  it('admins can create users; duplicates and weak passwords are refused', async () => {
    const admin = await createUser('admin', 'auth-admin2');
    const cookie = await login(admin);

    const created = await req(cookie).post('/api/auth/users').send({
      email: `new-${Date.now()}@transit.test.local`,
      password: 'StrongPass!22',
      displayName: 'New Passenger',
      role: 'passenger'
    });
    expect(created.status).toBe(201);
    const newId = created.body.data.id as string;

    const dup = await req(cookie).post('/api/auth/users').send({
      email: created.body.data.email,
      password: 'StrongPass!22',
      displayName: 'Duplicate',
      role: 'passenger'
    });
    expect(dup.status).toBe(409);

    const weak = await req(cookie).post('/api/auth/users').send({
      email: `weak-${Date.now()}@transit.test.local`,
      password: 'short',
      displayName: 'Weak Password',
      role: 'passenger'
    });
    expect(weak.status).toBe(400);

    // Clean up the created user so later suites start from a known state.
    await query('DELETE FROM users WHERE id = $1', [newId]);
  });

  it('non-admins cannot list or create users', async () => {
    const passenger = await createUser('passenger', 'auth-nope');
    const cookie = await login(passenger);
    expect((await req(cookie).get('/api/auth/users')).status).toBe(403);
    const res = await req(cookie).post('/api/auth/users').send({
      email: `x-${Date.now()}@transit.test.local`,
      password: 'StrongPass!22',
      displayName: 'Nope',
      role: 'admin'
    });
    expect(res.status).toBe(403);
  });

  it('admins cannot deactivate themselves or change their own role', async () => {
    const admin = await createUser('admin', 'auth-self');
    const cookie = await login(admin);
    const deact = await req(cookie).patch(`/api/auth/users/${admin.id}`).send({ isActive: false });
    expect(deact.status).toBe(400);
    const reRole = await req(cookie).patch(`/api/auth/users/${admin.id}`).send({ role: 'passenger' });
    expect(reRole.status).toBe(400);
  });
});
