// Theme system verification against the repo root (no build needed).
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = '/home/user/FitCoach';
const MIME = { '.html':'text/html', '.js':'text/javascript', '.mjs':'text/javascript', '.json':'application/json', '.css':'text/css', '.png':'image/png', '.svg':'image/svg+xml', '.webmanifest':'application/manifest+json' };

const server = http.createServer((req,res)=>{
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p === '/') p = '/index.html';
  const fp = path.join(ROOT, p);
  if (!fp.startsWith(ROOT) || !fs.existsSync(fp)) { res.writeHead(404); return res.end('nf'); }
  res.writeHead(200, { 'content-type': MIME[path.extname(fp)] || 'application/octet-stream' });
  fs.createReadStream(fp).pipe(res);
});

const checks = [];
function check(name, cond){ checks.push([name, !!cond]); }

(async()=>{
  await new Promise(r=>server.listen(0,r));
  const port = server.address().port;
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto(`http://localhost:${port}/index.html`, { waitUntil:'load' });
  await page.waitForFunction(()=>window.fc2 && window.fc2.ready===true, { timeout:15000 });
  await page.waitForTimeout(1200); // let any post-ready screen transition settle

  // default = dark (no stored pref)
  const darkAttr = await page.evaluate(()=>document.documentElement.getAttribute('data-theme'));
  const darkBg = await page.evaluate(()=>getComputedStyle(document.body).backgroundColor);
  check('default theme attr is dark', darkAttr==='dark');
  check('dark body bg is graphite rgb(20,25,23)', darkBg==='rgb(20, 25, 23)');

  // switch to light
  await page.evaluate(()=>setThemePreference('light'));
  const lightAttr = await page.evaluate(()=>document.documentElement.getAttribute('data-theme'));
  const lightBg = await page.evaluate(()=>getComputedStyle(document.body).backgroundColor);
  const lightText = await page.evaluate(()=>getComputedStyle(document.body).color);
  const stored = await page.evaluate(()=>localStorage.getItem('fc_theme'));
  const metaColor = await page.evaluate(()=>document.querySelector('meta[name="theme-color"]').getAttribute('content'));
  check('light theme attr applied', lightAttr==='light');
  check('light body bg is soft (rgb(242,244,239))', lightBg==='rgb(242, 244, 239)');
  check('light text is dark ink (rgb(25,37,30))', lightText==='rgb(25, 37, 30)');
  check('pref persisted to localStorage', stored==='light');
  check('meta theme-color updated to light bg', metaColor==='#F2F4EF');

  // alias tokens follow theme (card should be white in light)
  const cardLight = await page.evaluate(()=>{ const d=document.createElement('div'); d.style.background='var(--card)'; document.body.appendChild(d); const c=getComputedStyle(d).backgroundColor; d.remove(); return c; });
  check('--card alias resolves to light surface (white)', cardLight==='rgb(255, 255, 255)');

  // reload persists light before paint (no flash): attr must be light immediately
  await page.reload({ waitUntil:'load' });
  const afterReload = await page.evaluate(()=>document.documentElement.getAttribute('data-theme'));
  check('light persists across reload (pre-paint)', afterReload==='light');

  // back to dark, verify token flips back
  await page.evaluate(()=>setThemePreference('dark'));
  const backBg = await page.evaluate(()=>getComputedStyle(document.body).backgroundColor);
  check('switching back to dark restores graphite', backBg==='rgb(20, 25, 23)');

  // media surface is the neutral warm gray in BOTH themes
  const mediaDark = await page.evaluate(()=>{ const d=document.createElement('div'); d.style.background='var(--media-bg)'; document.body.appendChild(d); const c=getComputedStyle(d).backgroundColor; d.remove(); return c; });
  check('--media-bg neutral in dark (rgb(232,234,228))', mediaDark==='rgb(232, 234, 228)');

  await browser.close();
  server.close();

  let pass=0; for(const [n,ok] of checks){ console.log((ok?'ok  ':'FAIL')+' - '+n); if(ok)pass++; }
  console.log(`\n${pass}/${checks.length} theme checks passed`);
  process.exit(pass===checks.length?0:1);
})().catch(e=>{ console.error(e); process.exit(1); });
