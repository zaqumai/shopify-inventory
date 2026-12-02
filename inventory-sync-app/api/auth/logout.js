import { clearSessionCookie } from '../../lib/auth.js';

export default function handler(req, res) {
  res.setHeader('Set-Cookie', clearSessionCookie());
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).send('<!doctype html><meta charset="utf-8"><title>Signed out</title><body style="font:15px system-ui,sans-serif;max-width:520px;margin:15vh auto;padding:0 16px">You are signed out of the Inventory Sync. <a href="/">Sign in again</a></body>');
}
