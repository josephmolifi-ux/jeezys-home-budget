// Jeezy's Home Budget Solution — web server
// Runs on Spaceship cPanel "Setup Node.js App" (Passenger) or any Node 18+ host.
require('dotenv').config();
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const express = require('express');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const bcrypt = require('bcryptjs');
const { pool, init } = require('./src/db');
const { defaultState } = require('./src/state');

const PROD = process.env.NODE_ENV === 'production';
const SECRET = process.env.SESSION_SECRET || (PROD ? null : 'dev-only-secret');
if (!SECRET) { console.error('SESSION_SECRET is not set. Refusing to start.'); process.exit(1); }
const ADMINS = (process.env.ADMIN_EMAILS || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
const COOKIE = 'jz_session';
const SESSION_DAYS = 30;
const TRIAL_DAYS = 14;
const GRACE_DAYS = 3;
const PLANS = {
  start:  { name: 'Starter', price: 39,  logins: 1 },
  family: { name: 'Family',  price: 79,  logins: 4 },
  pro:    { name: 'Pro',     price: 149, logins: 10 }
};
const PAY_METHODS = ['Orange Money', 'MyZaka', 'Smega', 'Debit or credit card', 'Bank transfer'];

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(helmet({
  contentSecurityPolicy: {
    useDefaults: true,
    directives: {
      'script-src': ["'self'", "'unsafe-inline'"],
      'script-src-attr': ["'none'"],
      'style-src': ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      'font-src': ["'self'", 'https://fonts.gstatic.com'],
      'img-src': ["'self'", 'data:', 'blob:'],
      'connect-src': ["'self'"],
      'upgrade-insecure-requests': PROD ? [] : null
    }
  },
  hsts: PROD
}));
// send www. and other host names to the one main address (set CANONICAL_HOST=pulaplanner.com)
const CANON = (process.env.CANONICAL_HOST || '').toLowerCase();
app.use((req, res, next) => {
  if (PROD && CANON && req.hostname && req.hostname.toLowerCase() !== CANON) return res.redirect(301, 'https://' + CANON + req.originalUrl);
  next();
});
app.use(cookieParser());
app.use(express.json({ limit: '3mb' }));

// ---------- helpers ----------
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const csrfFor = token => crypto.createHmac('sha256', SECRET).update('csrf:' + token).digest('hex').slice(0, 40);
const isoDate = d => d.toISOString().slice(0, 10);
const addDays = (n, from = new Date()) => { const d = new Date(from); d.setDate(d.getDate() + n); return d; };
const cleanEmail = e => String(e || '').trim().toLowerCase();
const validEmail = e => /^[^\s@]{1,64}@[^\s@]{1,180}\.[^\s@]{2,}$/.test(e);
const cleanText = (s, max = 120) => String(s || '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, max);

function effectivePlan(h) {
  const today = isoDate(new Date());
  if (h.tier === 'trial') return h.trial_ends && today <= h.trial_ends ? 'pro' : 'start';
  if (h.tier !== 'start' && h.renews && today > isoDate(addDays(GRACE_DAYS, new Date(h.renews)))) return 'start';
  return h.tier;
}

// simple in-memory rate limiter (per process)
const hits = new Map();
function limited(key, max, windowMs) {
  const now = Date.now(), arr = (hits.get(key) || []).filter(t => now - t < windowMs);
  arr.push(now); hits.set(key, arr);
  return arr.length > max;
}
setInterval(() => { const now = Date.now(); for (const [k, v] of hits) if (!v.some(t => now - t < 3600e3)) hits.delete(k); }, 600e3).unref();

async function createSession(res, userId) {
  const token = crypto.randomBytes(32).toString('hex');
  await pool.query('INSERT INTO sessions (token_hash,user_id,expires_at) VALUES (?,?,?)', [sha(token), userId, addDays(SESSION_DAYS)]);
  await pool.query('UPDATE users SET last_login=NOW() WHERE id=?', [userId]);
  res.cookie(COOKIE, token, { httpOnly: true, secure: PROD, sameSite: 'lax', maxAge: SESSION_DAYS * 864e5, path: '/' });
}

async function loadSession(req) {
  const token = req.cookies[COOKIE];
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  const [rows] = await pool.query(
    `SELECT u.id, u.email, u.name, u.role, u.must_change, u.household_id, h.name AS hh_name, h.tier, h.billing, h.trial_ends, h.renews
     FROM sessions s JOIN users u ON u.id=s.user_id JOIN households h ON h.id=u.household_id
     WHERE s.token_hash=? AND s.expires_at>NOW()`, [sha(token)]);
  if (!rows.length) return null;
  const u = rows[0];
  u.token = token;
  u.isAdmin = ADMINS.includes(u.email.toLowerCase());
  u.plan = effectivePlan(u);
  return u;
}

const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

const auth = (opts = {}) => wrap(async (req, res, next) => {
  const u = await loadSession(req);
  if (!u) {
    if (req.path.startsWith('/api/') || req.originalUrl.startsWith('/api/')) return res.status(401).json({ error: 'Please log in again.' });
    return res.redirect('/login');
  }
  if (opts.admin && !u.isAdmin) return res.status(403).json({ error: 'Not allowed.' });
  if (opts.owner && u.role !== 'owner') return res.status(403).json({ error: 'Only the account owner can do this.' });
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) && req.get('X-CSRF') !== csrfFor(u.token)) {
    return res.status(403).json({ error: 'Your session expired. Reload the page.' });
  }
  req.user = u;
  next();
});

