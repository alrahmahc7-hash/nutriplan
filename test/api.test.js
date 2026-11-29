process.env.DB_PATH = ':memory:';

import test from 'node:test';
import assert from 'node:assert/strict';

// Static imports are hoisted above the env assignment, so load the app dynamically
// to guarantee the in-memory database is used (tests never touch ./data).
const { createApp } = await import('../src/app.js');
const { clearRateLimits } = await import('../src/auth.js');

let server;
let base;

test.before(async () => {
  server = createApp().listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(() => server.close());
test.beforeEach(() => clearRateLimits());

/** Tiny client that keeps cookies. */
function client() {
  let cookie = '';
  return async (method, path, body, headers = {}) => {
    const res = await fetch(base + path, {
      method,
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'fetch',
        ...(cookie ? { Cookie: cookie } : {}),
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0].endsWith('=') ? '' : set.split(';')[0];
    let json = null;
    try { json = await res.json(); } catch { /* none */ }
    return { status: res.status, json, headers: res.headers, setCookie: set };
  };
}

const profile = {
  sex: 'female', age: 28, heightCm: 165, weightKg: 68,
  activity: 'moderate', goal: 'lose', diet: 'vegetarian', wake: '06:30', snack: true,
};

test('full flow: register, profile, plan, export, logout, login, delete', async () => {
  const api = client();

  let r = await api('POST', '/api/register', { email: 'Sara@Example.com', password: 'correct horse', consent: true, lang: 'ar' });
  assert.equal(r.status, 201);
  assert.match(r.setCookie, /HttpOnly/i);
  assert.match(r.setCookie, /SameSite=Strict/i);

  r = await api('GET', '/api/me');
  assert.equal(r.status, 200);
  assert.equal(r.json.email, 'sara@example.com');
  assert.equal(r.json.lang, 'ar');
  assert.equal(r.json.profile, null);

  r = await api('PUT', '/api/profile', profile);
  assert.equal(r.status, 200);
  assert.ok(r.json.plan.metrics.targetKcal >= 1200);
  assert.equal(r.json.plan.meals.length, 4);

  r = await api('GET', '/api/me');
  assert.equal(r.json.profile.weightKg, 68);
  assert.ok(r.json.plan);

  r = await api('PUT', '/api/lang', { lang: 'fr' });
  assert.equal(r.json.lang, 'fr');

  r = await api('GET', '/api/export');
  assert.equal(r.status, 200);
  assert.equal(r.json.email, 'sara@example.com');
  assert.ok(!JSON.stringify(r.json).includes('scrypt'), 'export must not leak the password hash');

  await api('POST', '/api/logout');
  r = await api('GET', '/api/me');
  assert.equal(r.status, 401);

  r = await api('POST', '/api/login', { email: 'sara@example.com', password: 'wrong password' });
  assert.equal(r.status, 401);
  assert.equal(r.json.error, 'invalid_credentials');

  r = await api('POST', '/api/login', { email: 'SARA@example.com', password: 'correct horse' });
  assert.equal(r.status, 200);
  assert.equal(r.json.lang, 'fr');

  r = await api('DELETE', '/api/account', { password: 'nope nope nope' });
  assert.equal(r.status, 403);

  r = await api('DELETE', '/api/account', { password: 'correct horse' });
  assert.equal(r.status, 200);

  r = await api('GET', '/api/me');
  assert.equal(r.status, 401);
  r = await api('POST', '/api/login', { email: 'sara@example.com', password: 'correct horse' });
  assert.equal(r.status, 401);
});

test('registration validates email, password, consent and duplicates', async () => {
  const api = client();
  let r = await api('POST', '/api/register', { email: 'not-an-email', password: 'longenough', consent: true });
  assert.equal(r.json.error, 'email_invalid');
  r = await api('POST', '/api/register', { email: 'a@b.co', password: 'short', consent: true });
  assert.equal(r.json.error, 'password_short');
  r = await api('POST', '/api/register', { email: 'a@b.co', password: 'longenough', consent: false });
  assert.equal(r.json.error, 'consent_required');
  r = await api('POST', '/api/register', { email: 'dup@b.co', password: 'longenough', consent: true });
  assert.equal(r.status, 201);
  r = await client()('POST', '/api/register', { email: 'DUP@b.co', password: 'longenough', consent: true });
  assert.equal(r.json.error, 'email_taken');
});

test('profile endpoint requires login and rejects invalid / underage data', async () => {
  let r = await client()('PUT', '/api/profile', profile);
  assert.equal(r.status, 401);

  const api = client();
  await api('POST', '/api/register', { email: 'teen@b.co', password: 'longenough', consent: true });
  r = await api('PUT', '/api/profile', { ...profile, age: 15 });
  assert.equal(r.status, 400);
  assert.equal(r.json.details[0].code, 'age_under_18');
});

test('state-changing requests without the CSRF header are rejected', async () => {
  const res = await fetch(`${base}/api/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'a@b.co', password: 'x' }),
  });
  assert.equal(res.status, 403);
});

test('login is rate limited', async () => {
  const api = client();
  let last;
  for (let i = 0; i < 10; i++) last = await api('POST', '/api/login', { email: 'ghost@b.co', password: 'whatever123' });
  assert.equal(last.status, 429);
});

test('security headers and static front-end are served', async () => {
  const res = await fetch(base + '/');
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-security-policy'), /default-src 'self'/);
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  const html = await res.text();
  assert.match(html, /NutriPlan/);
  const js = await fetch(base + '/i18n.js');
  assert.equal(js.status, 200);
});
