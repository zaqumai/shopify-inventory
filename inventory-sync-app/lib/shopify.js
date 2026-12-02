// Shopify Admin API: read variants and their available stock at one location, and set available stock.
const ver = () => process.env.SHOPIFY_API_VERSION || '2026-10';
async function gql(query, variables) {
  const shop = process.env.SHOPIFY_STORE_DOMAIN, token = process.env.SHOPIFY_ADMIN_TOKEN;
  if (!shop || !token) throw new Error('Shopify is not configured (SHOPIFY_STORE_DOMAIN / SHOPIFY_ADMIN_TOKEN)');
  const r = await fetch(`https://${shop}/admin/api/${ver()}/graphql.json`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'X-Shopify-Access-Token': token }, body: JSON.stringify({ query, variables }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.errors) throw new Error(`Shopify ${r.status}: ${JSON.stringify(j.errors || j).slice(0, 400)}`);
  return j.data;
}

export async function location() {
  const want = process.env.SHOPIFY_LOCATION_NAME || 'CHIKE WAREHOUSE';
  const d = await gql('{ locations(first: 50) { nodes { id name isActive } } }');
  const loc = d.locations.nodes.find((l) => l.name === want && l.isActive);
  if (!loc) throw new Error(`Location "${want}" not found in Shopify`);
  return loc;
}

// Every tracked variant of an active product, with available / on hand / committed at the location.
export async function variants(locationId) {
  const out = [];
  let after = null;
  for (let page = 0; page < 20; page++) {
    const d = await gql(`query($after: String, $loc: ID!) { productVariants(first: 100, after: $after, query: "product_status:active") {
      pageInfo { hasNextPage endCursor }
      nodes { sku displayName product { title } inventoryItem { id tracked inventoryLevel(locationId: $loc) { quantities(names: ["available", "on_hand", "committed"]) { name quantity } } } } } }`, { after, loc: locationId });
    for (const v of d.productVariants.nodes) {
      if (!v.inventoryItem?.tracked || !v.inventoryItem.inventoryLevel) continue;
      const q = Object.fromEntries(v.inventoryItem.inventoryLevel.quantities.map((x) => [x.name, x.quantity]));
      out.push({ inventoryItemId: v.inventoryItem.id, sku: v.sku || '', name: v.displayName, available: q.available ?? 0, onHand: q.on_hand ?? 0, committed: q.committed ?? 0 });
    }
    if (!d.productVariants.pageInfo.hasNextPage) break;
    after = d.productVariants.pageInfo.endCursor;
  }
  return out;
}

// Sets "available" for many items. Each only changes if Shopify still shows changeFromQuantity, so a sale that
// happened after the preview is never overwritten. The idempotency key stops a retried request from applying twice.
export async function setAvailable({ locationId, changes, key, referenceUri }) {
  const d = await gql(`mutation($input: InventorySetQuantitiesInput!) { inventorySetQuantities(input: $input) @idempotent(key: "${key.replace(/[^\w-]/g, '')}") {
      inventoryAdjustmentGroup { id } userErrors { code field message } } }`, {
    input: { name: 'available', reason: 'correction', referenceDocumentUri: referenceUri,
      quantities: changes.map((c) => ({ inventoryItemId: c.inventoryItemId, locationId, quantity: c.to, changeFromQuantity: c.from })) },
  });
  return d.inventorySetQuantities;
}

// Current available stock for specific items at the location: { inventoryItemId: available }. Missing items are left out.
export async function levels(ids, locationId) {
  const out = {};
  for (let i = 0; i < ids.length; i += 100) {
    const d = await gql(`query($ids: [ID!]!, $loc: ID!) { nodes(ids: $ids) { ... on InventoryItem { id inventoryLevel(locationId: $loc) { quantities(names: ["available"]) { name quantity } } } } }`, { ids: ids.slice(i, i + 100), loc: locationId });
    for (const n of d.nodes || []) if (n?.id && n.inventoryLevel) out[n.id] = n.inventoryLevel.quantities.find((q) => q.name === 'available')?.quantity ?? 0;
  }
  return out;
}
