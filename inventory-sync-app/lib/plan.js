// Works out the Shopify target for each item: (sum of the sheet rows it draws from, in the chosen column) × % ÷ units per item.
import crypto from 'node:crypto';
import { normItem, BASE_COLUMNS } from './sheet.js';

// Shopify SKUs whose sheet name differs. Starting suggestions only; editors can change any mapping in the app.
const ALIASES = { 'COFF-CAR-BAG': 'COFF-CA-BAG', 'COFF-TS-BAG': 'COFF-TSEC-BAG', 'COFF-BAG-MMI': 'COFF-MM-BAG', 'COFF-PSL-BAG': 'COFF-PS-BAG' };

export function suggestSources(sku, sheetItems) {
  const s = normItem(sku);
  if (ALIASES[s]) return ALIASES[s];
  if (sheetItems[s]) return sheetItems[s].item;
  // Shopify packet variants (e.g. COFF-PKT-VA-10) → the sheet's box row for that flavor (COFF-VA-BOX). Check the units!
  const m = s.match(/^(COFF|TEA)-PKT-(.+)-10$/) || s.match(/^(COFF)-(.+)-PKT-10$/);
  if (m) {
    const flavor = { MMI: 'MM', TS: 'TSEC', PSL: 'PS', DCP: 'DECAF' }[m[2]] || m[2];
    const box = normItem(`${m[1]}-${flavor}-BOX`);
    if (sheetItems[box]) return sheetItems[box].item;
  }
  return '';
}

export const defaultSettings = () => ({ baseColumn: 'NET INVENTORY', maxChangePct: 50, staleDays: 4, auto: { enabled: false, hour: 6, since: null }, rows: {} });

// Days since the sheet's "as of" date, or null if it can't be read. Accepts 11/24/26 or 11/24/2026, with or without a time.
export function sheetAgeDays(asOf, now = Date.now()) {
  if (!asOf) return null;
  const d = new Date(String(asOf).trim().replace(/^(\d+)\/(\d+)\/(\d{2})\b/, (m, mo, da, y) => `${mo}/${da}/20${y}`));
  return isNaN(d) ? null : (now - d) / 864e5;
}

export function cleanSettings(input, prev) {
  const s = { ...defaultSettings(), ...(prev || {}) };
  if (input.baseColumn != null) { if (!BASE_COLUMNS.includes(input.baseColumn)) throw new Error('Unknown base column'); s.baseColumn = input.baseColumn; }
  if (input.maxChangePct != null) { const v = Number(input.maxChangePct); if (!(v >= 1 && v <= 1000)) throw new Error('Max change must be 1–1000%'); s.maxChangePct = v; }
  if (input.staleDays != null) { const v = Number(input.staleDays); if (!(v >= 1 && v <= 60)) throw new Error('Stale days must be 1–60'); s.staleDays = v; }
  if (input.auto != null) {
    const prevAuto = { ...defaultSettings().auto, ...(s.auto || {}) };
    const enabled = Boolean(input.auto.enabled);
    const hour = input.auto.hour == null ? prevAuto.hour : Number(input.auto.hour);
    if (!(Number.isInteger(hour) && hour >= 0 && hour <= 23)) throw new Error('Auto-sync hour must be 0–23');
    // Turning it on or moving the hour restarts the clock, so the first run is never earlier than the next scheduled time.
    const since = enabled && (!prevAuto.enabled || hour !== prevAuto.hour) ? new Date().toISOString() : prevAuto.since;
    s.auto = { enabled, hour, since };
  }
  if (input.rows) {
    s.rows = { ...(s.rows || {}) };
    for (const [id, r] of Object.entries(input.rows)) {
      if (!/^gid:\/\/shopify\/InventoryItem\/\d+$/.test(id)) throw new Error('Bad item id');
      const pct = r.pct === '' || r.pct == null ? null : Number(r.pct);
      if (pct != null && !(pct >= 0 && pct <= 100)) throw new Error('% must be 0–100');
      const unitsPer = r.unitsPer === '' || r.unitsPer == null ? 1 : Number(r.unitsPer);
      if (!(unitsPer > 0 && unitsPer <= 1000)) throw new Error('Units per item must be above 0');
      const sources = String(r.sources ?? '').split(',').map((x) => x.trim()).filter(Boolean).slice(0, 10).join(', ');
      if (sources.length > 300) throw new Error('Too many source items');
      s.rows[id] = { pct, unitsPer, sources };
    }
  }
  return s;
}

export function buildPlan({ sheet, variants, settings }) {
  const st = { ...defaultSettings(), ...(settings || {}) };
  const rows = variants.map((v) => {
    const saved = st.rows?.[v.inventoryItemId];
    const sources = saved ? saved.sources : suggestSources(v.sku, sheet.items);
    const pct = saved ? saved.pct : null;
    const unitsPer = saved ? saved.unitsPer : 1;
    const flags = [];
    const list = String(sources || '').split(',').map((x) => x.trim()).filter(Boolean);
    let base = null;
    const used = [];
    for (const it of list) {
      const row = sheet.items[normItem(it)];
      if (!row) { flags.push(`"${it}" not in sheet`); continue; }
      if (row.dupes) flags.push(`"${it}" is on ${row.dupes} sheet rows (added together)`);
      if ((row[st.baseColumn] || 0) < 0) flags.push(`"${it}" is negative in the sheet`);
      base = (base || 0) + (row[st.baseColumn] || 0);
      used.push({ item: row.item, qty: row[st.baseColumn] || 0 });
    }
    if (!list.length) flags.push('No sheet item mapped');
    if (!saved && list.length) flags.push('Suggested mapping — confirm');
    let target = null;
    if (pct != null && base != null) target = Math.max(0, Math.floor((base * pct) / 100 / unitsPer));
    if (base != null && base < 0) flags.push('Sheet quantity is negative');
    const change = target == null ? null : target - v.available;
    const changePct = target == null || v.available === 0 ? null : Math.round((Math.abs(change) / Math.abs(v.available)) * 100);
    const big = change != null && change !== 0 && (v.available === 0 ? target > 0 : changePct > st.maxChangePct);
    if (big) flags.push(`Change over ${st.maxChangePct}%`);
    const status = pct == null ? 'not-synced' : base == null ? 'no-source' : change === 0 ? 'in-sync' : 'needs-update';
    return { ...v, sources: list.join(', '), used, pct, unitsPer, base, target, change, changePct, big, flags, status, saved: Boolean(saved) };
  });
  // Warn when two Shopify items draw on the same sheet row: each would get its % of the same stock.
  const users = {};
  for (const r of rows) if (r.pct != null) for (const u of r.used) (users[normItem(u.item)] ||= []).push(r.sku || r.name);
  for (const r of rows) for (const u of r.used) { const others = (users[normItem(u.item)] || []).length - (r.pct != null ? 1 : 0); if (others > 0) r.flags.push(`"${u.item}" is also used by another Shopify item`); }
  // Auto-sync only pushes rows that need no judgment: a % set, a change to make, and no flags at all.
  for (const r of rows) r.auto = r.status === 'needs-update' && r.flags.length === 0;
  rows.sort((a, b) => (a.status === 'not-synced') - (b.status === 'not-synced') || a.name.localeCompare(b.name));
  return { settings: st, rows };
}

// A fingerprint of exactly what will change, so a push only goes ahead on the numbers the person reviewed.
export const planHash = (changes) => crypto.createHash('sha256').update(JSON.stringify(changes.map((c) => [c.inventoryItemId, c.from, c.to]).sort())).digest('hex').slice(0, 16);
