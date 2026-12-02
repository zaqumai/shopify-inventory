import { appUrl, randomState, makeStateCookie, allowedDomains } from '../../lib/auth.js';

export default function handler(req, res) {
  if (!process.env.GOOGLE_CLIENT_ID || !allowedDomains().length) { res.status(500).send('Sign-in is not configured yet (GOOGLE_CLIENT_ID / ALLOWED_DOMAINS).'); return; }
  const state = randomState();
  const q = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID,
    redirect_uri: `${appUrl(req)}/api/auth/callback`,
    response_type: 'code',
    scope: 'openid email profile',
    state,
    prompt: 'select_account',
    hd: allowedDomains()[0],
  });
  res.setHeader('Set-Cookie', makeStateCookie(state));
  res.setHeader('Cache-Control', 'no-store');
  res.writeHead(302, { Location: `https://accounts.google.com/o/oauth2/v2/auth?${q}` }).end();
}
