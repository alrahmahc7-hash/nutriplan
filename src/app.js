import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db } from './db.js';
import * as auth from './auth.js';
import { validateProfile, buildPlan } from './plan.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LANGS = ['en', 'ar', 'ku', 'tr', 'fr'];
const COOKIE = 'sid';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');

  if (process.env.TRUST_PROXY) {
    app.set('trust proxy', process.env.TRUST_PROXY === 'true' ? 1 : process.env.TRUST_PROXY);
  }

  const secureCookie = process.env.COOKIE_SECURE === 'true' || process.env.NODE_ENV === 'production';

  /* ---------- security headers ---------- */
  app.use((req, res, next) => {
    res.set({
      'Content-Security-Policy':
        "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; " +
        "connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'X-Frame-Options': 'DENY',
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
      'Cache-Control': req.path.startsWith('/api') ? 'no-store' : 'no-cache',
    });
    next();
  });

  app.use(express.json({ limit: '10kb' }));

  /* ---------- CSRF guard: state-changing API calls must come from our own JS ---------- */
  app.use('/api', (req, res, next) => {
    if (req.method !== 'GET' && req.get('x-requested-with') !== 'fetch') {
      return res.status(403).json({ error: 'generic' });
    }
    next();
  });

  /* ---------- helpers ---------- */
  const setSessionCookie = (res, token) =>
    res.cookie(COOKIE, token, {
      httpOnly: true,
      sameSite: 'strict',
      secure: secureCookie,
      maxAge: auth.SESSION_MAX_AGE_MS,
      path: '/',
    });

  const requireAuth = (req, res, next) => {
    const user = auth.getSessionUser(auth.readCookie(req, COOKIE));
    if (!user) return res.status(401).json({ error: 'not_logged_in' });
    req.user = user;
    next();
  };

  const loadProfile = (userId) => {
    const row = db.prepare('SELECT data FROM profiles WHERE user_id = ?').get(userId);
    return row ? JSON.parse(row.data) : null;
  };

  /* ---------- routes ---------- */

  app.get('/api/health', (req, res) => res.json({ ok: true }));

  app.post('/api/register', async (req, res) => {
    const ip = req.ip;
    if (!auth.rateLimit(`reg:${ip}`, 10, 60 * 60 * 1000)) return res.status(429).json({ error: 'too_many' });

    const email = auth.normalizeEmail(req.body?.email);
    if (!email) return res.status(400).json({ error: 'email_invalid' });
    if (!auth.validPassword(req.body?.password)) return res.status(400).json({ error: 'password_short' });
    if (req.body?.consent !== true) return res.status(400).json({ error: 'consent_required' });
    const lang = LANGS.includes(req.body?.lang) ? req.body.lang : 'en';

    if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) {
      return res.status(409).json({ error: 'email_taken' });
    }

    const passHash = await auth.hashPassword(req.body.password);
    let userId;
    try {
      const r = db
        .prepare('INSERT INTO users (email, pass_hash, lang) VALUES (?, ?, ?)')
        .run(email, passHash, lang);
      userId = Number(r.lastInsertRowid);
    } catch {
      return res.status(409).json({ error: 'email_taken' });
    }

    setSessionCookie(res, auth.createSession(userId));
    res.status(201).json({ email, lang });
  });

  app.post('/api/login', async (req, res) => {
    const email = auth.normalizeEmail(req.body?.email);
    const password = req.body?.password;
    if (!email || typeof password !== 'string' || password.length > 128) {
      return res.status(401).json({ error: 'invalid_credentials' });
    }
    if (
      !auth.rateLimit(`login-ip:${req.ip}`, 30, 15 * 60 * 1000) ||
      !auth.rateLimit(`login:${req.ip}:${email}`, 8, 15 * 60 * 1000)
    ) {
      return res.status(429).json({ error: 'too_many' });
    }

    const user = db.prepare('SELECT id, pass_hash, lang FROM users WHERE email = ?').get(email);
    if (!user) {
      await auth.burnTime(password);
      return res.status(401).json({ error: 'invalid_credentials' });
    }
    if (!(await auth.verifyPassword(password, user.pass_hash))) {
      return res.status(401).json({ error: 'invalid_credentials' });
    }

    setSessionCookie(res, auth.createSession(user.id));
    res.json({ email, lang: user.lang });
  });

  app.post('/api/logout', (req, res) => {
    auth.destroySession(auth.readCookie(req, COOKIE));
    res.clearCookie(COOKIE, { path: '/' });
    res.json({ ok: true });
  });

  app.get('/api/me', requireAuth, (req, res) => {
    const profile = loadProfile(req.user.id);
    res.json({
      email: req.user.email,
      lang: req.user.lang,
      profile,
      plan: profile ? buildPlan(profile) : null,
    });
  });

  app.put('/api/profile', requireAuth, (req, res) => {
    const v = validateProfile(req.body);
    if (!v.ok) return res.status(400).json({ error: 'validation', details: v.errors });
    db.prepare(
      `INSERT INTO profiles (user_id, data, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)
       ON CONFLICT(user_id) DO UPDATE SET data = excluded.data, updated_at = CURRENT_TIMESTAMP`,
    ).run(req.user.id, JSON.stringify(v.value));
    res.json({ profile: v.value, plan: buildPlan(v.value) });
  });

  app.put('/api/lang', requireAuth, (req, res) => {
    if (!LANGS.includes(req.body?.lang)) return res.status(400).json({ error: 'generic' });
    db.prepare('UPDATE users SET lang = ? WHERE id = ?').run(req.body.lang, req.user.id);
    res.json({ lang: req.body.lang });
  });

  // Right of access / portability: everything we hold about the user.
  app.get('/api/export', requireAuth, (req, res) => {
    const profile = loadProfile(req.user.id);
    res.set('Content-Disposition', 'attachment; filename="nutriplan-my-data.json"');
    res.json({
      email: req.user.email,
      language: req.user.lang,
      createdAt: req.user.created_at,
      profile,
      plan: profile ? buildPlan(profile) : null,
    });
  });

  // Right to erasure: removes the user, profile and every session.
  app.delete('/api/account', requireAuth, async (req, res) => {
    const password = req.body?.password;
    if (typeof password !== 'string' || password.length > 128) {
      return res.status(400).json({ error: 'wrong_password' });
    }
    if (!auth.rateLimit(`del:${req.user.id}`, 5, 15 * 60 * 1000)) {
      return res.status(429).json({ error: 'too_many' });
    }
    const row = db.prepare('SELECT pass_hash FROM users WHERE id = ?').get(req.user.id);
    if (!(await auth.verifyPassword(password, row.pass_hash))) {
      return res.status(403).json({ error: 'wrong_password' });
    }
    db.prepare('DELETE FROM users WHERE id = ?').run(req.user.id); // cascades
    res.clearCookie(COOKIE, { path: '/' });
    res.json({ ok: true });
  });

  /* ---------- static front-end ---------- */
  app.use(express.static(path.join(__dirname, '..', 'public'), { extensions: ['html'] }));

  app.use('/api', (req, res) => res.status(404).json({ error: 'generic' }));

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err?.type === 'entity.parse.failed' || err?.type === 'entity.too.large') {
      return res.status(400).json({ error: 'generic' });
    }
    console.error(err);
    res.status(500).json({ error: 'generic' });
  });

  return app;
}
