// Injecte dans dist/sw.js la liste des fichiers produits par Vite et un identifiant de build.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const dist = path.resolve('dist');
const swFile = path.join(dist, 'sw.js');
if (!fs.existsSync(swFile)) {
  console.error('dist/sw.js absent : lancer vite build avant.');
  process.exit(1);
}

const assets = ['/', '/index.html', '/manifest.webmanifest', '/favicon.svg', '/icon-192.png', '/icon-512.png'];
const assetsDir = path.join(dist, 'assets');
if (fs.existsSync(assetsDir)) {
  for (const f of fs.readdirSync(assetsDir)) assets.push(`/assets/${f}`);
}

const buildId = crypto
  .createHash('sha256')
  .update(assets.join('|') + fs.readFileSync(path.join(dist, 'index.html')))
  .digest('hex')
  .slice(0, 12);

const src = fs
  .readFileSync(swFile, 'utf-8')
  .replace('__SHELL_ASSETS__', JSON.stringify(assets, null, 2))
  .replace('__BUILD_ID__', buildId);

fs.writeFileSync(swFile, src);
console.log(`sw.js : build ${buildId}, ${assets.length} fichiers précachés`);
