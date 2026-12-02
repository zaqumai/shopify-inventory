// Daily auto-sync: pushes only the rows that need no human judgment. Everything else waits for a manual review.
import crypto from 'node:crypto';
import { loadState } from './state.js';
import { lpush } from './store.js';
import { sheetAgeDays } from './plan.js';
import { withPushLock, applyChanges, recordPush } from './apply.js';
import { localParts } from './time.js';

// Is today's run due? Runs at or after the chosen hour, once a day. If auto-sync was turned on (or its hour changed)
// after today's run time, the first run is tomorrow, so saving the setting never pushes by surprise.
export function autoDue(settings, now = new Date()) {
  const a = settings?.auto || {};
  if (!a.enabled) return { due: false, reason: 'Auto-sync is off' };
  const { day, hour } = localParts(now);
  if (hour < a.hour) return { due: false, reason: 'Before today’s run time', day };
  if (a.since) {
    const s = localParts(new Date(a.since));
    if (s.day === day && s.hour >= a.hour) return { due: false, reason: 'Turned on after today’s run time; first run tomorrow', day };
  }
  return { due: true, day };
}

export async function runAuto() {
  const r = await withPushLock(async () => {
    const s = await loadState();
    const base = { type: 'push', auto: true, by: 'Auto-sync', at: new Date().toISOString(), sheetAsOf: s.sheet.asOf, baseColumn: s.settings.baseColumn, ok: true, pushed: 0, errors: [], changes: [] };
    const age = sheetAgeDays(s.sheet.asOf);
    if (age == null || age > s.settings.staleDays) {
      const note = age == null ? 'Skipped: couldn’t read the sheet’s "as of" date.' : `Skipped: the sheet is ${Math.floor(age)} days old (limit ${s.settings.staleDays}).`;
      await lpush('inv:history', { ...base, id: crypto.randomUUID(), skippedRun: true, note });
      return { ran: true, pushed: 0, note };
    }
    const changes = s.rows.filter((x) => x.auto).map((x) => ({ inventoryItemId: x.inventoryItemId, sku: x.sku, name: x.name, from: x.available, to: x.target }));
    const held = s.rows.filter((x) => x.status === 'needs-update' && !x.auto).map((x) => ({ sku: x.sku, name: x.name, from: x.available, to: x.target, why: x.flags.join('; ') }));
    if (!changes.length) {
      await lpush('inv:history', { ...base, id: crypto.randomUUID(), held, note: 'Nothing safe to change.' });
      return { ran: true, pushed: 0, held: held.length };
    }
    const out = await applyChanges({ locationId: s.location.id, changes, tag: 'auto' });
    await recordPush({ id: out.id, by: 'Auto-sync', auto: true, s, changes, applied: out.applied, errors: out.errors, held });
    // Retry next hour only if nothing went through (a partial push already changed Shopify; the rest waits for review).
    return { ran: true, pushed: out.applied.length, errors: out.errors, held: held.length, retry: out.errors.length > 0 && !out.applied.length };
  }, { waitMs: 60000 });
  if (r.busy) return { ran: false, retry: true, reason: 'Another push was running' };
  return r.value;
}
