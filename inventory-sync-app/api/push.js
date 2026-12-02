// Pushes the reviewed changes to Shopify. The server re-reads the sheet and Shopify and only goes ahead if the
// changes still match what the person previewed (same items, same before and after numbers).
import { getSession, isEditor } from '../lib/auth.js';
import { loadState } from '../lib/state.js';
import { lpush, storeReady } from '../lib/store.js';
import { planHash } from '../lib/plan.js';
import { withPushLock, applyChanges, recordPush } from '../lib/apply.js';

async function body(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  let raw = ''; for await (const c of req) raw += c; return raw ? JSON.parse(raw) : {};
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  const email = getSession(req);
  if (!email) { res.status(401).json({ ok: false, error: 'Signed out.' }); return; }
  if (req.method !== 'POST') { res.status(405).json({ ok: false }); return; }
  if (!isEditor(email)) { res.status(403).json({ ok: false, error: 'Only editors can push to Shopify.' }); return; }
  if (!storeReady()) { res.status(500).json({ ok: false, error: 'Redis is not connected, so pushes can’t be logged. Not pushing.' }); return; }
  const input = await body(req).catch(() => ({}));
  const ids = Array.isArray(input.items) ? input.items.filter((x) => typeof x === 'string').slice(0, 500) : [];
  if (!ids.length || typeof input.hash !== 'string') { res.status(400).json({ ok: false, error: 'Nothing selected.' }); return; }
  try {
    const r = await withPushLock(async () => {
      const s = await loadState();
      const chosen = s.rows.filter((x) => ids.includes(x.inventoryItemId));
      const changes = chosen.filter((x) => x.status === 'needs-update').map((x) => ({ inventoryItemId: x.inventoryItemId, sku: x.sku, name: x.name, from: x.available, to: x.target }));
      if (chosen.length !== ids.length || planHash(changes) !== input.hash) return { status: 409, body: { ok: false, error: 'The sheet or Shopify changed since you reviewed. Reload and review again.' } };
      if (!changes.length) return { status: 200, body: { ok: true, pushed: 0 } };
      const out = await applyChanges({ locationId: s.location.id, changes, tag: 'push' });
      await recordPush({ id: out.id, by: email, s, changes, applied: out.applied, errors: out.errors });
      return { status: out.errors.length ? 207 : 200, body: { ok: !out.errors.length, pushed: out.applied.length, errors: out.errors, id: out.id } };
    });
    if (r.busy) { res.status(409).json({ ok: false, error: 'Another push is running. Try again in a minute.' }); return; }
    res.status(r.value.status).json(r.value.body);
  } catch (e) {
    console.error('push failed:', e.message);
    await lpush('inv:history', { type: 'push', at: new Date().toISOString(), by: email, ok: false, pushed: 0, errors: [{ message: String(e.message).slice(0, 300) }], changes: [] }).catch(() => {});
    res.status(502).json({ ok: false, error: String(e.message).slice(0, 400) });
  }
}
