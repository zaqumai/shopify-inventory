// Reads the inventory Google Sheet with a Google service account (read-only). No third-party packages.
import crypto from 'node:crypto';

let cachedToken = null;
async function accessToken() {
  if (cachedToken && cachedToken.exp > Date.now() + 60e3) return cachedToken.token;
  let sa;
  try { sa = JSON.parse(process.env.GOOGLE_SERVICE_ACCOUNT_JSON || ''); } catch { throw new Error('GOOGLE_SERVICE_ACCOUNT_JSON is missing or not valid JSON'); }
  const now = Math.floor(Date.now() / 1000);
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const unsigned = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/spreadsheets.readonly', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 })}`;
  const sig = crypto.createSign('RSA-SHA256').update(unsigned).sign(sa.private_key, 'base64url');
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${sig}` }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw new Error(`Google sign-in for the sheet failed: ${j.error_description || j.error || r.status}`);
  cachedToken = { token: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 };
  return cachedToken.token;
}

const num = (v) => {
  const s = String(v ?? '').replace(/[,$\s]/g, '');
  if (s === '' || s === '-' || /^#/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
};
export const normItem = (s) => String(s || '').toUpperCase().replace(/\s+/g, '');

// Columns the app can base the % on, as headed in the sheet.
export const BASE_COLUMNS = ['NET INVENTORY', 'AVAILABLE Stock', 'TOTAL ON HAND', 'DTC', 'Main'];

export function parseSheet(values) {
  const rows = values || [];
  const hi = rows.findIndex((r) => r.some((c) => String(c).trim().toLowerCase() === 'item') && r.some((c) => /net inventory/i.test(String(c))));
  if (hi < 0) throw new Error('Could not find the header row (Item … NET INVENTORY) in the sheet');
  const header = rows[hi].map((c) => String(c).trim());
  const col = (name) => header.findIndex((h) => h.toLowerCase() === name.toLowerCase());
  const itemCol = col('Item'), flavorCol = col('Flavor');
  const cols = Object.fromEntries(BASE_COLUMNS.map((n) => [n, col(n)]));
  for (const [n, i] of Object.entries(cols)) if (i < 0) throw new Error(`Column "${n}" not found in the sheet header`);
  // "AS OF" row above the header: a time and a date.
  let asOf = null;
  for (const r of rows.slice(0, hi)) {
    const i = r.findIndex((c) => /^as of$/i.test(String(c).trim()));
    if (i >= 0) { asOf = [r[i + 1], r[i - 1]].filter(Boolean).join(' ').trim() || null; break; }
  }
  const items = {};
  for (const r of rows.slice(hi + 1)) {
    const key = normItem(r[itemCol]);
    if (!key || !/\d|-/.test(key)) continue; // section titles like "BAGS-COFF" have no numbers below
    const vals = Object.fromEntries(Object.entries(cols).map(([n, i]) => [n, num(r[i])]));
    if (Object.values(vals).every((v) => v == null)) continue;
    const prev = items[key];
    items[key] = prev ? { ...prev, dupes: (prev.dupes || 1) + 1, ...Object.fromEntries(Object.entries(vals).map(([n, v]) => [n, (prev[n] || 0) + (v || 0)])) }
      : { item: String(r[itemCol]).trim(), flavor: flavorCol >= 0 ? String(r[flavorCol] || '').trim() : '', ...vals };
  }
  return { asOf, items };
}

export async function readSheet() {
  const id = process.env.INVENTORY_SHEET_ID, tab = process.env.INVENTORY_SHEET_TAB || 'Inventory Sheet';
  if (!id) throw new Error('INVENTORY_SHEET_ID is not set');
  const range = encodeURIComponent(`'${tab}'!A1:Z600`);
  const r = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${id}/values/${range}?valueRenderOption=FORMATTED_VALUE`, { headers: { Authorization: `Bearer ${await accessToken()}` } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Google Sheets ${r.status}: ${j.error?.message || 'read failed'} (is the sheet shared with the service account?)`);
  return parseSheet(j.values);
}
