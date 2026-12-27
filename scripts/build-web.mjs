// scripts/build-web.mjs
// Assembles the native web bundle (dist/) from the current web-app source files.
// G1 keystone: this wraps the existing FitCoach web app so Capacitor can build an
// installable APK. Later gates replace this copy step with a real module bundle.
//
// The only transform applied: on the NATIVE platform the service worker is NOT
// registered (doc 06 — a SW cache must not shadow native asset updates). The PWA
// source at the repo root is left untouched, so the PWA keeps its SW.
import { readFileSync, writeFileSync, copyFileSync, mkdirSync, rmSync, existsSync, cpSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');

// Clean dist
if (existsSync(dist)) rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });

// 1) index.html with a native-only SW guard
let html = readFileSync(join(root, 'index.html'), 'utf8');
const marker = "if('serviceWorker' in navigator){";
if (!html.includes(marker)) {
  throw new Error('build-web: service-worker registration marker not found; aborting to avoid a silent bad bundle.');
}
// Skip SW registration when running inside the Capacitor native WebView.
html = html.replace(
  marker,
  "if(!(window.Capacitor&&window.Capacitor.isNativePlatform&&window.Capacitor.isNativePlatform())&&'serviceWorker' in navigator){"
);
writeFileSync(join(dist, 'index.html'), html);

// 2) Static assets the app references (NOT sw.js — native has no service worker).
for (const f of ['manifest.json', 'icon-192.png', 'icon-512.png', 'robots.txt']) {
  if (existsSync(join(root, f))) copyFileSync(join(root, f), join(dist, f));
}

// 3) ES modules used by index.html (bootstrap + domain/storage). Copy only .mjs.
cpSync(join(root, 'src'), join(dist, 'src'), {
  recursive: true,
  filter: (p) => !p.endsWith('.test.mjs') && !/[/\\]tests[/\\]/.test(p),
});

console.log('build-web: dist/ assembled (native bundle, SW disabled on native, src/ modules copied).');
