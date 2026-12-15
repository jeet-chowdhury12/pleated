#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
if (args.includes('--help') || args.length === 0) {
  console.log('Usage: node vaelon-saas-package/setup-client.mjs <client-slug> "<Brand Name>" [domain]');
  console.log('Example: node vaelon-saas-package/setup-client.mjs dhaka-loom "DHAKA LOOM" https://dhakaloom.com');
  process.exit(0);
}

const slug = String(args[0] || 'client-store').toLowerCase().replace(/[^a-z0-9-]/g, '-');
const brandName = String(args[1] || slug.toUpperCase()).trim();
const domain = String(args[2] || `https://${slug}.vercel.app`).trim().replace(/\/+$/, '');

const rootDir = process.cwd();
const outDir = path.join(rootDir, 'clients', slug);

const EXCLUDE = new Set([
  '.git', '.env', '.env.local', '.vercel', 'node_modules',
  'clients', 'vaelon-saas-package', 'video.mp4', 'IMG_3556.JPEG',
  'logo.JPEG', 'hero-banner.jpeg', 'git-upload.bat'
]);

function copyTemplate(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    if (EXCLUDE.has(entry.name)) continue;
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyTemplate(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

copyTemplate(rootDir, outDir);

// White-label replace brand references in HTML & JS files
const textExts = new Set(['.html', '.js', '.json', '.md', '.sql']);
function whiteLabelDir(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      whiteLabelDir(p);
    } else if (textExts.has(path.extname(entry.name).toLowerCase())) {
      let content = fs.readFileSync(p, 'utf8');
      content = content
        .replace(/https:\/\/www\.pleated\.store/g, domain)
        .replace(/https:\/\/pleated\.store/g, domain)
        .replace(/orders@pleated\.store/g, `orders@${new URL(domain).hostname}`)
        .replace(/\bPLEATED\b/g, brandName);
      fs.writeFileSync(p, content, 'utf8');
    }
  }
}

whiteLabelDir(outDir);
fs.copyFileSync(path.join(outDir, '.env.example'), path.join(outDir, '.env'));

console.log(`\nCreated Vaelon SaaS client package at: ${outDir}`);
console.log('Next steps:');
console.log(`1. Add client logo/hero media into ${outDir}`);
console.log(`2. Fill in ${path.join(outDir, '.env')} (Supabase, ZiniPay, Pathao, Resend, Telegram)`);
console.log(`3. Run ${path.join(outDir, 'supabase', 'schema.sql')} in the client's Supabase project`);
console.log(`4. Deploy ${outDir} to Vercel and import .env\n`);
