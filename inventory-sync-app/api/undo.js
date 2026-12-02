// GET: preview what undoing the last push would do. POST { id, hash }: do it, only if the preview still matches.
import crypto from 'node:crypto';
import { getSession, isEditor } from '../lib/auth.js';
import { lpush, set, storeReady } from '../lib/store.js';
import { undoPreview } from '../lib/undo.js';
import { withPushLock, applyChanges } from '../lib/apply.js';

async function body(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  let raw = ''; for await (const c of req) raw += c; return raw ? JSON.parse(raw) : {};
}
const summary = (l) => ({ id: l.id, at: l.at, by: l.by, auto: l.auto, location: l.location, count: l.changes.length });

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  const email = getSession(req);
  if (!email) { res.status(401).json({ ok: false, error: 'Signed out.' }); return; }
  if (!storeReady()) { res.status(500).json({ ok: false, error: 'Redis is not connected.' }); return; }
  try {
    if (req.method === 'GET') {
      const p = await undoPreview();
      if (p.error) { res.status(409).json({ ok: false, error: p.error }); return; }
      res.status(200).json({ ok: true, push: summary(p.last), rows: p.rows, changes: p.changes.length, hash: p.hash });
      return;
    }
    if (req.method !== 'POST') { res.status(405).json({ ok: false }); return; }
    if (!isEditor(email)) { res.status(403).json({ ok: false, error: 'Only editors can undo a push.' }); return; }
    const input = await body(req).catch(() => ({}));
    const r = await withPushLock(async () => {
      const p = await undoPreview();
      if (p.error) return { status: 409, body: { ok: false, error: p.error } };
      if (p.last.id !== input.id || p.hash !== input.hash) return { status: 409, body: { ok: false, error: 'Shopify changed since you opened Undo (or a newer push happened). Open Undo again to see the current numbers.' } };
      const out = p.changes.length ? await applyChanges({ locationId: p.last.locationId, changes: p.changes, tag: 'undo' }) : { id: crypto.randomUUID(), applied: [], errors: [] };
      const at = new Date().toISOString();
      await lpush('inv:history', { type: 'undo', id: out.id, undoes: p.last.id, undoesAt: p.last.at, undoesBy: p.last.by, at, by: email, ok: !out.errors.length, pushed: out.applied.length, errors: out.errors, changes: p.changes.map((c) => ({ sku: c.sku, name: c.name, from: c.from, to: c.to })) });
      const last = { ...p.last };
      if (!out.errors.length) last.undone = { at, by: email, id: out.id };
      else { const done = new Set(out.applied.map((c) => c.inventoryItemId)); last.changes = last.changes.filter((c) => !done.has(c.inventoryItemId)); } // retry covers only what's left
      await set('inv:last-push', last);
      return { status: out.errors.length ? 207 : 200, body: { ok: !out.errors.length, pushed: out.applied.length, errors: out.errors } };
    });
    if (r.busy) { res.status(409).json({ ok: false, error: 'A push is running. Try again in a minute.' }); return; }
    res.status(r.value.status).json(r.value.body);
  } catch (e) {
    console.error('undo failed:', e.message);
    res.status(502).json({ ok: false, error: String(e.message).slice(0, 400) });
  }
}
