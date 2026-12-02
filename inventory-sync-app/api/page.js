import fs from 'node:fs';
import path from 'node:path';
import { getSession } from '../lib/auth.js';

let html = null;
export default function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  if (!getSession(req)) { res.writeHead(302, { Location: '/api/auth/login' }).end(); return; }
  if (!html) html = fs.readFileSync(path.join(process.cwd(), 'app', 'index.html'), 'utf8');
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  res.status(200).send(html);
}
