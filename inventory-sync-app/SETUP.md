# Inventory Sync: setup guide for IT

About 45 minutes. Put every value below in Vercel → Project → Settings → Environment Variables (**Production**), then redeploy. `.env.example` lists them all.

## 1. Vercel project
1. In the company Vercel Pro team: **Add New → Project**, framework preset **Other**, no build command. Deploy this folder (private GitHub repo import, or `vercel link` then `vercel deploy --prod`).
2. Add a domain if wanted (for example `inventory.ilikechike.com`).
3. **Deployment Protection:** turn Vercel Authentication **off for Production** (the app has its own company sign-in). Keep it on for Previews.
- `APP_URL` = the production address, no trailing slash.

## 2. Google sign-in
Same steps as the Shopify Hub (you can reuse that Google Cloud project, but create a **new OAuth client**):
1. OAuth consent screen: **Internal**. Scopes: `openid`, `email`, `profile`.
2. Credentials → OAuth client ID → **Web application**, redirect URI `APP_URL/api/auth/callback`.
- `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `ALLOWED_DOMAINS=ilikechike.com`, `SESSION_SECRET` (`openssl rand -hex 32`).
- `EDITOR_EMAILS`: comma-separated list of who may change percentages and push (for example `zach@ilikechike.com`). Everyone else in the domain can view.

## 3. Read access to the inventory sheet
1. Google Cloud (same project) → **APIs & Services → Enable APIs → Google Sheets API**.
2. **IAM & Admin → Service accounts → Create** ("inventory-sync-reader"). No roles needed. **Keys → Add key → JSON**, download it.
3. In Google Sheets, open **2026 Chike/NLN Inventory** → **Share** → add the service account's email (ends in `iam.gserviceaccount.com`) as **Viewer**. (Workspace admins may need to allow sharing with service accounts.)
- `GOOGLE_SERVICE_ACCOUNT_JSON` = the whole JSON file contents as one value.
- `INVENTORY_SHEET_ID=1_s3BOTDUXjUDixckQOM6feQFE_UIvDIwHjfwgQ4XLyc`, `INVENTORY_SHEET_TAB=Inventory Sheet`.
- The app reads the tab's header row by name (Item, DTC, Main, AVAILABLE Stock, NET INVENTORY, TOTAL ON HAND). Renaming those headers will stop it with a clear error; adding columns or rows is fine.

## 4. Shopify (retail store)
1. Shopify admin for **ilikechike.myshopify.com** → Settings → Apps → Develop apps (or the Dev Dashboard) → create "Inventory Sync".
2. Admin API scopes: `read_products`, `read_inventory`, `write_inventory`, `read_locations`. Nothing else.
3. Install and copy the **Admin API access token**.
- `SHOPIFY_STORE_DOMAIN=ilikechike.myshopify.com`, `SHOPIFY_ADMIN_TOKEN`, `SHOPIFY_API_VERSION=2026-10` (2026-04 or newer is required for the safe-update fields), `SHOPIFY_LOCATION_NAME=CHIKE WAREHOUSE`.

## 5. Storage for settings and history
Vercel project → **Storage → Upstash for Redis** → connect for Production. This adds `KV_REST_API_URL` and `KV_REST_API_TOKEN`. The app won't push without it, so every push is logged.

## 6. Auto-sync schedule
1. Add `CRON_SECRET` (`openssl rand -hex 32`) and `TIMEZONE=America/Chicago`. Vercel sends the secret with every cron call; the app refuses calls without it.
2. `vercel.json` already registers the cron (`/api/cron`, every hour at :07). Check it under Project → Settings → **Cron Jobs** after deploying. Hourly crons need the **Pro** plan (Hobby only allows daily).
3. Auto-sync stays **off** until an editor turns it on in the app.

## 7. Redeploy and test
1. Redeploy. Open `APP_URL` with a company account: the status bar should show the sheet's "as of" date and CHIKE WAREHOUSE.
2. A personal Gmail should be refused. A non-editor company account should see the table with no inputs or Push button.
3. First push: set a % on **one** item, review, push, and check that item in Shopify admin → Products → Inventory (the adjustment shows reason "Correction" and reference `chike-inventory-sync`).
4. Press **Undo** next to "Last push", check the preview, undo, and confirm the item is back in Shopify.
5. Auto-sync: turn it on with only one or two items that have a %, set the hour to the next hour (for example 2 PM if it's 1:30 PM), save, and check History after the :07 cron call.

## Security summary
- All pages and data need a signed, HttpOnly session from Google with a verified company address. Editors are an explicit list.
- Keys stay in Vercel's server-side environment; the sheet is read with view-only access.
- Shopify changes: only `available` at one location, only for items with a %, only after review (or, with auto-sync on, only unflagged changes inside the limit), only if Shopify still shows the reviewed quantity, one push at a time, every push logged.
