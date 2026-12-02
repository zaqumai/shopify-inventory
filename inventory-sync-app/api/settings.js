import { getSession, isEditor } from '../lib/auth.js';
import { get, set, lpush, storeReady } from '../lib/store.js';
import { cleanSettings } from '../lib/plan.js';

async function body(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  let raw = ''; for await (const c of req) raw += c; return raw ? JSON.parse(raw) : {};
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  const email = getSession(req);
  if (!email) { res.status(401).json({ ok: false, error: 'Signed out.' }); return; }
  if (req.method !== 'POST') { res.status(405).json({ ok: false }); return; }
  if (!isEditor(email)) { res.status(403).json({ ok: false, error: 'Only editors can change settings.' }); return; }
  if (!storeReady()) { res.status(500).json({ ok: false, error: 'Settings storage (Redis) is not connected.' }); return; }
  try {
    const input = await body(req);
    const prev = await get('inv:settings');
    const next = cleanSettings(input, prev);
    await set('inv:settings', next);
    const changed = Object.keys(input.rows || {}).length;
    await lpush('inv:history', { type: 'settings', at: new Date().toISOString(), by: email,
      summary: [input.baseColumn != null && `base column: ${next.baseColumn}`, input.maxChangePct != null && `max change: ${next.maxChangePct}%`, input.staleDays != null && `stale after: ${next.staleDays} days`, input.auto != null && (prev?.auto?.enabled !== next.auto.enabled || prev?.auto?.hour !== next.auto.hour) && `auto-sync: ${next.auto.enabled ? `on, daily at ${next.auto.hour}:00` : 'off'}`, changed && `${changed} item setting(s)`].filter(Boolean).join('; '),
      rows: Object.entries(input.rows || {}).map(([id, r]) => ({ id, before: prev?.rows?.[id] || null, after: next.rows[id] })) });
    res.status(200).json({ ok: true, settings: next });
  } catch (e) {
    res.status(400).json({ ok: false, error: String(e.message).slice(0, 300) });
  }
}
