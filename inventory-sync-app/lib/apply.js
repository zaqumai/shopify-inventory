// Shared by manual pushes, auto-sync and undo: one push at a time, batched Shopify writes, history and "last push" records.
import crypto from 'node:crypto';
import { setAvailable } from './shopify.js';
import { lpush, set, lock, unlock } from './store.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Runs fn while holding the push lock. Returns { busy: true } if another push held it for longer than waitMs.
export async function withPushLock(fn, { waitMs = 0 } = {}) {
  const until = Date.now() + waitMs;
  while (!(await lock('inv:push-lock'))) {
    if (Date.now() >= until) return { busy: true };
    await sleep(3000);
  }
  try { return { value: await fn() }; } finally { await unlock('inv:push-lock').catch(() => {}); }
}

export const slim = (c) => ({ inventoryItemId: c.inventoryItemId, sku: c.sku, name: c.name, from: c.from, to: c.to });

// changes: [{ inventoryItemId, sku, name, from, to }]. Each item only changes if Shopify still shows `from`.
export async function applyChanges({ locationId, changes, tag }) {
  const id = crypto.randomUUID();
  const results = [];
  for (let i = 0; i < changes.length; i += 100) {
    const batch = changes.slice(i, i + 100);
    try {
      const out = await setAvailable({ locationId, changes: batch, key: `${id}-${i}`, referenceUri: `app://chike-inventory-sync/${tag}/${id}` });
      results.push({ batch, errors: out.userErrors || [] });
    } catch (e) {
      results.push({ batch, errors: [{ message: String(e.message).slice(0, 300) }] });
    }
  }
  return { id, applied: results.filter((r) => !r.errors.length).flatMap((r) => r.batch), errors: results.flatMap((r) => r.errors) };
}

// Logs a push (manual or auto) and remembers it as the one "Undo" reverses.
export async function recordPush({ id, by, auto = false, s, changes, applied, errors, held }) {
  const at = new Date().toISOString();
  await lpush('inv:history', { type: 'push', id, at, by, auto, sheetAsOf: s.sheet.asOf, baseColumn: s.settings.baseColumn,
    ok: !errors.length, pushed: applied.length, errors, changes: changes.map(slim), ...(held ? { held } : {}) });
  if (applied.length) await set('inv:last-push', { id, at, by, auto, locationId: s.location.id, location: s.location.name, changes: applied.map(slim), undone: null });
}
