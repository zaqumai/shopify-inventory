import { readSheet } from './sheet.js';
import { location, variants } from './shopify.js';
import { get, storeReady } from './store.js';
import { buildPlan } from './plan.js';

export async function loadState() {
  const [sheet, loc, settings] = await Promise.all([readSheet(), location(), storeReady() ? get('inv:settings') : Promise.resolve(null)]);
  const vs = await variants(loc.id);
  return { sheet, location: loc, ...buildPlan({ sheet, variants: vs, settings }) };
}