// ---------- public pages ----------
const PUB = path.join(__dirname, 'public');
app.use(express.static(PUB, { index: false, maxAge: PROD ? '1h' : 0 }));
app.get('/', (req, res) => res.sendFile(path.join(PUB, 'index.html')));
app.get('/login', (req, res) => res.sendFile(path.join(PUB, 'login.html')));
app.get('/signup', (req, res) => res.sendFile(path.join(PUB, 'login.html')));
app.get('/privacy', (req, res) => res.sendFile(path.join(PUB, 'privacy.html')));

// ---------- accounts ----------
app.post('/api/signup', wrap(async (req, res) => {
  const ip = req.ip;
  if (limited('signup:' + ip, 5, 3600e3)) return res.status(429).json({ error: 'Too many sign-ups from this connection. Try again later.' });
  const email = cleanEmail(req.body.email), name = cleanText(req.body.name), hh = cleanText(req.body.household) || name + "'s home";
  const pw = String(req.body.password || '');
  if (!name) return res.status(400).json({ error: 'Enter your name.' });
  if (!validEmail(email)) return res.status(400).json({ error: 'Enter a valid email address.' });
  if (pw.length < 8) return res.status(400).json({ error: 'Use a password of at least 8 characters.' });
  if (!req.body.agree) return res.status(400).json({ error: 'Please accept the privacy notice.' });
  const [ex] = await pool.query('SELECT id FROM users WHERE email=?', [email]);
  if (ex.length) return res.status(409).json({ error: 'An account with this email already exists. Log in instead.' });
  const hash = await bcrypt.hash(pw, 12);
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [h] = await conn.query('INSERT INTO households (name,tier,trial_ends) VALUES (?,?,?)', [hh, 'trial', isoDate(addDays(TRIAL_DAYS))]);
    const [u] = await conn.query('INSERT INTO users (household_id,email,name,pass_hash,role) VALUES (?,?,?,?,?)', [h.insertId, email, name, hash, 'owner']);
    await conn.query('INSERT INTO states (household_id,data) VALUES (?,?)', [h.insertId, JSON.stringify(defaultState(name, hh))]);
    await conn.commit();
    await createSession(res, u.insertId);
    res.json({ ok: true, next: '/app' });
  } catch (e) { await conn.rollback(); throw e; } finally { conn.release(); }
}));

app.post('/api/login', wrap(async (req, res) => {
  const email = cleanEmail(req.body.email), pw = String(req.body.password || '');
  if (limited('login:' + req.ip, 30, 900e3) || limited('login:' + email, 8, 900e3)) return res.status(429).json({ error: 'Too many attempts. Wait 15 minutes and try again.' });
  const [rows] = await pool.query('SELECT id,pass_hash FROM users WHERE email=?', [email]);
  const ok = rows.length && await bcrypt.compare(pw, rows[0].pass_hash);
  if (!ok) return res.status(401).json({ error: 'Email or password is incorrect.' });
  await createSession(res, rows[0].id);
  res.json({ ok: true, next: '/app' });
}));

