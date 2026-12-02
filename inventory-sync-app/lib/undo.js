// Undo the last push: reverse each change, keeping whatever sold or changed since. Example: pushed 100 → 150,
// 5 sold since (now 145) → undo sets 95. Never goes below 0.
import { get } from './store.js';
import { levels } from './shopify.js';
import { planHash } from './plan.js';

export async function undoPreview() {
  const last = await get('inv:last-push');
  if (!last) return { error: 'There’s no push to undo yet.' };
  if (last.undone) return { last, error: 'The last push was already undone.' };
  const now = await levels(last.changes.map((c) => c.inventoryItemId), last.locationId);
  const rows = last.changes.map((c) => {
    const cur = now[c.inventoryItemId];
    if (cur == null) return { ...c, now: null, target: null, note: 'Not found in Shopify any more; skipped' };
    const want = cur - (c.to - c.from);
    const since = cur - c.to;
    const notes = [];
    if (since) notes.push(`${since > 0 ? '+' : '−'}${Math.abs(since)} since the push, kept`);
    if (want < 0) notes.push('Would go below 0; set to 0');
    return { ...c, now: cur, target: Math.max(0, want), note: notes.join(' · ') };
  });
  const changes = rows.filter((r) => r.now != null && r.target !== r.now)
    .map((r) => ({ inventoryItemId: r.inventoryItemId, sku: r.sku, name: r.name, from: r.now, to: r.target }));
  return { last, rows, changes, hash: planHash(changes) };
}
