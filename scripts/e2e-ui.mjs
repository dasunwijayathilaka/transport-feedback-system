/**
 * Interactive browser E2E against the production build (port 3008).
 *
 * Lifecycle exercised through the real UI, end to end:
 *   passenger signs in -> rates a departed trip in a modal -> lands on the
 *   entry -> edits the rating while open -> staff acknowledges with an official
 *   response -> passenger's edit button disappears (server-locked) -> staff
 *   resolves -> filters on the list page reflect the state -> admin creates a
 *   user and deactivates it again. Every artefact carries a unique marker, so a
 *   re-run never collides with previous residue.
 *
 * Usage: node scripts/e2e-ui.mjs <baseURL>
 */
import { chromium } from 'playwright';

const baseURL = process.argv[2];
if (!baseURL) {
  console.error('Usage: node scripts/e2e-ui.mjs <baseURL>');
  process.exit(2);
}

const PASS = process.env.E2E_PASSWORD ?? 'LocalDemo!2026';
const marker = `E2E${String(Date.now()).slice(-9)}`;
const routeCode = marker.slice(0, 8).toUpperCase();
const newUserEmail = `${marker.toLowerCase()}@e2e.local`;

const report = { checks: [], consoleErrors: [], pageErrors: [], failedRequests: [], marker, routeCode };
const failures = [];
const check = (name, ok, detail = '') => {
  report.checks.push({ name, ok, detail });
  if (!ok) failures.push(`${name}${detail ? `: ${detail}` : ''}`);
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${name}${detail ? ' | ' + detail : ''}`);
};

const browser = await chromium.launch({ args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
page.on('console', (m) => {
  if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) report.consoleErrors.push(m.text().slice(0, 200));
});
page.on('pageerror', (e) => report.pageErrors.push(String(e).slice(0, 200)));
page.on('response', (r) => {
  if (r.status() >= 400 && !r.url().includes('/api/auth/me')) {
    report.failedRequests.push(`${r.status()} ${r.url().replace(baseURL, '')}`);
  }
});

async function login(email) {
  await page.goto(`${baseURL}/login`, { waitUntil: 'domcontentloaded' });
  await page.fill('#email', email);
  await page.fill('#password', PASS);
  await page.click('button[type="submit"]');
  try {
    await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 15000 });
  } catch (err) {
    const banner = await page.locator('.alert-error').first().textContent().catch(() => '');
    throw new Error(`login as ${email} did not navigate: ${(banner ?? '').trim() || 'no error banner shown'}`);
  }
}
async function logout() {
  await page.click('button:has-text("Sign out")');
  await page.waitForURL(/\/login/, { timeout: 15000 });
}
/** Waits for a locator to appear; returns whether it did. Data on these pages
 *  loads asynchronously after the route renders, so positive assertions must
 *  wait rather than count immediately. */
async function eventually(locator, timeout = 10000) {
  try {
    await locator.first().waitFor({ state: 'visible', timeout });
    return true;
  } catch {
    return false;
  }
}
/** datetime-local value for an offset in ms from now. */
function dtLocal(offsetMs) {
  const d = new Date(Date.now() + offsetMs);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

try {
  /* ---------------- 1. admin: timetable set-up --------------------------- */
  await login('admin@transit.local');
  check('admin login lands on the overview', (await page.textContent('h1')).includes('Network feedback overview'));
  const aNav = await page.locator('.nav-link').allTextContents();
  check('admin nav includes Users', aNav.some((t) => t.includes('Users')), JSON.stringify(aNav));
  check('admin dashboard renders stat cards', (await page.locator('.stat-card').count()) >= 4);
  check('route performance table renders', await eventually(page.locator('table.data', { hasText: 'Route' })));
  await page.screenshot({ path: 'docs/screenshots/admin-dashboard.png', fullPage: true });

  // Create a route + a departed trip 2 days ago (inside the feedback window).
  await page.goto(`${baseURL}/routes`, { waitUntil: 'networkidle' });
  await page.click('#btn-new-route');
  await page.fill('.modal #nr-code', routeCode);
  await page.fill('.modal #nr-name', `${marker} Line`);
  await page.selectOption('.modal #nr-mode', 'tram');
  await page.click('.modal #btn-save-route');
  await page.waitForSelector('.alert-success', { timeout: 10000 });
  const routeRow = page.locator('tbody tr', { hasText: routeCode });
  check('new route appears in the timetable', await eventually(routeRow));
  await page.screenshot({ path: 'docs/screenshots/admin-route-created.png', fullPage: true });

  await routeRow.locator('a').first().click();
  await page.waitForSelector('.page-header h1', { timeout: 10000 });
  await page.click('#btn-new-trip');
  await page.fill('.modal #nt-departs', dtLocal(-2 * 86400000));
  await page.click('.modal #btn-save-trip');
  await page.waitForSelector('.alert-success', { timeout: 10000 });
  check('admin can schedule a departure from the route page', true);

  /* ---------------- 2. passenger: rate through the modal ------------------ */
  await logout();
  await login('passenger@transit.local');
  check('passenger lands on their personal dashboard', (await page.textContent('h1')).includes('My feedback'));
  const pNav = await page.locator('.nav-link').allTextContents();
  check('passenger nav hides Users', !pNav.some((t) => t.includes('Users')), JSON.stringify(pNav));

  await page.goto(`${baseURL}/routes`, { waitUntil: 'networkidle' });
  await page.locator('tbody tr', { hasText: routeCode }).locator('a').first().click();
  await page.waitForSelector('.page-header h1', { timeout: 10000 });
  const rateButton = page.locator('button', { hasText: 'Rate trip' }).first();
  check('departed trip shows a Rate trip button', await eventually(rateButton));
  await rateButton.click();
  await page.waitForSelector('.modal #rate-picker', { timeout: 10000 });
  await page.click('.modal #rate-4');
  await page.selectOption('.modal #rate-category', 'punctuality');
  await page.fill('.modal #rate-comment', `${marker}: the tram was ten minutes late.`);
  await page.click('.modal #btn-rate-submit');
  await page.waitForURL(/\/feedback\/[0-9a-f-]+/, { timeout: 15000 });
  check('rating a trip lands on the entry page', true, page.url().replace(baseURL, ''));
  check('entry page shows the chosen rating', await eventually(page.locator('.entry-rating')));
  check('entry is open before any staff response', (await page.textContent('.badge').catch(() => '')).includes('open'));
  await page.screenshot({ path: 'docs/screenshots/passenger-entry.png', fullPage: true });

  /* ---------------- 3. passenger: edit while open ------------------------- */
  check('owner can edit an open entry', await eventually(page.locator('#btn-edit-rating')));
  await page.click('#btn-edit-rating');
  await page.waitForSelector('.modal #edit-rating', { timeout: 10000 });
  await page.click('.modal #edit-rate-5');
  await page.click('.modal #btn-save-rating');
  await page.waitForSelector('.alert-success', { timeout: 10000 });
  check('editing an open entry confirms', true);

  /* ---------------- 4. staff: acknowledge with a response ----------------- */
  await logout();
  await login('staff@transit.local');
  check('staff sees the network overview', (await page.textContent('h1')).includes('Network feedback overview'));

  await page.goto(`${baseURL}/feedback?q=${routeCode}`, { waitUntil: 'networkidle' });
  const entryRow = page.locator('tbody tr', { hasText: marker }).first();
  check('staff list finds the entry by route search', await eventually(entryRow));
  check('list row shows the open badge', (await entryRow.textContent()).includes('open'));
  await page.screenshot({ path: 'docs/screenshots/staff-list.png', fullPage: true });

  await entryRow.locator('a', { hasText: 'Open' }).click();
  await page.waitForSelector('#respond-card', { timeout: 10000 });
  // Both legal targets are offered; moving beyond open requires words.
  check('acknowledge button starts disabled without a response', await page.locator('#btn-transition-acknowledged').isDisabled());
  check('resolve button is also offered and disabled', await page.locator('#btn-transition-resolved').isDisabled());
  await page.fill('#staff-response', `${marker}: sorry about the delay — new driver roster published.`);
  check('buttons enable once words are written', !(await page.locator('#btn-transition-acknowledged').isDisabled()));
  await page.click('#btn-transition-acknowledged');
  await page.waitForSelector('.alert-success', { timeout: 10000 });
  check('acknowledging shows the official response card', await eventually(page.locator('.response-card')));
  check('activity trail lists the status change', await eventually(page.locator('.event-trail li', { hasText: 'open → acknowledged' })));
  await page.screenshot({ path: 'docs/screenshots/staff-acknowledged.png', fullPage: true });

  /* ---------------- 5. passenger: entry is locked after acknowledgment ---- */
  await logout();
  await login('passenger@transit.local');
  await page.goto(`${baseURL}/feedback?q=${routeCode}`, { waitUntil: 'networkidle' });
  await page.locator('tbody tr', { hasText: marker }).first().locator('a', { hasText: 'Open' }).click();
  await page.waitForSelector('.entry-rating', { timeout: 10000 });
  check('edit button disappears once acknowledged', !(await page.locator('#btn-edit-rating').count()));
  check('passenger sees the staff response', await eventually(page.locator('.response-card')));
  check('staff action card is hidden from passengers', !(await page.locator('#respond-card').count()));
  await page.screenshot({ path: 'docs/screenshots/passenger-responded.png', fullPage: true });

  /* ---------------- 6. staff: resolve ------------------------------------- */
  await logout();
  await login('staff@transit.local');
  await page.goto(`${baseURL}/feedback?q=${routeCode}`, { waitUntil: 'networkidle' });
  await page.locator('tbody tr', { hasText: marker }).first().locator('a', { hasText: 'Open' }).click();
  await page.waitForSelector('#respond-card', { timeout: 10000 });
  check('acknowledged state offers Reopen and Resolve',
    (await page.textContent('#btn-transition-open')).includes('→ open') &&
      (await page.textContent('#btn-transition-resolved')).includes('→ resolved'));
  await page.click('#btn-transition-resolved');
  await page.waitForSelector('.alert-success', { timeout: 10000 });
  check('entry reaches resolved', (await page.textContent('.page-header .badge')).includes('resolved'));
  await page.screenshot({ path: 'docs/screenshots/staff-resolved.png', fullPage: true });

  // Filters: status=resolved must contain our entry; status=open must not.
  await page.goto(`${baseURL}/feedback?status=resolved&q=${routeCode}`, { waitUntil: 'networkidle' });
  check('resolved filter keeps the entry', await eventually(page.locator('tbody tr', { hasText: marker })));
  await page.goto(`${baseURL}/feedback?status=open&q=${routeCode}`, { waitUntil: 'networkidle' });
  check('open filter excludes the resolved entry', !(await eventually(page.locator('tbody tr', { hasText: marker }), 4000)));
  await page.screenshot({ path: 'docs/screenshots/staff-filtered.png', fullPage: true });

  /* ---------------- 7. admin: user management ----------------------------- */
  await logout();
  await login('admin@transit.local');
  await page.goto(`${baseURL}/users`, { waitUntil: 'networkidle' });
  check('user page lists seeded accounts', await eventually(page.locator('tbody tr', { hasText: 'admin@transit.local' })));
  await page.click('#btn-create-user');
  await page.fill('.modal #user-email', newUserEmail);
  await page.fill('.modal #user-name', `${marker} Passenger`);
  await page.fill('.modal #user-password', 'E2EPassword!23');
  await page.click('.modal #btn-save-user');
  await page.waitForSelector('tbody tr', { timeout: 10000 });
  const createdRow = page.locator('tbody tr', { hasText: newUserEmail });
  check('created user appears in the list', await eventually(createdRow));
  await createdRow.locator('button', { hasText: 'Deactivate' }).click();
  await page.waitForSelector('tbody tr:has-text("' + newUserEmail + '") .badge:has-text("deactivated")', { timeout: 10000 });
  check('deactivation flips the row to deactivated', true);
  await page.screenshot({ path: 'docs/screenshots/admin-users.png', fullPage: true });

  /* ---------------- 8. the new account cannot sign in -------------------- */
  await logout();
  await page.goto(`${baseURL}/login`, { waitUntil: 'domcontentloaded' });
  await page.fill('#email', newUserEmail);
  await page.fill('#password', 'E2EPassword!23');
  await page.click('button[type="submit"]');
  await page.waitForSelector('.alert-error', { timeout: 10000 });
  check('deactivated account is refused at login', (await page.textContent('.alert-error')).includes('deactivated'));
  await page.screenshot({ path: 'docs/screenshots/login-refused.png', fullPage: true });
} catch (err) {
  failures.push(`execution aborted: ${err.message}`);
  console.log(`FAIL | execution aborted | ${err.message}`);
  await page.screenshot({ path: 'docs/screenshots/aborted.png', fullPage: true }).catch(() => {});
} finally {
  await browser.close();
}

console.log('\n--- report ---');
console.log(JSON.stringify({ ...report, failures, passed: report.checks.filter((c) => c.ok).length, total: report.checks.length }, null, 2));
if (failures.length > 0 || report.pageErrors.length > 0) process.exitCode = 1;