app.post('/api/logout', wrap(async (req, res) => {
  const t = req.cookies[COOKIE];
  if (t) await pool.query('DELETE FROM sessions WHERE token_hash=?', [sha(t)]);
  res.clearCookie(COOKIE, { path: '/' });
  res.json({ ok: true, next: '/login' });
}));

app.get('/api/me', auth(), wrap(async (req, res) => {
  const u = req.user;
  res.json({ id: u.id, name: u.name, email: u.email, role: u.role, admin: u.isAdmin, plan: u.plan, tier: u.tier, trialEnds: u.trial_ends, renews: u.renews });
}));

app.post('/api/password', auth(), wrap(async (req, res) => {
  const cur = String(req.body.current || ''), nw = String(req.body.password || '');
  if (nw.length < 8) return res.status(400).json({ error: 'Use a new password of at least 8 characters.' });
  const [[row]] = await pool.query('SELECT pass_hash FROM users WHERE id=?', [req.user.id]);
  if (!await bcrypt.compare(cur, row.pass_hash)) return res.status(401).json({ error: 'Your current password is incorrect.' });
  await pool.query('UPDATE users SET pass_hash=?, must_change=0 WHERE id=?', [await bcrypt.hash(nw, 12), req.user.id]);
  await pool.query('DELETE FROM sessions WHERE user_id=? AND token_hash<>?', [req.user.id, sha(req.user.token)]);
  res.json({ ok: true });
}));

// household logins (owner only)
app.get('/api/members', auth(), wrap(async (req, res) => {
  const [rows] = await pool.query('SELECT id,name,email,role,last_login FROM users WHERE household_id=? ORDER BY id', [req.user.household_id]);
  res.json({ members: rows, limit: PLANS[req.user.plan].logins });
}));
app.post('/api/members', auth({ owner: true }), wrap(async (req, res) => {
  const email = cleanEmail(req.body.email), name = cleanText(req.body.name), pw = String(req.body.password || '');
  const [[{ n }]] = await pool.query('SELECT COUNT(*) n FROM users WHERE household_id=?', [req.user.household_id]);
  const lim = PLANS[req.user.plan].logins;
  if (n >= lim) return res.status(403).json({ error: `Your plan allows ${lim} login${lim === 1 ? '' : 's'}. Upgrade to add more.` });
  if (!name || !validEmail(email)) return res.status(400).json({ error: 'Enter a name and a valid email.' });
  if (pw.length < 8) return res.status(400).json({ error: 'Give them a temporary password of at least 8 characters.' });
  const [ex] = await pool.query('SELECT id FROM users WHERE email=?', [email]);
  if (ex.length) return res.status(409).json({ error: 'That email already has an account.' });
  await pool.query('INSERT INTO users (household_id,email,name,pass_hash,role,must_change) VALUES (?,?,?,?,?,1)', [req.user.household_id, email, name, await bcrypt.hash(pw, 12), 'member']);
  res.json({ ok: true });
}));
app.delete('/api/members/:id', auth({ owner: true }), wrap(async (req, res) => {
  const id = Number(req.params.id);
  if (id === req.user.id) return res.status(400).json({ error: 'You cannot remove yourself.' });
  await pool.query(`DELETE FROM users WHERE id=? AND household_id=? AND role='member'`, [id, req.user.household_id]);
  res.json({ ok: true });
}));

app.delete('/api/account', auth({ owner: true }), wrap(async (req, res) => {
  const [[row]] = await pool.query('SELECT pass_hash FROM users WHERE id=?', [req.user.id]);
  if (!await bcrypt.compare(String(req.body.password || ''), row.pass_hash)) return res.status(401).json({ error: 'Password is incorrect.' });
  await pool.query('DELETE FROM households WHERE id=?', [req.user.household_id]);
  res.clearCookie(COOKIE, { path: '/' });
  res.json({ ok: true, next: '/' });
}));

// ---------- budget data ----------
const SERVER_KEYS = ['plan']; // controlled by the server, never by the browser
app.put('/api/state', auth(), wrap(async (req, res) => {
  const { version, data } = req.body || {};
  if (!data || typeof data !== 'object' || Array.isArray(data)) return res.status(400).json({ error: 'Nothing to save.' });
  for (const k of SERVER_KEYS) delete data[k];
  const json = JSON.stringify(data);
  if (json.length > 2.5e6) return res.status(413).json({ error: 'Your budget is too large to save. Clear old log entries.' });
  const [r] = await pool.query('UPDATE states SET data=?, version=version+1 WHERE household_id=? AND version=?', [json, req.user.household_id, Number(version)]);
  if (!r.affectedRows) return res.status(409).json({ error: 'Someone else saved a change. Reloading.' });
  res.json({ ok: true, version: Number(version) + 1 });
}));

