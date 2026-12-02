// Session cookies and Google Workspace sign-in helpers. No third-party packages.
import crypto from 'node:crypto';

const SESSION_COOKIE = 'inv_session';
const STATE_COOKIE = 'inv_oauth_state';
const SESSION_HOURS = Number(process.env.SESSION_HOURS || 12);

export function allowedDomains() {
  return String(process.env.ALLOWED_DOMAINS || '').split(',').map((d) => d.trim().toLowerCase()).filter(Boolean);
}

function secret() {
  const s = process.env.SESSION_SECRET || '';
  if (s.length < 32) throw new Error('SESSION_SECRET is missing or shorter than 32 characters');
  return s;
}

const b64u = (buf) => Buffer.from(buf).toString('base64url');
const sign = (data) => crypto.createHmac('sha256', secret()).update(data).digest('base64url');

export function parseCookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function cookie(name, value, maxAgeSec) {
  return `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAgeSec}`;
}

export function makeSessionCookie(email) {
  const payload = b64u(JSON.stringify({ email, exp: Date.now() + SESSION_HOURS * 3600e3 }));
  return cookie(SESSION_COOKIE, `${payload}.${sign(payload)}`, SESSION_HOURS * 3600);
}
export const clearSessionCookie = () => cookie(SESSION_COOKIE, '', 0);
export const makeStateCookie = (state) => cookie(STATE_COOKIE, state, 600);
export const clearStateCookie = () => cookie(STATE_COOKIE, '', 0);
export const readState = (req) => parseCookies(req)[STATE_COOKIE] || '';

// Returns the signed-in email, or null.
export function getSession(req) {
  const raw = parseCookies(req)[SESSION_COOKIE];
  if (!raw || !raw.includes('.')) return null;
  const [payload, sig] = raw.split('.');
  let expected;
  try { expected = sign(payload); } catch { return null; }
  const a = Buffer.from(sig || ''), b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const s = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!s.email || !s.exp || s.exp < Date.now()) return null;
    const dom = String(s.email).split('@')[1]?.toLowerCase();
    return allowedDomains().includes(dom) ? s.email : null; // re-checked so removing a domain logs people out
  } catch { return null; }
}

export function appUrl(req) {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/$/, '');
  return `https://${req.headers['x-forwarded-host'] || req.headers.host}`;
}

export const randomState = () => crypto.randomBytes(24).toString('hex');

// Checks the ID token Google's token endpoint returned (received directly over TLS, so its claims are trusted).
export function checkIdToken(idToken) {
  const part = String(idToken || '').split('.')[1];
  if (!part) throw new Error('No ID token');
  const c = JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
  if (!['accounts.google.com', 'https://accounts.google.com'].includes(c.iss)) throw new Error('Wrong issuer');
  if (c.aud !== process.env.GOOGLE_CLIENT_ID) throw new Error('Wrong audience');
  if (!c.exp || c.exp * 1000 < Date.now()) throw new Error('Token expired');
  if (c.email_verified !== true && c.email_verified !== 'true') throw new Error('Email not verified');
  const email = String(c.email || '').toLowerCase();
  const dom = email.split('@')[1];
  const hd = String(c.hd || '').toLowerCase();
  const ok = allowedDomains();
  if (!dom || !ok.includes(dom) || !ok.includes(hd)) throw new Error('not_company_account');
  return email;
}

// People allowed to change settings and push to Shopify. Everyone else in ALLOWED_DOMAINS can only view.
export function isEditor(email) {
  const list = String(process.env.EDITOR_EMAILS || '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean);
  return Boolean(email) && list.includes(String(email).toLowerCase());
}
