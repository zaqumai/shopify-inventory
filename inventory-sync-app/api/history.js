import { getSession } from '../lib/auth.js';
import { lrange, storeReady } from '../lib/store.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  if (!getSession(req)) { res.status(401).json({ ok: false }); return; }
  res.status(200).json({ ok: true, entries: storeReady() ? await lrange('inv:history', 50) : [] });
}
