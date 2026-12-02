// Small key-value store on Upstash Redis (Vercel Marketplace). Optional: without it, the app serves the seed history only.
const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '';
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '';
export const storeReady = () => Boolean(URL_ && TOKEN);

async function cmd(args) {
  if (!storeReady()) throw new Error('Redis store is not connected');
  const r = await fetch(URL_, { method: 'POST', headers: { Authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' }, body: JSON.stringify(args) });
  const j = await r.json();
  if (!r.ok || j.error) throw new Error(`Redis: ${j.error || r.status}`);
  return j.result;
}
export async function hset(key, field, value) { return cmd(['HSET', key, field, JSON.stringify(value)]); }
export async function hgetall(key) {
  if (!storeReady()) return {};
  const arr = await cmd(['HGETALL', key]) || [];
  const out = {};
  for (let i = 0; i + 1 < arr.length; i += 2) { try { out[arr[i]] = JSON.parse(arr[i + 1]); } catch { /* skip bad entry */ } }
  return out;
}
export async function get(key) {
  if (!storeReady()) throw new Error('Redis store is not connected');
  const r = await cmd(['GET', key]);
  return r == null ? null : JSON.parse(r);
}
export async function set(key, value) { return cmd(['SET', key, JSON.stringify(value)]); }
export async function lpush(key, value, keep = 200) { await cmd(['LPUSH', key, JSON.stringify(value)]); return cmd(['LTRIM', key, 0, keep - 1]); }
export async function lrange(key, n = 50) { const arr = (await cmd(['LRANGE', key, 0, n - 1])) || []; return arr.map((x) => { try { return JSON.parse(x); } catch { return null; } }).filter(Boolean); }
// Simple lock so two pushes can't run at once.
export async function lock(key, seconds = 120) { return (await cmd(['SET', key, '1', 'NX', 'EX', seconds])) === 'OK'; }
export async function unlock(key) { return cmd(['DEL', key]); }
