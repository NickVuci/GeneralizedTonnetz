// Browser smoke test: loads the app in headless Chromium, exercises every tab,
// places a chord, switches domain and theme, and fails on any console error.
// Run: npm run test:browser   (needs Playwright; skips cleanly without it)
// Set SHOTS=dir to save screenshots.

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const root = fileURLToPath(new URL('..', import.meta.url));
const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch {
  console.log('SKIP: playwright is not installed');
  process.exit(0);
}

const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' };
const server = createServer(async (req, res) => {
  try {
    const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^([/\\])+/, '');
    const file = join(root, path || 'index.html');
    if (!file.startsWith(root)) throw new Error('outside');
    const body = await readFile(file.endsWith('/') ? join(file, 'index.html') : file);
    res.writeHead(200, { 'content-type': types[extname(file)] || 'application/octet-stream' });
    res.end(body);
  } catch { res.writeHead(404); res.end(); }
}).listen(0);
const base = `http://127.0.0.1:${server.address().port}/`;
const shots = process.env.SHOTS;

const failures = [];
const check = (cond, msg) => { if (!cond) failures.push(msg); };

const browser = await chromium.launch();
try {
  for (const [name, opts] of [['desktop', { viewport: { width: 1280, height: 800 } }], ['phone', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }]]) {
    const page = await browser.newPage(opts);
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    page.on('console', m => { if (m.type() === 'error' && !/fonts\.(googleapis|gstatic)/.test(m.text())) errors.push(m.text()); });
    await page.goto(base, { waitUntil: 'load' });
    await page.waitForFunction(() => document.getElementById('statusLine').textContent.includes('12-EDO'));
    check((await page.textContent('#statusLine')).includes('↘ 3\\12'), `${name}: status line shows the derived axis`);
    if (shots) await page.screenshot({ path: `${shots}/${name}-start.png` });

    // place an Up triangle: click inside the triangle (0,0),(1,0),(0,1)
    if (name === 'phone') await page.click('#tab-chords');
    const box = await page.locator('#lattice').boundingBox();
    const sp = 72, cx = box.x + box.width / 2, cy = box.y + box.height / 2;
    if (name === 'phone') await page.click('#tab-chords'); // close the sheet again
    await page.mouse.click(cx + sp * 0.5, cy - sp * 0.29);
    const placed = await page.evaluate(() => JSON.parse(localStorage.getItem('nv:tonnetz:state') || '{}'));
    await page.waitForTimeout(400);
    const placed2 = await page.evaluate(() => JSON.parse(localStorage.getItem('nv:tonnetz:state') || '{}'));
    check((placed2.chords?.placements || placed.chords?.placements || []).length === 1, `${name}: clicking inside a triangle places one chord`);

    for (const tab of ['tuning', 'view', 'chords', 'scale', 'share']) {
      if (!(await page.isVisible(`#panel-${tab}`))) await page.click(`#tab-${tab}`);
      check(await page.isVisible(`#panel-${tab}`), `${name}: ${tab} panel opens`);
      if (shots && name === 'desktop') await page.screenshot({ path: `${shots}/${name}-${tab}.png` });
    }

    await page.click('#tab-tuning');
    if (!(await page.isVisible('#panel-tuning'))) await page.click('#tab-tuning');
    await page.click('[data-domain="ji"]');
    await page.waitForFunction(() => document.getElementById('statusLine').textContent.startsWith('Just intonation'));
    check((await page.inputValue('#axis0')) === '3/2', `${name}: switching to JI keeps 3/2`);
    await page.fill('#axis1', '7/4');
    await page.waitForTimeout(100);
    check((await page.textContent('#statusLine')).includes('7/4'), `${name}: typing an axis updates the lattice`);
    await page.fill('#axis1', 'nonsense');
    await page.waitForTimeout(100);
    check((await page.getAttribute('#axis1', 'aria-invalid')) === 'true', `${name}: a bad axis is flagged`);
    await page.fill('#axis1', '5/4');

    await page.click('#tab-scale');
    if (!(await page.isVisible('#panel-scale'))) await page.click('#tab-scale');
    await page.check('#commaEnabled');
    await page.waitForTimeout(300);
    check((await page.locator('#commaList li').count()) > 0, `${name}: the comma finder lists commas`);
    if (shots) await page.screenshot({ path: `${shots}/${name}-ji-commas.png` });

    // Temperament: meantone keeps 3/2 × 5/4; the tempering view lists 81/80
    await page.click('#tab-tuning');
    if (!(await page.isVisible('#panel-tuning'))) await page.click('#tab-tuning');
    await page.click('[data-domain="temperament"]');
    await page.waitForFunction(() => document.getElementById('statusLine').textContent.startsWith('Meantone'));
    check((await page.textContent('#temperamentReadout')).includes('81/80'), `${name}: the temperament readout names its comma`);
    await page.fill('#generatorInput', '700');
    await page.press('#generatorInput', 'Enter');
    await page.waitForTimeout(100);
    check((await page.textContent('#temperamentReadout')).includes('700.0000¢ (custom)'), `${name}: a custom generator applies`);
    await page.click('#generatorResetBtn');
    await page.click('#tab-scale');
    if (!(await page.isVisible('#panel-scale'))) await page.click('#tab-scale');
    check((await page.textContent('#commaEnabledLabel')) === 'Show vanishing commas', `${name}: the tempering view replaces the JI finder`);
    await page.waitForTimeout(300);
    check((await page.textContent('#commaList')).includes('81/80'), `${name}: meantone lists 81/80 as vanishing`);
    await page.selectOption('#scaleSourceSelect', 'mos');
    await page.waitForTimeout(150);
    check((await page.textContent('#scaleReadout')).startsWith('5L 2s'), `${name}: meantone MOS defaults to 5L 2s`);
    if (shots) await page.screenshot({ path: `${shots}/${name}-temperament.png` });
    await page.selectOption('#scaleSourceSelect', 'none');

    // 3D: tetrahedral layout, orbit by dragging, place an otonal tetrad on 1/1
    await page.click('#tab-view');
    if (!(await page.isVisible('#panel-view'))) await page.click('#tab-view');
    await page.click('[data-geometry="tetrahedral"]');
    await page.waitForFunction(() => document.getElementById('statusLine').textContent.includes('↑ '));
    check(await page.isVisible('#view3dGroup'), `${name}: 3D controls appear`);
    if (name === 'phone') await page.click('#tab-view');
    const yaw0 = await page.evaluate(() => JSON.parse(localStorage.getItem('nv:tonnetz:state')).view.yaw);
    const b3 = await page.locator('#lattice').boundingBox();
    await page.mouse.move(b3.x + b3.width * 0.3, b3.y + b3.height * 0.3);
    await page.mouse.down();
    await page.mouse.move(b3.x + b3.width * 0.3 + 80, b3.y + b3.height * 0.3, { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(400);
    const yaw1 = await page.evaluate(() => JSON.parse(localStorage.getItem('nv:tonnetz:state')).view.yaw);
    check(Math.abs(yaw1 - yaw0) > 10, `${name}: dragging turns the 3D lattice`);
    await page.click('#tab-chords');
    if (!(await page.isVisible('#panel-chords'))) await page.click('#tab-chords');
    await page.selectOption('#activeChordSelect', 'otonal');
    if (name === 'phone') await page.click('#tab-chords');
    await page.click('#resetViewBtn');
    await page.waitForTimeout(150);
    const b4 = await page.locator('#lattice').boundingBox();
    await page.mouse.click(b4.x + b4.width / 2, b4.y + b4.height / 2);
    await page.waitForTimeout(400);
    const pl = await page.evaluate(() => JSON.parse(localStorage.getItem('nv:tonnetz:state')).chords.placements);
    check(pl.some(p => p.typeId === 'otonal'), `${name}: a tetrad can be placed in 3D`);
    if (shots) await page.screenshot({ path: `${shots}/${name}-3d.png` });

    await page.click('#themeToggle');
    check((await page.getAttribute('html', 'data-theme')) === 'dark', `${name}: theme toggle switches to dark`);
    await page.waitForTimeout(100);
    if (shots) await page.screenshot({ path: `${shots}/${name}-dark.png` });

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    check(!overflow, `${name}: no horizontal scroll`);

    // an old Generalized Tonnetz link still opens
    const legacy = Buffer.from(JSON.stringify({ version: 7, edo: 19, axisRight: 11, axisUpRight: 6, axisDownRight: 5, overlayAnchors: { up: [{ q: 1, r: 1 }], down: [] } })).toString('base64');
    await page.goto(`${base}#${legacy}`, { waitUntil: 'load' });
    await page.waitForFunction(() => document.getElementById('statusLine').textContent.includes('19-EDO'));
    check((await page.textContent('#statusLine')).includes('11\\19'), `${name}: legacy link restores the axes`);

    check(errors.length === 0, `${name}: console errors: ${errors.join(' | ')}`);
    await page.close();
  }
} finally {
  await browser.close();
  server.close();
}

if (failures.length) {
  console.error(`FAIL\n- ${failures.join('\n- ')}`);
  process.exit(1);
}
console.log('PASS: browser smoke test');
