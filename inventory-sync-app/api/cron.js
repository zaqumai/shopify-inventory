// Called every hour by Vercel Cron (vercel.json). Pushes once a day, at or after the hour set in the app.
// Vercel sends "Authorization: Bearer <CRON_SECRET>"; anything else is refused.
import crypto from 'node:crypto';
import { get, lock, unlock, lpush, storeReady } from '../lib/store.js';
import { defaultSettings } from '../lib/plan.js';
import { autoDue, runAuto } from '../lib/auto.js';

const same = (a, b) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && crypto.timingSafeEqual(x, y); };

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const secret = process.env.CRON_SECRET || '';
  if (secret.length < 16 || !same(String(req.headers.authorization || ''), `Bearer ${secret}`)) { res.status(401).json({ ok: false }); return; }
  if (!storeReady()) { res.status(500).json({ ok: false, error: 'Redis not connected' }); return; }
  const settings = { ...defaultSettings(), ...((await get('inv:settings')) || {}) };
  const due = autoDue(settings);
  if (!due.due) { res.status(200).json({ ok: true, ran: false, reason: due.reason }); return; }
  const dayKey = `inv:auto-ran:${due.day}`;
  if (!(await lock(dayKey, 36 * 3600))) { res.status(200).json({ ok: true, ran: false, reason: 'Already ran today' }); return; }
  try {
    const r = await runAuto();
    if (r.retry) await unlock(dayKey); // nothing went through: try again at the next hourly call
    res.status(200).json({ ok: true, ...r });
  } catch (e) {
    console.error('auto-sync failed:', e.message);
    await unlock(dayKey).catch(() => {});
    await lpush('inv:history', { type: 'push', auto: true, by: 'Auto-sync', at: new Date().toISOString(), ok: false, pushed: 0, changes: [], errors: [{ message: String(e.message).slice(0, 300) }], note: 'Will retry next hour.' }).catch(() => {});
    res.status(500).json({ ok: false, error: String(e.message).slice(0, 300) });
  }
}
