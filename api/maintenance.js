import fs from 'node:fs';
import path from 'node:path';

export default function handler(req, res) {
  res.statusCode = 503;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Retry-After', '3600');
  res.setHeader('Cache-Control', 'no-store, max-age=0');

  try {
    const html = fs.readFileSync(path.join(process.cwd(), 'maintenance.html'), 'utf8');
    return res.end(html);
  } catch (e) {
    return res.end('<h1>503 Service Unavailable</h1><p>Website is under maintenance.</p>');
  }
}
