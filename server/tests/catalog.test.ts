import { describe, expect, it } from 'vitest';
import { createRoute, createSession, createTrip, inDays, login, createUser, req } from './helpers';

describe('catalog (routes & trips)', () => {
  it('lets any signed-in role browse routes but only admins create them', async () => {
    const admin = await createUser('admin', 'cat-admin');
    const adminCookie = await login(admin);
    const { cookie: passengerCookie } = await createSession('passenger', 'cat-passenger');

    const anon = await req().get('/api/routes');
    expect(anon.status).toBe(401);

    const passengerList = await req(passengerCookie).get('/api/routes');
    expect(passengerList.status).toBe(200);
    expect(Array.isArray(passengerList.body.data)).toBe(true);

    const forbidden = await req(passengerCookie).post('/api/routes').send({ code: 'NO1', name: 'Nope', mode: 'bus' });
    expect(forbidden.status).toBe(403);

    const created = await req(adminCookie).post('/api/routes').send({ code: 'cat1', name: 'Cathedral', mode: 'metro' });
    expect(created.status).toBe(201);
    expect(created.body.data.code).toBe('CAT1'); // normalised to upper case
  });

  it('enforces unique route codes case-insensitively', async () => {
    const admin = await createUser('admin', 'cat-unique');
    const adminCookie = await login(admin);
    await createRoute(adminCookie, { code: 'DUP1' });
    const dup = await req(adminCookie).post('/api/routes').send({ code: 'dup1', name: 'Duplicate', mode: 'bus' });
    expect(dup.status).toBe(409);
  });

  it('validates route input', async () => {
    const admin = await createUser('admin', 'cat-valid');
    const adminCookie = await login(admin);
    const shortCode = await req(adminCookie).post('/api/routes').send({ code: 'A', name: 'Too short code', mode: 'bus' });
    expect(shortCode.status).toBe(400);
    const badMode = await req(adminCookie).post('/api/routes').send({ code: 'MODE1', name: 'Bad mode', mode: 'hovercraft' });
    expect(badMode.status).toBe(400);
  });

  it('returns 404 for an unknown or foreign route id', async () => {
    const { cookie } = await createSession('passenger', 'cat-404');
    const missing = await req(cookie).get('/api/routes/00000000-0000-4000-8000-000000000000');
    expect(missing.status).toBe(404);
    const malformed = await req(cookie).get('/api/routes/not-a-uuid');
    expect(malformed.status).toBe(400);
  });

  it('aggregates per-route counts so the client never computes them', async () => {
    const admin = await createUser('admin', 'cat-agg');
    const adminCookie = await login(admin);
    const route = await createRoute(adminCookie);
    const departed = await createTrip(adminCookie, route.id, { departsAt: inDays(-3) });
    await createTrip(adminCookie, route.id, { departsAt: inDays(3) }); // upcoming

    const { cookie: passengerCookie } = await createSession('passenger', 'cat-agg-user');
    await req(passengerCookie).post(`/api/trips/${departed.id}/feedback`).send({ rating: 4, category: 'comfort', comment: '' });

    const res = await req(adminCookie).get('/api/routes');
    const row = res.body.data.find((r: { id: string }) => r.id === route.id);
    expect(row.trip_count).toBe(2);
    expect(row.departed_trip_count).toBe(1);
    expect(row.feedback_count).toBe(1);
    expect(row.avg_rating).toBe(4);
  });

  it('exposes trips newest-first with my_rating for the caller', async () => {
    const admin = await createUser('admin', 'cat-trips');
    const adminCookie = await login(admin);
    const route = await createRoute(adminCookie);
    const older = await createTrip(adminCookie, route.id, { departsAt: inDays(-5) });
    const newer = await createTrip(adminCookie, route.id, { departsAt: inDays(-1) });

    const alice = await createSession('passenger', 'cat-alice');
    await req(alice.cookie).post(`/api/trips/${older.id}/feedback`).send({ rating: 2, category: 'cleanliness', comment: '' });

    const res = await req(alice.cookie).get(`/api/trips?routeId=${route.id}`);
    expect(res.status).toBe(200);
    const ids = res.body.data.map((t: { id: string }) => t.id);
    expect(ids[0]).toBe(newer.id); // newest departure first
    const rated = res.body.data.find((t: { id: string }) => t.id === older.id);
    expect(rated.my_rating).toBe(2);
    const unrated = res.body.data.find((t: { id: string }) => t.id === newer.id);
    expect(unrated.my_rating).toBeNull();
  });

  it('only admins may schedule or edit trips', async () => {
    const admin = await createUser('admin', 'cat-trip-admin');
    const adminCookie = await login(admin);
    const route = await createRoute(adminCookie);
    const { cookie: staffCookie } = await createSession('staff', 'cat-staff');

    const staffCreate = await req(staffCookie).post('/api/trips').send({ routeId: route.id, departsAt: inDays(1) });
    expect(staffCreate.status).toBe(403);

    const trip = await createTrip(adminCookie, route.id);
    const staffEdit = await req(staffCookie).patch(`/api/trips/${trip.id}`).send({ departsAt: inDays(-1) });
    expect(staffEdit.status).toBe(403);

    const adminEdit = await req(adminCookie).patch(`/api/trips/${trip.id}`).send({ departsAt: inDays(-2) });
    expect(adminEdit.status).toBe(200);
  });

  it('retires a route via isActive instead of deleting history', async () => {
    const admin = await createUser('admin', 'cat-retire');
    const adminCookie = await login(admin);
    const route = await createRoute(adminCookie);

    const retired = await req(adminCookie).patch(`/api/routes/${route.id}`).send({ isActive: false });
    expect(retired.status).toBe(200);
    expect(retired.body.data.is_active).toBe(false);

    const list = await req(adminCookie).get('/api/routes');
    const still = list.body.data.find((r: { id: string }) => r.id === route.id);
    expect(still).toBeDefined(); // never hard-deleted
  });

  it('publishes the mode enum so the client never hardcodes it', async () => {
    const { cookie } = await createSession('passenger', 'cat-modes');
    const res = await req(cookie).get('/api/meta/modes');
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual(expect.arrayContaining(['bus', 'metro', 'tram', 'ferry']));
  });
});

