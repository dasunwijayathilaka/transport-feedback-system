import request from 'supertest';
import { createApp } from '../app';
import { query } from '../db/pool';
import { hashPassword } from '../lib/password';
import type { Role } from '../modules/auth/types';

export const app = createApp({ rateLimitAuth: 100000, rateLimitApi: 1000000 });

let counter = 0;
export function nextId(prefix = 'x'): string {
  counter += 1;
  return `${prefix}${Date.now().toString(36)}${counter.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export interface TestUser {
  id: string;
  email: string;
  password: string;
  role: Role;
  displayName: string;
}

export async function createUser(role: Role, label = 'user'): Promise<TestUser> {
  const email = `${label}-${nextId()}@transit.test.local`;
  const password = 'TestPass!2345';
  const displayName = `${label}-${counter}`;
  const hash = await hashPassword(password);
  const result = await query<{ id: string }>(
    'INSERT INTO users (email, password_hash, display_name, role) VALUES ($1,$2,$3,$4) RETURNING id',
    [email, hash, displayName, role]
  );
  return { id: result.rows[0].id, email, password, role, displayName };
}

export async function login(user: TestUser): Promise<string> {
  const res = await request(app)
    .post('/api/auth/login')
    .set('X-Requested-With', 'XMLHttpRequest')
    .send({ email: user.email, password: user.password });
  if (res.status !== 201) throw new Error(`login failed: ${res.status} ${JSON.stringify(res.body)}`);
  const cookies = (res.headers['set-cookie'] ?? []) as unknown as string[];
  return cookies.map((c) => c.split(';')[0]).join('; ');
}

export async function createSession(role: Role, label = 'user') {
  const user = await createUser(role, label);
  const cookie = await login(user);
  return { user, cookie };
}

/** Authenticated request helper (also satisfies the CSRF custom-header rule). */
export function req(cookie?: string) {
  const builder = request(app);
  const make = (method: 'get' | 'post' | 'patch' | 'put' | 'delete') => (path: string) => {
    const test = builder[method](path);
    if (cookie) test.set('Cookie', cookie);
    test.set('X-Requested-With', 'XMLHttpRequest');
    return test;
  };
  return { get: make('get'), post: make('post'), patch: make('patch'), put: make('put'), delete: make('delete') };
}

/** Creates a route through the public API (admin session required). */
export async function createRoute(
  adminCookie: string,
  options: { code?: string; name?: string; mode?: 'bus' | 'metro' | 'tram' | 'ferry' } = {}
): Promise<{ id: string; code: string; name: string }> {
  const res = await req(adminCookie).post('/api/routes').send({
    code: options.code ?? `R${Date.now().toString(36).slice(-5).toUpperCase()}${counter.toString(36).toUpperCase()}`.slice(0, 12),
    name: options.name ?? `Route ${nextId('R')}`,
    mode: options.mode ?? 'bus'
  });
  if (res.status !== 201) throw new Error(`createRoute failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.data as { id: string; code: string; name: string };
}

/** Creates a trip (departure) through the public API (admin session required). */
export async function createTrip(
  adminCookie: string,
  routeId: string,
  options: { departsAt?: string } = {}
): Promise<{ id: string; departs_at: string }> {
  const res = await req(adminCookie).post('/api/trips').send({
    routeId,
    departsAt: options.departsAt ?? inDays(-2)
  });
  if (res.status !== 201) throw new Error(`createTrip failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.data as { id: string; departs_at: string };
}

/** Rates a trip as the given passenger. Returns the created feedback row. */
export async function rateTrip(
  passengerCookie: string,
  tripId: string,
  options: { rating?: number; category?: string; comment?: string } = {}
) {
  return req(passengerCookie).post(`/api/trips/${tripId}/feedback`).send({
    rating: options.rating ?? 4,
    category: options.category ?? 'punctuality',
    comment: options.comment ?? 'Synthetic test rating'
  });
}

/** ISO timestamp offset from now, in days (negative = past). */
export function inDays(days: number): string {
  return new Date(Date.now() + days * 86400000).toISOString();
}