app.get('/api/export', auth(), wrap(async (req, res) => {
  const [[s]] = await pool.query('SELECT data FROM states WHERE household_id=?', [req.user.household_id]);
  res.set('Content-Disposition', 'attachment; filename="jeezys-budget-backup.json"');
  res.type('application/json').send(s ? s.data : '{}');
}));

// ---------- plans and payments ----------
app.post('/api/plan/request', auth({ owner: true }), wrap(async (req, res) => {
  const tier = String(req.body.tier), billing = req.body.billing === 'annual' ? 'annual' : 'monthly', method = String(req.body.method);
  if (!PLANS[tier]) return res.status(400).json({ error: 'Unknown plan.' });
  if (!PAY_METHODS.includes(method)) return res.status(400).json({ error: 'Choose a payment method.' });
  const amount = billing === 'annual' ? PLANS[tier].price * 10 : PLANS[tier].price;
  const [pending] = await pool.query(`SELECT id FROM payments WHERE household_id=? AND status='pending'`, [req.user.household_id]);
  if (pending.length) await pool.query(`UPDATE payments SET status='rejected', decided_at=NOW() WHERE household_id=? AND status='pending'`, [req.user.household_id]);
  const ref = 'JZ' + String(req.user.household_id).padStart(5, '0');
  const [r] = await pool.query('INSERT INTO payments (household_id,tier,billing,amount,method,reference) VALUES (?,?,?,?,?,?)', [req.user.household_id, tier, billing, amount, method, ref]);
  res.json({ ok: true, id: r.insertId, amount, reference: ref, instructions: payInstructions(method, amount, ref) });
}));
app.post('/api/plan/cancel', auth({ owner: true }), wrap(async (req, res) => {
  await pool.query(`UPDATE households SET tier='start', renews=NULL WHERE id=?`, [req.user.household_id]);
  res.json({ ok: true });
}));
function payInstructions(method, amount, ref) {
  const cfg = {
    'Orange Money': process.env.PAY_ORANGE, 'MyZaka': process.env.PAY_MYZAKA, 'Smega': process.env.PAY_SMEGA,
    'Bank transfer': process.env.PAY_BANK, 'Debit or credit card': process.env.PAY_CARD
  }[method];
  return `Pay P${amount.toFixed(2)} ${cfg ? 'to ' + cfg : 'using the details we send you'}, with reference ${ref}. Your plan starts as soon as the payment is confirmed, usually within one working day.`;
}

// ---------- the app itself ----------
const APP_TPL = fs.readFileSync(path.join(__dirname, 'views', 'app.html'), 'utf8');
const safeJson = o => JSON.stringify(o).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
app.get('/app', auth(), wrap(async (req, res) => {
  const u = req.user;
  const [[s]] = await pool.query('SELECT data,version FROM states WHERE household_id=?', [u.household_id]);
  const [members] = await pool.query('SELECT id,name FROM users WHERE household_id=?', [u.household_id]);
  const [pays] = await pool.query('SELECT created_at,tier,billing,amount,method,reference,status FROM payments WHERE household_id=? ORDER BY id DESC LIMIT 50', [u.household_id]);
  let data; try { data = JSON.parse(s.data); } catch (e) { data = defaultState(u.name, u.hh_name); }
  data.plan = { tier: u.tier, effective: u.plan, billing: u.billing, trialEnds: u.trial_ends, renews: u.renews || '',
    history: pays.map(p => ({ date: String(p.created_at).slice(0, 10), tier: p.tier, billing: p.billing, amt: Number(p.amount), method: p.method, ref: p.reference, status: p.status })) };
  const boot = { me: { id: 'u' + u.id, name: u.name, email: u.email, role: u.role, admin: u.isAdmin, mustChange: !!u.must_change },
    members: members.map(m => ({ id: 'u' + m.id, name: m.name })), version: s.version, csrf: csrfFor(u.token),
    methods: PAY_METHODS, logins: PLANS[u.plan].logins };
  res.set('Cache-Control', 'no-store');
  res.type('html').send(APP_TPL
    .replace('/*__STATE__*/{}', () => safeJson(data))
    .replace('/*__BOOT__*/{}', () => safeJson(boot)));
}));

