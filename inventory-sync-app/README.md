# Inventory Sync

Sets Shopify's **available** inventory on the retail store from the **2026 Chike/NLN Inventory** Google Sheet, using a percentage per product. Nothing changes in Shopify until an editor reviews the numbers and presses **Push**.

## How it works

1. The app reads the **Inventory Sheet** tab (read-only) and Shopify's current available stock at **CHIKE WAREHOUSE**.
2. For each Shopify product variant: **Target = (sheet qty of its sheet item(s)) × % ÷ units per item**, rounded down, never below 0.
   - **Sheet item(s):** which sheet rows feed this Shopify item, comma-separated (for example `COFF-VA-BAG, COFF-VA-BAG-12CT, COFF-VA-BAG - 4CT` to count loose and cased bags). The app suggests a match; editors confirm or change it.
   - **Sheet column:** one setting for everything: NET INVENTORY (default), AVAILABLE Stock, TOTAL ON HAND, DTC or Main.
   - **Units per item:** use when one Shopify item is several sheet units (for example a 10-packet item counted in single packets → 10).
   - Items with **no %** are never touched.
3. Editors tick the rows to update, review the before → after list, and push.
4. Every push and settings change is logged in History (who, when, what).

## Auto-sync (optional, off by default)

- Editors turn it on in the settings card and pick an hour (Central time). Saving never pushes right away: if the hour has already passed today, the first run is tomorrow.
- Each day it pushes only the rows in **Auto-sync will push**: a % set, a change to make, and **no flags** (so nothing over the change limit, no negative or missing sheet rows, no shared rows).
- Flagged rows are listed in History as "held for review" and wait for a normal Review & push.
- If the sheet is older than the stale limit, the whole day is skipped and logged.
- If Shopify errors and nothing went through, it retries at the next hourly check.

## Undo last push

- **Undo** next to "Last push" reverses the most recent push (manual or auto), after a preview.
- It reverses each change and **keeps anything sold since**. Example: pushed 100 → 150, 5 sold (now 145) → undo sets 95. Never below 0.
- Only the latest push can be undone, once. A newer push becomes the new "last push". Undo is refused if Shopify changed between the preview and the click.

## Safety

- Company Google accounts only. Only people in `EDITOR_EMAILS` can change settings or push; everyone else can view.
- The push re-reads the sheet and Shopify and refuses if any number changed since the review.
- Each item only changes if Shopify still shows the quantity that was reviewed (Shopify compare-and-swap), so an order placed in between is never overwritten. Pushes use an idempotency key, so a retry can't apply twice.
- One push at a time. Flags for: changes over the set %, negative sheet rows, sheet rows used by two Shopify items, missing or suggested mappings, an out-of-date sheet.

Setup: **SETUP.md**.