describe('dashboard', () => {
  it('scopes the passenger dashboard to their own ratings', async () => {
    const admin = await createUser('admin', 'dash-admin');
    const adminCookie = await login(admin);
    const route = await createRoute(adminCookie);
    const alice = await createSession('passenger', 'dash-alice');
    const bob = await createSession('passenger', 'dash-bob');

    const tripA = await createTrip(adminCookie, route.id, { departsAt: inDays(-2) });
    const tripB = await createTrip(adminCookie, route.id, { departsAt: inDays(-3) });
    await req(alice.cookie).post(`/api/trips/${tripA.id}/feedback`).send({ rating: 5, category: 'comfort', comment: '' });
    await req(bob.cookie).post(`/api/trips/${tripB.id}/feedback`).send({ rating: 1, category: 'safety', comment: '' });

    const res = await req(alice.cookie).get('/api/dashboard');
    expect(res.status).toBe(200);
    expect(res.body.data.scope).toBe('mine');
    expect(res.body.data.counts.total).toBe(1);
    expect(res.body.data.avg_rating).toBe(5);
    // Category distribution is a staff aggregate.
    expect(res.body.data.category).toEqual({});
    expect(res.body.data.routePerformance).toBeUndefined();
  });

  it('gives staff the network-wide picture including route performance', async () => {
    const admin = await createUser('admin', 'dash-staff');
    const adminCookie = await login(admin);
    const route = await createRoute(adminCookie);
    const trip = await createTrip(adminCookie, route.id, { departsAt: inDays(-2) });
    const { cookie: passengerCookie } = await createSession('passenger', 'dash-passenger');
    const rated = await req(passengerCookie).post(`/api/trips/${trip.id}/feedback`).send({ rating: 2, category: 'punctuality', comment: 'Late again' });
    await req(adminCookie)
      .patch(`/api/feedback/${rated.body.data.id}`)
      .send({ status: 'acknowledged', response: 'Sorry — driver change planned.' });

    const res = await req(adminCookie).get('/api/dashboard');
    expect(res.body.data.scope).toBe('all');
    expect(res.body.data.counts.total).toBeGreaterThanOrEqual(1);
    expect(res.body.data.counts.acknowledged).toBeGreaterThanOrEqual(1);
    expect(res.body.data.category.punctuality).toBeGreaterThanOrEqual(1);
    expect(Array.isArray(res.body.data.recent)).toBe(true);
    const perf = res.body.data.routePerformance.find((r: { id: string }) => r.id === route.id);
    expect(perf).toBeDefined();
    expect(perf.feedback_count).toBeGreaterThanOrEqual(1);
    expect(perf.open_count).toBe(0);
  });

  it('requires authentication', async () => {
    const res = await req().get('/api/dashboard');
    expect(res.status).toBe(401);
  });
});