// ---------- admin ----------
app.get('/admin', auth({ admin: true }), (req, res) => { res.set('Cache-Control', 'no-store'); res.type('html').send(fs.readFileSync(path.join(PUB, 'admin.tpl.html'), 'utf8').replace('__CSRF__', csrfFor(req.user.token))); });
app.get('/api/admin/overview', auth({ admin: true }), wrap(async (req, res) => {
  const [hh] = await pool.query(`SELECT h.id,h.name,h.tier,h.billing,h.trial_ends,h.renews,h.created_at,
      (SELECT email FROM users u WHERE u.household_id=h.id AND u.role='owner' LIMIT 1) AS owner,
      (SELECT COUNT(*) FROM users u WHERE u.household_id=h.id) AS logins,
      (SELECT updated_at FROM states s WHERE s.household_id=h.id) AS last_active
    FROM households h ORDER BY h.id DESC LIMIT 500`);
  const [pays] = await pool.query(`SELECT p.*, h.name AS household FROM payments p JOIN households h ON h.id=p.household_id ORDER BY p.status='pending' DESC, p.id DESC LIMIT 200`);
  res.json({ households: hh.map(h => ({ ...h, effective: effectivePlan(h) })), payments: pays });
}));
app.post('/api/admin/payment/:id', auth({ admin: true }), wrap(async (req, res) => {
  const id = Number(req.params.id), decision = req.body.decision === 'paid' ? 'paid' : 'rejected';
  const [[p]] = await pool.query('SELECT * FROM payments WHERE id=?', [id]);
  if (!p || p.status !== 'pending') return res.status(400).json({ error: 'Payment is not pending.' });
  await pool.query('UPDATE payments SET status=?, decided_at=NOW() WHERE id=?', [decision, id]);
  if (decision === 'paid') {
    const [[h]] = await pool.query('SELECT renews,tier FROM households WHERE id=?', [p.household_id]);
    const base = h.renews && h.tier === p.tier && new Date(h.renews) > new Date() ? new Date(h.renews) : new Date();
    base.setMonth(base.getMonth() + (p.billing === 'annual' ? 12 : 1));
    await pool.query('UPDATE households SET tier=?, billing=?, renews=? WHERE id=?', [p.tier, p.billing, isoDate(base), p.household_id]);
  }
  res.json({ ok: true });
}));
app.post('/api/admin/household/:id', auth({ admin: true }), wrap(async (req, res) => {
  const tier = String(req.body.tier), renews = /^\d{4}-\d{2}-\d{2}$/.test(req.body.renews || '') ? req.body.renews : null;
  if (!['trial', 'start', 'family', 'pro'].includes(tier)) return res.status(400).json({ error: 'Unknown plan.' });
  await pool.query('UPDATE households SET tier=?, renews=? WHERE id=?', [tier, renews, Number(req.params.id)]);
  res.json({ ok: true });
}));
app.post('/api/admin/reset-password', auth({ admin: true }), wrap(async (req, res) => {
  const email = cleanEmail(req.body.email), temp = crypto.randomBytes(6).toString('base64url');
  const [r] = await pool.query('UPDATE users SET pass_hash=?, must_change=1 WHERE email=?', [await bcrypt.hash(temp, 12), email]);
  if (!r.affectedRows) return res.status(404).json({ error: 'No account with that email.' });
  await pool.query('DELETE s FROM sessions s JOIN users u ON u.id=s.user_id WHERE u.email=?', [email]);
  res.json({ ok: true, temporary: temp });
}));

// ---------- errors ----------
app.use((req, res) => res.status(404).sendFile(path.join(PUB, '404.html')));
app.use((err, req, res, next) => {
  console.error(new Date().toISOString(), err);
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Too much data in one save.' });
  res.status(500).json({ error: 'Something went wrong on our side. Please try again.' });
});

init().then(() => {
  const port = process.env.PORT || 3000;
  app.listen(port, () => console.log(`Jeezy's Home Budget Solution running on port ${port}`));
}).catch(e => { console.error('Database setup failed:', e.message); process.exit(1); });
