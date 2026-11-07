import { describe, expect, it } from 'vitest';
import { createRoute, createSession, createTrip, inDays, login, createUser, rateTrip, req } from './helpers';

describe('feedback domain rules', () => {
  it('refuses ratings before departure (409) and after the 14-day window (409)', async () => {
    const admin = await createUser('admin', 'fb-admin');
    const adminCookie = await login(admin);
    const { cookie: passengerCookie } = await createSession('passenger', 'fb-window');

    const future = await createTrip(adminCookie, (await createRoute(adminCookie)).id, { departsAt: inDays(1) });
    const early = await rateTrip(passengerCookie, future.id);
    expect(early.status).toBe(409);
    expect(early.body.error.message).toMatch(/not departed/i);

    const old = await createTrip(adminCookie, (await createRoute(adminCookie)).id, { departsAt: inDays(-20) });
    const late = await rateTrip(passengerCookie, old.id);
    expect(late.status).toBe(409);
    expect(late.body.error.message).toMatch(/window closed/i);
  });

  it('allows rating from departure until 14 days after, exactly once per trip', async () => {
    const admin = await createUser('admin', 'fb-once');
    const adminCookie = await login(admin);
    const { cookie: passengerCookie } = await createSession('passenger', 'fb-once-user');

    const justDeparted = await createTrip(adminCookie, (await createRoute(adminCookie)).id, { departsAt: inDays(-13.9) });
    const first = await rateTrip(passengerCookie, justDeparted.id, { rating: 4 });
    expect(first.status).toBe(201);

    const duplicate = await rateTrip(passengerCookie, justDeparted.id, { rating: 1 });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.message).toMatch(/already rated/i);
  });

  it('validates rating bounds and category enum', async () => {
    const admin = await createUser('admin', 'fb-valid');
    const adminCookie = await login(admin);
    const { cookie: passengerCookie } = await createSession('passenger', 'fb-valid-user');
    const trip = await createTrip(adminCookie, (await createRoute(adminCookie)).id);

    const tooHigh = await rateTrip(passengerCookie, trip.id, { rating: 6 });
    expect(tooHigh.status).toBe(400);
    const tooLow = await rateTrip(passengerCookie, trip.id, { rating: 0 });
    expect(tooLow.status).toBe(400);
    const badCategory = await rateTrip(passengerCookie, trip.id, { category: 'explosions' });
    expect(badCategory.status).toBe(400);
  });

  it('requires an official response before acknowledging or resolving', async () => {
    const admin = await createUser('admin', 'fb-respond');
    const adminCookie = await login(admin);
    const { cookie: passengerCookie } = await createSession('passenger', 'fb-respond-user');
    const trip = await createTrip(adminCookie, (await createRoute(adminCookie)).id);
    const rated = await rateTrip(passengerCookie, trip.id);
    const id = rated.body.data.id as string;

    const noWords = await req(adminCookie).patch(`/api/feedback/${id}`).send({ status: 'acknowledged' });
    expect(noWords.status).toBe(400);
    expect(noWords.body.error.message).toMatch(/official response/i);

    const withWords = await req(adminCookie)
      .patch(`/api/feedback/${id}`)
      .send({ status: 'acknowledged', response: 'Thank you for the report.' });
    expect(withWords.status).toBe(200);
    expect(withWords.body.data.status).toBe('acknowledged');
    expect(withWords.body.data.responder_name).toBe(admin.displayName);
  });

  it('walks the legal lifecycle and refuses illegal moves', async () => {
    const admin = await createUser('admin', 'fb-life');
    const adminCookie = await login(admin);
    const { cookie: passengerCookie } = await createSession('passenger', 'fb-life-user');
    const trip = await createTrip(adminCookie, (await createRoute(adminCookie)).id);
    const rated = await rateTrip(passengerCookie, trip.id);
    const id = rated.body.data.id as string;

    // open -> resolved directly is legal.
    const resolve = await req(adminCookie)
      .patch(`/api/feedback/${id}`)
      .send({ status: 'resolved', response: 'Fixed the display.' });
    expect(resolve.status).toBe(200);
    expect(resolve.body.data.status).toBe('resolved');

    // resolved -> open is NOT legal (must pass through acknowledged).
    const skip = await req(adminCookie).patch(`/api/feedback/${id}`).send({ status: 'open' });
    expect(skip.status).toBe(409);

    // Same-status is also a 409, never a silent no-op.
    const same = await req(adminCookie).patch(`/api/feedback/${id}`).send({ status: 'resolved' });
    expect(same.status).toBe(409);

    // resolved -> acknowledged -> open is the legal way back.
    const back = await req(adminCookie).patch(`/api/feedback/${id}`).send({ status: 'acknowledged' });
    expect(back.status).toBe(200);
    const reopen = await req(adminCookie).patch(`/api/feedback/${id}`).send({ status: 'open' });
    expect(reopen.status).toBe(200);
    expect(reopen.body.data.status).toBe('open');
  });

  it('blocks the owner from editing once acknowledged, but allows edits while open', async () => {
    const admin = await createUser('admin', 'fb-edit');
    const adminCookie = await login(admin);
    const { user: passenger, cookie: passengerCookie } = await createSession('passenger', 'fb-edit-user');
    const trip = await createTrip(adminCookie, (await createRoute(adminCookie)).id);
    const rated = await rateTrip(passengerCookie, trip.id, { rating: 2, comment: 'Meh' });
    const id = rated.body.data.id as string;

    // Owner edits while open: allowed.
    const edit = await req(passengerCookie).patch(`/api/feedback/${id}`).send({ rating: 5, comment: 'Actually great' });
    expect(edit.status).toBe(200);
    expect(edit.body.data.rating).toBe(5);

    // Staff acknowledges with a response.
    await req(adminCookie).patch(`/api/feedback/${id}`).send({ status: 'acknowledged', response: 'Noted.' });

    // Owner edit after acknowledgment: 409.
    const locked = await req(passengerCookie).patch(`/api/feedback/${id}`).send({ rating: 1 });
    expect(locked.status).toBe(409);
    expect(locked.body.error.message).toMatch(/no longer be edited/i);

    // Non-owners cannot edit at all (403 for staff fields is separate; owner field = 403).
    const other = await createUser('passenger', 'fb-other');
    const otherCookie = await login(other);
    const foreign = await req(otherCookie).patch(`/api/feedback/${id}`).send({ rating: 1 });
    expect(foreign.status).toBe(404); // stranger cannot even see it
    expect(passenger.id).toBeTruthy();
  });

  it('refuses status and response changes from passengers (403)', async () => {
    const admin = await createUser('admin', 'fb-staffonly');
    const adminCookie = await login(admin);
    const { cookie: passengerCookie } = await createSession('passenger', 'fb-staffonly-user');
    const trip = await createTrip(adminCookie, (await createRoute(adminCookie)).id);
    const rated = await rateTrip(passengerCookie, trip.id);
    const id = rated.body.data.id as string;

    const setStatus = await req(passengerCookie).patch(`/api/feedback/${id}`).send({ status: 'resolved' });
    expect(setStatus.status).toBe(403);
    const setResponse = await req(passengerCookie).patch(`/api/feedback/${id}`).send({ response: 'sneaky' });
    expect(setResponse.status).toBe(403);
  });

  it('records an activity trail of created / responded / status_changed', async () => {
    const admin = await createUser('admin', 'fb-events');
    const adminCookie = await login(admin);
    const { cookie: passengerCookie } = await createSession('passenger', 'fb-events-user');
    const trip = await createTrip(adminCookie, (await createRoute(adminCookie)).id);
    const rated = await rateTrip(passengerCookie, trip.id, { rating: 3 });
    const id = rated.body.data.id as string;

    await req(adminCookie)
      .patch(`/api/feedback/${id}`)
      .send({ status: 'acknowledged', response: 'We are looking into it.' });

    const events = await req(passengerCookie).get(`/api/feedback/${id}/events`);
    expect(events.status).toBe(200);
    const types = events.body.data.map((e: { type: string }) => e.type);
    expect(types).toContain('created');
    expect(types).toContain('status_changed');
    const change = events.body.data.find((e: { type: string }) => e.type === 'status_changed');
    expect(change.from_value).toBe('open');
    expect(change.to_value).toBe('acknowledged');
  });

  it('lists only the caller’s own feedback for passengers, everything for staff', async () => {
    const admin = await createUser('admin', 'fb-scope');
    const adminCookie = await login(admin);
    const route = await createRoute(adminCookie);
    const tripA = await createTrip(adminCookie, route.id);
    const tripB = await createTrip(adminCookie, route.id);

    const alice = await createSession('passenger', 'fb-alice');
    const bob = await createSession('passenger', 'fb-bob');
    await rateTrip(alice.cookie, tripA.id, { rating: 5 });
    await rateTrip(bob.cookie, tripB.id, { rating: 1 });

    const aliceList = await req(alice.cookie).get('/api/feedback');
    expect(aliceList.status).toBe(200);
    expect(aliceList.body.data).toHaveLength(1);
    expect(aliceList.body.data[0].passenger_id).toBe(alice.user.id);

    const staffList = await req(adminCookie).get('/api/feedback');
    expect(staffList.body.meta.total).toBeGreaterThanOrEqual(2);
    const names = staffList.body.data.map((f: { passenger_name: string }) => f.passenger_name);
    expect(names).toContain(alice.user.displayName);
    expect(names).toContain(bob.user.displayName);

    // scope=mine narrows staff back to their own entries (they have none).
    const mine = await req(adminCookie).get('/api/feedback?scope=mine');
    expect(mine.body.data).toHaveLength(0);
  });

  it('filters the staff list by status, rating, category and free text', async () => {
    const admin = await createUser('admin', 'fb-filter');
    const adminCookie = await login(admin);
    const route = await createRoute(adminCookie, { name: 'Harbour Line' });
    const trip = await createTrip(adminCookie, route.id);
    const { cookie: passengerCookie } = await createSession('passenger', 'fb-filter-user');
    const rated = await rateTrip(passengerCookie, trip.id, { rating: 1, category: 'safety', comment: 'Felt unsafe at the stop' });
    const id = rated.body.data.id as string;
    await req(adminCookie)
      .patch(`/api/feedback/${id}`)
      .send({ status: 'acknowledged', response: 'Lighting has been repaired.' });

    const byStatus = await req(adminCookie).get('/api/feedback?status=acknowledged');
    expect(byStatus.body.data.some((f: { id: string }) => f.id === id)).toBe(true);

    const byRating = await req(adminCookie).get('/api/feedback?rating=1');
    expect(byRating.body.data.some((f: { id: string }) => f.id === id)).toBe(true);

    const byCategory = await req(adminCookie).get('/api/feedback?category=safety');
    expect(byCategory.body.data.some((f: { id: string }) => f.id === id)).toBe(true);

    const byText = await req(adminCookie).get('/api/feedback?q=Harbour');
    expect(byText.body.data.some((f: { id: string }) => f.id === id)).toBe(true);

    // Invalid filter values are a 400, not a silent empty list.
    const bad = await req(adminCookie).get('/api/feedback?status=banana');
    expect(bad.status).toBe(400);
  });

  it('paginates the list with honest totals', async () => {
    const admin = await createUser('admin', 'fb-page');
    const adminCookie = await login(admin);
    const route = await createRoute(adminCookie);
    const { cookie: passengerCookie } = await createSession('passenger', 'fb-page-user');
    for (let i = 0; i < 3; i += 1) {
      const trip = await createTrip(adminCookie, route.id, { departsAt: inDays(-(i + 1)) });
      await rateTrip(passengerCookie, trip.id, { rating: 3 });
    }

    const page1 = await req(adminCookie).get('/api/feedback?page=1&pageSize=2');
    expect(page1.body.data).toHaveLength(2);
    expect(page1.body.meta.total).toBeGreaterThanOrEqual(3);
    expect(page1.body.meta.totalPages).toBeGreaterThanOrEqual(2);

    const page2 = await req(adminCookie).get('/api/feedback?page=2&pageSize=2');
    const ids1 = page1.body.data.map((f: { id: string }) => f.id);
    const ids2 = page2.body.data.map((f: { id: string }) => f.id);
    expect(ids1.some((id: string) => ids2.includes(id))).toBe(false);

    const bogus = await req(adminCookie).get('/api/feedback?page=0');
    expect(bogus.status).toBe(400);
  });
});
