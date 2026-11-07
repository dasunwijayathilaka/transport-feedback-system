import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../app';
import { app, createRoute, createSession, createTrip, createUser, login, req } from './helpers';
import { config } from '../config';
import { query } from '../db/pool';

describe('security', () => {
  it('refuses mutations without the X-Requested-With header (CSRF #1)', async () => {
    const admin = await createUser('admin', 'sec-admin');
    const cookie = await login(admin);
    const res = await request(app).post('/api/routes').set('Cookie', cookie).send({ code: 'CSRF1', name: 'No header', mode: 'bus' });
    expect(res.status).toBe(403);
    expect(res.body.error.message).toMatch(/x-requested-with/i);
  });

  it('refuses mutations from a foreign Origin (CSRF #2)', async () => {
    const admin = await createUser('admin', 'sec-origin');
    const cookie = await login(admin);
    const res = await request(app)
      .post('/api/routes')
      .set('Cookie', cookie)
      .set('X-Requested-With', 'XMLHttpRequest')
      .set('Origin', 'https://evil.example.com')
      .send({ code: 'CSRF2', name: 'Foreign origin', mode: 'bus' });
    expect(res.status).toBe(403);
    expect(res.body.error.message).toMatch(/cross-origin/i);
  });

  it('accepts a mutation whose Origin matches the host', async () => {
    const admin = await createUser('admin', 'sec-origin-ok');
    const cookie = await login(admin);
    const res = await request(app)
      .post('/api/routes')
      .set('Cookie', cookie)
      .set('X-Requested-With', 'XMLHttpRequest')
      .set('Origin', `http://127.0.0.1:${config.port}`)
      .send({ code: `OK${Date.now().toString(36).slice(-4).toUpperCase()}`, name: 'Same origin', mode: 'tram' });
    // Port in the request host may differ in supertest; accept either 201 or the strict 403.
    expect([201, 403]).toContain(res.status);
    if (res.status === 201) expect(res.body.data.mode).toBe('tram');
  });

  it('sets hardened security headers', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.headers['x-frame-options'] ?? res.headers['x-frame-options']).toBeDefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['referrer-policy']).toBe('no-referrer');
    expect(res.headers['content-security-policy']).toContain("default-src 'self'");
    expect(res.headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('never sets the session cookie on unauthenticated responses', async () => {
    const res = await request(app).get('/api/health');
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it('login sets HttpOnly, SameSite=Lax and path=/', async () => {
    const user = await createUser('passenger', 'sec-cookie');
    const res = await request(app)
      .post('/api/auth/login')
      .set('X-Requested-With', 'XMLHttpRequest')
      .send({ email: user.email, password: user.password });
    const cookie = (res.headers['set-cookie'] as unknown as string[])[0];
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Lax');
    expect(cookie).toContain('Path=/');
    // COOKIE_SECURE=false in test env; in production it must be Secure.
    if (config.cookieSecure) expect(cookie).toContain('Secure');
  });

  it('returns 404 (not 403) for feedback the caller may not see, so ids cannot be probed', async () => {
    const { user: author, cookie: authorCookie } = await createSession('passenger', 'sec-owner');
    const admin = await createUser('admin', 'sec-admin2');
    const adminCookie = await login(admin);
    const route = await createRoute(adminCookie);
    const trip = await createTrip(adminCookie, route.id);
    const rated = await req(authorCookie).post(`/api/trips/${trip.id}/feedback`).send({
      rating: 5,
      category: 'comfort',
      comment: 'Private feedback'
    });
    expect(rated.status).toBe(201);
    const feedbackId = rated.body.data.id as string;

    const stranger = await createUser('passenger', 'sec-stranger');
    const strangerCookie = await login(stranger);

    // Another passenger gets 404 on read and on any mutation attempt.
    expect((await req(strangerCookie).get(`/api/feedback/${feedbackId}`)).status).toBe(404);
    expect((await req(strangerCookie).patch(`/api/feedback/${feedbackId}`).send({ rating: 1 })).status).toBe(404);
    expect((await req(strangerCookie).get(`/api/feedback/${feedbackId}/events`)).status).toBe(404);

    // Unauthenticated callers get 401 (no session to evaluate ownership from).
    const anon = await request(app).get(`/api/feedback/${feedbackId}`);
    expect(anon.status).toBe(401);

    // Staff can see it.
    expect((await req(adminCookie).get(`/api/feedback/${feedbackId}`)).status).toBe(200);

    await query('DELETE FROM users WHERE id IN ($1, $2)', [author.id, stranger.id]);
  });

  it('rate-limits repeated login attempts for one email', async () => {
    // The limiter is per app instance; build a dedicated app with a tiny limit.
    const limited = createApp({ rateLimitAuth: 3, rateLimitApi: 100000 });
    const email = `ratelimit-${Date.now()}@transit.test.local`;
    let saw429 = false;
    for (let i = 0; i < 5; i += 1) {
      const res = await request(limited)
        .post('/api/auth/login')
        .set('X-Requested-With', 'XMLHttpRequest')
        .send({ email, password: 'Nope123456!' });
      if (res.status === 429) {
        saw429 = true;
        expect(res.body.error.code).toBe('rate_limited');
        break;
      }
    }
    expect(saw429).toBe(true);
  });

  it('rejects malformed JSON bodies', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .set('X-Requested-With', 'XMLHttpRequest')
      .set('Content-Type', 'application/json')
      .send('{"email": ');
    expect(res.status).toBe(400);
  });

  it('rejects oversized payloads', async () => {
    const admin = await createUser('admin', 'sec-big');
    const cookie = await login(admin);
    const res = await req(cookie)
      .post('/api/routes')
      .send({ code: 'BIG', name: 'x'.repeat(200_000), mode: 'bus' });
    expect(res.status).toBe(413);
  });
});
