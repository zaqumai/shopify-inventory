import { appUrl, readState, clearStateCookie, makeSessionCookie, checkIdToken } from '../../lib/auth.js';

const page = (msg) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Inventory Sync</title>
<body style="font:15px system-ui,sans-serif;max-width:520px;margin:15vh auto;padding:0 16px;color:#1d221c"><h1 style="font-size:20px">Inventory Sync</h1><p>${msg}</p><p><a href="/api/auth/login">Try again</a></p></body>`;

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const url = new URL(req.url, 'https://x');
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  if (url.searchParams.get('error') || !code || !state || state !== readState(req)) {
    res.setHeader('Set-Cookie', clearStateCookie());
    res.status(400).send(page('Sign-in was cancelled or expired.'));
    return;
  }
  try {
    const r = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ code, client_id: process.env.GOOGLE_CLIENT_ID, client_secret: process.env.GOOGLE_CLIENT_SECRET, redirect_uri: `${appUrl(req)}/api/auth/callback`, grant_type: 'authorization_code' }),
    });
    const tok = await r.json();
    if (!r.ok) throw new Error('token_exchange_failed');
    const email = checkIdToken(tok.id_token);
    res.setHeader('Set-Cookie', [clearStateCookie(), makeSessionCookie(email)]);
    res.writeHead(302, { Location: '/' }).end();
  } catch (e) {
    res.setHeader('Set-Cookie', clearStateCookie());
    const msg = e.message === 'not_company_account' ? 'This dashboard is only for company Google accounts. Sign in with your company email.' : 'Sign-in failed. Please try again.';
    res.status(403).send(page(msg));
  }
}
