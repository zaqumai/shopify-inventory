import { getSession, isEditor } from '../lib/auth.js';
import { loadState } from '../lib/state.js';
import { get, storeReady } from '../lib/store.js';
import { autoDue } from '../lib/auto.js';
import { tz } from '../lib/time.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  const email = getSession(req);
  if (!email) { res.status(401).json({ ok: false, error: 'Signed out. Reload to sign in.' }); return; }
  try {
    const [s, last] = await Promise.all([loadState(), storeReady() ? get('inv:last-push') : null]);
    res.status(200).json({ ok: true, user: { email, editor: isEditor(email) }, storeReady: storeReady(), loadedAt: new Date().toISOString(),
      sheet: { asOf: s.sheet.asOf, items: s.sheet.items },
      location: s.location.name, settings: s.settings, rows: s.rows,
      auto: { cronReady: (process.env.CRON_SECRET || '').length >= 16, tz: tz(), due: autoDue(s.settings) },
      lastPush: last ? { id: last.id, at: last.at, by: last.by, auto: Boolean(last.auto), count: last.changes.length, undone: last.undone || null } : null });
  } catch (e) {
    console.error('state failed:', e.message);
    res.status(502).json({ ok: false, error: String(e.message).slice(0, 400) });
  }
}
