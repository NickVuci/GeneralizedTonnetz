// Browser smoke test: loads the app in headless Chromium at desktop and phone
// sizes, walks the main workflow (tuning, chords, scale, commas, temperament,
// 3D, export menu, theme, old links) and fails on any console error.
// Run: npm run test:browser   (needs Playwright; skips cleanly without it)
// Set SHOTS=dir to save screenshots.

import { createServer } from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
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

const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const server = createServer(async (req, res) => {
  try {
    const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^([/\\])+/, '');
    const file = join(root, path || 'index.html');
    if (!file.startsWith(root)) throw new Error('outside');
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': types[extname(file)] || 'application/octet-stream' });
    res.end(body);
  } catch { res.writeHead(404); res.end(); }
}).listen(0);
const base = `http://127.0.0.1:${server.address().port}/`;
const shots = process.env.SHOTS;

const failures = [];
const check = (cond, msg) => { if (!cond) failures.push(msg); };
const stored = page => page.evaluate(() => JSON.parse(localStorage.getItem('nv:tonnetz:state') || '{}'));

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
try {
  for (const [name, opts] of [['desktop', { viewport: { width: 1280, height: 800 } }], ['phone', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }]]) {
    const page = await browser.newPage(opts);
    const errors = [];
    page.on('pageerror', e => errors.push(String(e) + ' @ ' + (e.stack || '').split('\n').slice(1, 4).join(' | ')));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    const tab = async id => { if (await page.getAttribute(`#${id}Tab`, 'aria-selected') !== 'true') await page.click(`#${id}Tab`); };
    const TAB_OF = { tuningPop: 'tuning', soundPop: 'playback', notesPop: 'view', cameraPop: 'view', commasPop: 'view', savePop: 'file', savedPop: 'file', exportPop: 'file' };
    const open = async id => {
      if (await page.isVisible(`#${id}`)) return;
      if (TAB_OF[id]) await tab(TAB_OF[id]);
      await page.locator(`[data-pop="${id}"]:visible`).click();
    };
    const close = async () => { await page.keyboard.press('Escape'); };
    const choose = async (toggle, option) => {
      await page.click('#' + toggle);
      await page.click(option);
      check(await page.getAttribute('#' + toggle, 'aria-expanded') === 'false', `${name}: ${toggle} collapses after choosing ${option}`);
    };
    const shape = id => choose('chordToggle', `#chordMenu [data-tool="${id}"]`);
    const download = async btn => {
      const [file] = await Promise.all([page.waitForEvent('download', { timeout: 10000 }), page.click('#' + btn + 'Btn')]);
      return readFile(await file.path());
    };
    const viewExport = async label => {
      await page.mouse.move(0, 0);
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(300);
      const snapshot = await page.locator('#lattice').evaluate(c => ({
        width: c.clientWidth, height: c.clientHeight, pixels: c.toDataURL().split(',')[1],
      }));
      await open('exportPop');
      check(await page.isHidden('#customOutput'), name + ' defaults to current view');
      const png = await download('png');
      const matches = await page.evaluate(async ([before, after]) => {
        async function pixels(data) {
          const image = await createImageBitmap(await (await fetch('data:image/png;base64,' + data)).blob());
          const c = document.createElement('canvas');
          c.width = image.width;
          c.height = image.height;
          const ctx = c.getContext('2d');
          ctx.drawImage(image, 0, 0);
          return ctx.getImageData(0, 0, c.width, c.height);
        }
        const a = await pixels(before), b = await pixels(after);
        return a.width === b.width && a.height === b.height && a.data.every((v, i) => v === b.data[i]);
      }, [snapshot.pixels, png.toString('base64')]);
      check(matches, name + ' ' + label + ' PNG matches every lattice pixel');
      const svg = (await download('svg')).toString();
      check(svg.includes('viewBox="0 0 ' + snapshot.width + ' ' + snapshot.height + '"') &&
        svg.includes('<circle ') && svg.includes('data:font/woff2') && !svg.includes('<image '),
        name + ' ' + label + ' SVG keeps viewport, vector shapes and labels');
      const valid = await page.evaluate(text => {
        const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
        const theme = getComputedStyle(document.documentElement).getPropertyValue('--surface-sunk').trim();
        return !doc.querySelector('parsererror') && doc.querySelector('rect')?.getAttribute('fill') === theme;
      }, svg);
      check(valid, name + ' ' + label + ' standalone SVG uses the current theme');
      const pdf = await download('pdf');
      const pageSize = /\/MediaBox\s*\[\s*0\.?0*\s+0\.?0*\s+([\d.]+)\s+([\d.]+)/.exec(pdf.toString('latin1'));
      check(pageSize && Math.abs(pageSize[1] - snapshot.width * 0.75) < 0.01 &&
        Math.abs(pageSize[2] - snapshot.height * 0.75) < 0.01, name + ' ' + label + ' PDF matches canvas proportions');
      if (shots) {
        await writeFile(shots + '/' + name + '-' + label + '.pdf', pdf);
        await writeFile(shots + '/' + name + '-' + label + '.svg', svg);
        await writeFile(shots + '/' + name + '-' + label + '.png', png);
      }
    };
    const centre = async () => {
      const b = await page.locator('#lattice').boundingBox();
      return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    };

    await page.goto(base, { waitUntil: 'load' });
    await page.waitForFunction(() => document.getElementById('axis0').value === '7\\12');
    check(await page.inputValue('#axis1') === '4\\12' && await page.textContent('#derivedMain') === '3\\12',
      `${name}: all axes show ED steps`);
    check(await page.isVisible('#derivedChip') && await page.textContent('#axis0Val') === '≈ 3/2'
      && await page.textContent('#axis1Val') === '≈ 5/4' && await page.textContent('#derivedVal') === '≈ 6/5',
      `${name}: the fifth, major third and derived minor third show their 5-limit references`);
    await page.selectOption('#axis1Ref', '16/13');
    await page.selectOption('#derivedRef', '7/6');
    check(await page.textContent('#axis1Val') === '≈ 16/13' && await page.inputValue('#axis1') === '4\\12'
      && await page.textContent('#derivedVal') === '≈ 7/6' && await page.textContent('#derivedMain') === '3\\12',
      name + ' independent JI choices leave the tempered axes intact');
    await page.waitForTimeout(350);
    await page.reload();
    await page.waitForSelector('#axis1Ref');
    check(await page.inputValue('#axis1Ref') === '16/13', name + ' restores the saved JI reference');
    if (shots) await page.screenshot({ path: shots + '/' + name + '-references.png' });
    await page.selectOption('#axis1Ref', '');
    await page.selectOption('#derivedRef', '');
    check(await page.textContent('#axis1Val') === '≈ 5/4', name + ' restores the automatic reference');
    check(await page.isHidden('#fadeToggle'), name + ' hides depth fade in 2D');
    check(await page.isHidden('#readout'), `${name}: no readout until a note is hovered or chosen`);
    check(await page.evaluate(() => { const d = document.getElementById('dock'); return d.scrollWidth <= d.clientWidth + 1; }), `${name}: the dock fits without scrolling`);
    const dockMetrics = () => page.evaluate(() => {
      const d = document.getElementById('dock');
      const buttons = [...d.querySelectorAll('.dock-choice')];
      return { fits: d.scrollWidth <= d.clientWidth + 1, widths: buttons.map(b => b.getBoundingClientRect().width),
        layout: buttons.every(b => {
          const label = b.querySelector('.dock-label').getBoundingClientRect();
          const selection = b.querySelector('.dock-selection').getBoundingClientRect();
          return selection.top >= label.bottom && label.left === selection.left
            && b.querySelector('.dock-icon').getBoundingClientRect().width > 0
            && b.getBoundingClientRect().height >= 44;
        }) };
    });
    const defaultDock = await dockMetrics();
    check(defaultDock.layout && await page.textContent('#scaleToggle .dock-label') === 'Scale'
      && await page.textContent('#chordToggle .dock-label') === 'Chord'
      && await page.textContent('#scaleToggleName') === 'Off'
      && await page.textContent('#chordToggleName') === 'Any', name + ' two-line buttons retain permanent labels and default selections');
    if (name === 'phone') {
      await page.setViewportSize({ width: 320, height: 700 });
      const narrow = await dockMetrics();
      check(narrow.fits && narrow.layout, name + ' 320px keeps both labels, icons and buttons on a single row');
      await page.setViewportSize(opts.viewport);
    }
    check(await page.isHidden('#layoutMenu') && (await page.getAttribute('#layoutToggle', 'aria-label')) === 'Lattice: Tonnetz',
      `${name}: the lattice button shows the current type and starts collapsed`);
    await page.click('#layoutToggle');
    check(await page.isVisible('#layoutMenu') && await page.locator('#layoutMenu [role="radio"]').count() === 4
      && await page.getAttribute('#layoutMenu [data-geometry="triangular"]', 'aria-checked') === 'true',
      `${name}: the lattice button extends to show all four types with the current one checked`);
    await close();
    check(await page.isHidden('#layoutMenu'), `${name}: Escape collapses the lattice flyout`);
    if (name === 'desktop') check(await page.evaluate(() => document.activeElement?.id) === 'layoutToggle', `${name}: Escape returns focus to the lattice button`);
    if (shots) await page.screenshot({ path: `${shots}/${name}-start.png` });

    // The tabs share one row: only the chosen one shows, and the lattice stays where it is.
    const stageTop = () => page.evaluate(() => document.getElementById('stage').getBoundingClientRect().top);
    const topBefore = await stageTop();
    for (const id of ['playback', 'view', 'file', 'tuning']) {
      await tab(id);
      check(await page.locator('.band.is-open').count() === 1 && await page.isVisible(`#${id}Band`)
        && await page.evaluate(b => getComputedStyle(document.getElementById(b)).visibility, id === 'file' ? 'viewBand' : 'fileBand') === 'hidden',
      `${name}: the ${id} tab shows only its own row`);
      check(await stageTop() === topBefore, `${name}: the lattice stays put on the ${id} tab`);
      check(await page.evaluate(b => { const r = document.getElementById(b); return r.scrollWidth <= r.clientWidth + 1; }, `${id}Band`), `${name}: the ${id} row fits`);
    }
    await page.focus('#tuningTab');
    await page.keyboard.press('ArrowRight');
    check(await page.evaluate(() => document.activeElement.id) === 'playbackTab' && await page.isVisible('#seqPreview'), `${name}: arrow keys move between tabs`);
    // Pressing the open tab closes the row; any tab opens it again.
    const latticeHeight = () => page.evaluate(() => document.getElementById('lattice').clientHeight);
    const heightBefore = await latticeHeight();
    await page.click('#playbackTab');
    check(await page.isHidden('#playbackBand') && await page.isHidden('#tuningBand') && await page.locator('#tabs [aria-selected="true"]').count() === 0,
      `${name}: pressing the open tab closes it`);
    check(await stageTop() < topBefore - 40 && await latticeHeight() === heightBefore + topBefore - await stageTop(), `${name}: the lattice takes the space of a closed row`);
    check(await page.locator('#tabs [tabindex="0"]').count() === 1, `${name}: the closed tabs can still be reached from the keyboard`);
    await page.click('#viewTab');
    check(await page.isVisible('#viewBand') && await stageTop() === topBefore, `${name}: another tab opens the row again`);
    await page.click('[data-pop="notesPop"]');
    await page.click('#viewTab');
    check(await page.isHidden('#notesPop') && await page.isHidden('#viewBand'), `${name}: closing a tab closes its sheet too`);
    await open('soundPop');
    await page.click('[data-timbre="organ"]');
    await page.waitForTimeout(350);
    check((await stored(page)).audio.timbre === 'organ' && await page.getAttribute('[data-timbre="organ"]', 'aria-checked') === 'true', `${name}: the Sound sheet sets the timbre`);
    await page.click('[data-timbre="mellow"]');
    check(await page.evaluate(() => { const r = document.querySelector('.cell-row'); return r.scrollWidth <= r.clientWidth + 1; }), `${name}: the Sound sheet fits`);
    await close();
    await tab('view');
    await page.click('#edgesInput');
    await page.waitForTimeout(350);
    check((await stored(page)).view.showEdges === false && await page.getAttribute('#edgesInput', 'aria-checked') === 'false', `${name}: a switch on the View tab changes its setting`);
    await page.click('#edgesInput');
    await tab('tuning');

    await page.locator('[data-pop="helpPop"]:visible').click();
    check(await page.isVisible('#helpPop'), name + ' opens help');
    check(await page.locator('#helpPop [data-keys]:visible').count() === 0 === (name === 'phone'), name + ' lists keyboard shortcuts only where there are keys');
    await close();
    check(await page.isHidden('#helpPop'), name + ' closes help');

    // With "Any", clicking a note plays it; clicking inside a triangle adds a chord to the progression
    const stepCount = async () => (await stored(page)).progression?.steps?.length || 0;
    const c = await centre();
    check(await page.isHidden("#progression") && !(await page.textContent("#seqList")).trim(), name + " starts without a track or hint");
    check(await page.isHidden('#seqPreview'), `${name}: playback lives in its own tab`);
    await page.mouse.click(c.x, c.y);
    await page.waitForTimeout(300);
    check(await stepCount() === 0, `${name}: clicking a note does not place a chord`);
    check(await page.isVisible('#readout'), `${name}: clicking a note shows its readout`);
    if (name === 'desktop') {
      await page.mouse.move(c.x + 36, c.y - 21);
      await page.waitForTimeout(200);
      check((await page.textContent('#readout')).startsWith('Up · 0 7 4'), `${name}: hovering a triangle previews the chord`);
    }
    await page.mouse.click(c.x + 72 * 0.5, c.y - 72 * 0.29);
    await page.waitForTimeout(400);
    check(await stepCount() === 1, `${name}: clicking inside a triangle adds a step`);
    check((await page.textContent('#chordMenu')).includes('Up×1'), `${name}: the shape list counts the placed chord`);
    check(await page.locator('#seqList .chip').count() === 1, `${name}: the step appears on the track`);
    const strip = await page.locator('#progression').boundingBox();
    const dock = await page.locator('#dock').boundingBox();
    check(strip.height <= 48 && dock.y + dock.height <= strip.y, name + ' keeps chords in a compact row below the dock');
    check(await page.locator('#progression button:visible:not(.chip)').count() === 0, name + ' shows only chord chips');

    // Undo and redo
    await page.click('#undoBtn');
    await page.waitForTimeout(300);
    check(await stepCount() === 0, `${name}: undo removes the chord`);
    if (name === 'desktop') await page.keyboard.press('Control+Shift+Z');
    else await page.click('#redoBtn');
    await page.waitForTimeout(300);
    check(await stepCount() === 1, `${name}: redo brings it back`);

    // A tap toggles: tapping a chord that is already placed removes it, and Undo brings it back
    await page.mouse.click(c.x + 72 * 0.5, c.y - 72 * 0.29);
    await page.waitForTimeout(300);
    check(await stepCount() === 0, `${name}: tapping a placed chord removes it`);
    await page.click('#toast button');
    await page.waitForTimeout(300);
    check(await stepCount() === 1, `${name}: the toast's Undo puts it back`);
    // Every chord stays on the lattice as a step: add a Down and another Up
    await page.mouse.click(c.x + 36, c.y + 21);
    await page.mouse.click(c.x - 36, c.y - 21);
    await page.waitForTimeout(300);
    const placed = (await stored(page)).progression.steps;
    check(placed.length === 3 && placed.map(p => p.typeId).join() === 'up,down,up' && JSON.stringify(placed[0].coords) !== JSON.stringify(placed[2].coords),
      `${name}: each new chord is the next step`);
    // With Play, tapping a chord on the lattice selects its step
    await page.click('[data-tool="play"]');
    await page.mouse.click(c.x + 36, c.y + 21);
    await page.waitForTimeout(200);
    check(await page.getAttribute('#seqList .chip:nth-child(2)', 'aria-pressed') === 'true', `${name}: Play selects the tapped step`);
    check(await stepCount() === 3, `${name}: and does not add one`);
    await shape('any');

    // Drag the last step to the front of the track
    const chipBox = async i => page.locator('#seqList .chip').nth(i).boundingBox();
    const last = await chipBox(2), first = await chipBox(0);
    if (opts.hasTouch) {
      const cdp = await page.context().newCDPSession(page);
      const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
      const y = last.y + last.height / 2;
      await touch('touchStart', last.x + 20, y);
      await page.waitForTimeout(450);
      for (let k = 1; k <= 8; k++) await touch('touchMove', last.x + 20 - (last.x - first.x + 10) * k / 8, y);
      await touch('touchEnd');
    } else {
      await page.mouse.move(last.x + 20, last.y + last.height / 2);
      await page.mouse.down();
      await page.mouse.move(first.x + 5, first.y + first.height / 2, { steps: 8 });
      await page.mouse.up();
    }
    await page.waitForTimeout(300);
    const dragged = (await stored(page)).progression.steps.map(st => st.typeId);
    check(JSON.stringify(dragged) === '["up","up","down"]' && await page.getAttribute('#seqList .chip:nth-child(1)', 'aria-pressed') === 'true',
      `${name}: dragging a step reorders the track (got ${JSON.stringify(dragged)})`);

    // Clear the progression, then undo from the toast
    await choose('chordToggle', '#clearAllChip');
    await page.waitForTimeout(300);
    check(await stepCount() === 0, `${name}: Clear empties the progression`);
    await page.click('#toast button');
    await page.waitForTimeout(300);
    check(await stepCount() === 3, `${name}: the toast's Undo restores it`);

    // Scale and chord share a dock flyout; choose Pick notes to enter the tool.
    check(await page.locator('.bar #scaleBtn, .bar [data-pop="scalePop"]').count() === 0
      && await page.locator('#dock #scaleToggle').count() === 1, name + ' scale is only in the dock');
    await page.click('#scaleToggle');
    check(await page.isVisible('#scaleMenu') && await page.isHidden('#scaleRows')
      && await page.locator('#scaleMenu #commaEnabled').count() === 0, name + ' simple scale choices, no comma controls');
    check(await page.isVisible('#displaySeg') && await page.isDisabled('[data-display="highlight"]'),
      name + ' display controls keep their place with the scale off');
    check(await page.locator('#scaleSummary').count() === 0 && await page.isHidden('#scaleError'),
      name + ' removes the redundant summary, with errors hidden by default');
    await page.click('#chordToggle');
    check(await page.isHidden('#scaleMenu') && await page.isVisible('#chordMenu'), name + ' only one dock menu open');
    await close();
    await choose('scaleToggle', '#scaleMenu [data-tool="scale"]');
    check(await page.locator('#scaleToggle.is-active').count() === 1, name + ' Pick notes activates the scale tool');

    await page.mouse.click(c.x, c.y);
    await page.mouse.click(c.x + 72, c.y);
    await page.waitForTimeout(300);
    check((await stored(page)).scale.degrees === '0 7', `${name}: the scale tool picks notes (got "${(await stored(page)).scale.degrees}")`);
    await page.mouse.click(c.x + 72, c.y);
    await page.waitForTimeout(300);
    check((await stored(page)).scale.degrees === '0', `${name}: clicking a scale note again removes it`);
    await shape('any');
    check(await page.getAttribute('#scaleMenu [data-tool="scale"]', 'aria-pressed') === 'false' && await page.locator('#chordToggle.is-active').count() === 1,
      `${name}: choosing a shape leaves the scale tool`);
    await page.click('#scaleToggle');
    check(await page.isVisible('#scaleDegreesInput') && await page.isHidden('#mosSizeSelect'),
      name + ' only the current source settings are shown');
    await page.fill('#scaleDegreesInput', 'banana');
    check(await page.isVisible('#scaleError') && await page.getAttribute('#scaleDegreesInput', 'aria-invalid') === 'true',
      name + ' invalid degrees still get feedback beside the field');
    await page.fill('#scaleDegreesInput', '0 4 7');
    check(await page.isHidden('#scaleError'), name + ' a valid scale has no redundant text');
    await page.press('#scaleDegreesInput', 'ArrowLeft');
    check(await page.evaluate(() => document.activeElement.id) === 'scaleDegreesInput', name + ' text input keeps its caret');
    await page.press('#scaleDegreesInput', 'Enter');
    check(await page.isHidden('#scaleMenu') && await page.getAttribute('#scaleToggle', 'aria-label') === 'Scale: 3 notes',
      name + ' Enter closes and preserves the selected scale');
    check(await page.textContent('#scaleToggleName') === '3 notes' && await page.textContent('#scaleToggle .dock-label') === 'Scale', name + ' typed degrees update only the second line');
    await page.click('#scaleToggle');
    const scaleLayout = () => page.evaluate(() => {
      const rect = sel => document.querySelector(sel).getBoundingClientRect();
      return { settingsBottom: rect('#scaleRows').bottom, choicesTop: rect('#scaleMenu [data-tool="scale"]').top,
        choicesBottom: rect('.scale-sources').bottom, displayTop: rect('#displaySeg').top,
        displayBottom: rect('#displaySeg').bottom, footerTop: rect('#scaleMenu .dock-foot').top,
        menuBottom: rect('#scaleMenu').bottom };
    });
    await page.waitForTimeout(180);
    const degreesLayout = await scaleLayout();
    const ordered = l => l.settingsBottom <= l.choicesTop + 1 && l.choicesBottom <= l.displayTop + 1
      && l.displayBottom <= l.footerTop + 1;
    const anchored = (a, b) => ['choicesTop', 'choicesBottom', 'displayTop', 'footerTop', 'menuBottom']
      .every(k => Math.abs(a[k] - b[k]) <= 1);
    check(ordered(degreesLayout), name + ' contextual fields, source choices, display and footer are in top-to-bottom order');
    await page.click('[data-source="odd"]');
    check(await page.isVisible('#oddLimitInput') && await page.isHidden('#scaleDegreesInput'),
      name + ' odd-limit settings replace the degrees field');
    check(await page.textContent('#scaleToggleName') === '5-odd-limit', name + ' odd limit is shown in the dock');
    const oddLayout = await scaleLayout();
    check(ordered(oddLayout) && anchored(degreesLayout, oddLayout) && await page.isHidden('#scaleError'),
      name + ' changing to odd limit leaves the types and display anchored without summary text');
    await page.click('[data-source="mos"]');
    check(await page.isVisible('#mosSizeSelect') && await page.isVisible('#mosGeneratorInput') && await page.isHidden('#oddLimitInput'),
      name + ' MOS settings replace odd-limit settings');
    check(await page.textContent('#scaleToggleName') === '5L 2s MOS', name + ' resolved MOS label is shown in the dock');
    const mosLayout = await scaleLayout();
    check(ordered(mosLayout) && anchored(degreesLayout, mosLayout) && await page.isHidden('#scaleError'),
      name + ' taller MOS settings grow upward while the source choices and display stay rooted');
    if (name === 'phone') {
      await page.setViewportSize({ width: opts.viewport.width, height: 520 });
      const compact = await page.evaluate(() => {
        const menu = document.querySelector('#scaleMenu'), body = document.querySelector('#scaleBody');
        const display = document.querySelector('#displaySeg'), footer = menu.querySelector('.dock-foot');
        const before = [display.getBoundingClientRect().top, footer.getBoundingClientRect().top];
        body.scrollTop = 0;
        const after = [display.getBoundingClientRect().top, footer.getBoundingClientRect().top];
        return body.scrollHeight > body.clientHeight && before.every((v, i) => Math.abs(v - after[i]) <= 1)
          && footer.getBoundingClientRect().bottom <= menu.getBoundingClientRect().bottom + 1;
      });
      check(compact, name + ' short viewport scrolls the upper body without moving display controls or footer');
      await page.setViewportSize(opts.viewport);
    }
    await page.click('[data-display="dim"]');
    await page.waitForTimeout(300);
    check((await stored(page)).scale.display === 'dim', name + ' scale display remains configurable');
    await page.click('[data-display="highlight"]');
    await page.click('#scaleMenu [data-tool="scale"]');
    check(await page.isHidden('#scaleMenu'), name + ' Pick notes collapses the open menu');
    await page.click('#scaleToggle');
    await page.click('[data-source="degrees"]');
    check(await page.locator('#scaleToggle.is-active').count() === 0 && await page.locator('#chordToggle.is-active').count() === 1,
      name + ' choosing a defined scale ends note-picking and restores the previous tool');
    await page.click('[data-scale-off]');
    await page.waitForTimeout(300);
    check(await page.isHidden('#scaleMenu') && (await stored(page)).scale.source === 'none'
      && (await stored(page)).scale.degrees === '0 4 7', name + ' turning off closes the flyout without deleting degrees');
    await page.click('#scaleToggle');
    if (name === 'desktop') check(await page.evaluate(() => document.activeElement?.dataset.tool) === 'scale',
      name + ' focus lands on Pick notes when scale is off');
    await close();
    check(await page.isHidden('#scaleMenu'), name + ' Escape closes the scale flyout');

    // Tuning fields are readable on touch screens and only commit completed edits.
    check(await page.locator('#axis0').evaluate(el => parseFloat(getComputedStyle(el).fontSize) >= 16)
      && await page.locator('#edoInput').evaluate(el => parseFloat(getComputedStyle(el).fontSize) >= (name === 'phone' ? 16 : 14)),
      `${name}: tuning inputs are large enough for mobile focus`);
    const initialTuning = (await stored(page)).tuning;
    const initialView = (await stored(page)).view;
    await page.click('#axis0');
    check(await page.inputValue('#axis0') === '7', `${name}: focus edits the step, not a different source ratio`);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    check(JSON.stringify((await stored(page)).tuning) === JSON.stringify(initialTuning), `${name}: focus and Escape preserve ratio anchors`);
    await page.fill('#axis0', '1');
    await page.waitForTimeout(300);
    check((await stored(page)).tuning.axes[0] === initialTuning.axes[0] && await page.textContent('#derivedMain') === '3\\12',
      `${name}: incomplete typing does not publish a new lattice`);
    await page.fill('#axis0', '10');
    await page.keyboard.press('Enter');
    check(await page.inputValue('#axis0') === '10\\12' && await page.textContent('#derivedMain') === '6\\12', `${name}: Enter commits the entire edit`);
    await page.fill('#axis0', 'bad');
    await page.keyboard.press('Enter');
    check(await page.getAttribute('#axis0', 'aria-invalid') === 'true' && await page.textContent('#derivedMain') === '6\\12',
      `${name}: invalid drafts leave the previous lattice intact`);
    await page.keyboard.press('Escape');
    check(await page.inputValue('#axis0') === '10\\12' && await page.getAttribute('#axis0', 'aria-invalid') === 'false',
      `${name}: Escape restores the last valid reading`);
    await page.click('[data-axis-step="0"][data-direction="1"]');
    check(await page.inputValue('#axis0') === '11\\12', `${name}: visible plus button steps the axis`);
    await page.click('[data-axis-step="0"][data-direction="-1"]');
    check(await page.inputValue('#axis0') === '10\\12', `${name}: visible minus button steps the axis`);
    await page.fill('#axis0', '3/2');
    await page.keyboard.press('Enter');
    await page.fill('#edoInput', '22');
    await page.waitForTimeout(300);
    check((await stored(page)).tuning.edo === 12, `${name}: typing a new division count is a draft`);
    await page.keyboard.press('Enter');
    check(await page.inputValue('#axis0') === '13\\22', `${name}: ratio anchors still remap when divisions change`);
    await page.fill('#edoInput', '0');
    await page.keyboard.press('Enter');
    check(await page.getAttribute('#edoInput', 'aria-invalid') === 'true' && await page.inputValue('#axis0') === '13\\22',
      `${name}: invalid divisions do not change tuning`);
    await page.keyboard.press('Escape');
    await page.fill('#edoInput', '12');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(300);
    check((await stored(page)).view.spacing === initialView.spacing && (await stored(page)).view.cx === initialView.cx
      && (await stored(page)).view.cy === initialView.cy, `${name}: tuning edits do not change camera zoom or pan`);

    // Arrow keys step an EDO axis
    await page.click('#axis0');
    await page.keyboard.press('ArrowUp');
    await page.waitForTimeout(150);
    check((await page.inputValue('#axis0')) === '8', `${name}: ↑ steps the axis`);
    await page.keyboard.press('ArrowDown');
    await page.fill('#axis0', '3/2');
    await page.click('#lattice', { position: { x: 5, y: 5 } }).catch(() => {});

    // Every popover opens and Escape closes it
    for (const id of ['soundPop', 'notesPop', 'cameraPop', 'commasPop', 'savePop', 'savedPop', 'exportPop', 'tuningPop']) {
      await open(id);
      check(await page.isVisible(`#${id}`), `${name}: ${id} opens`);
      await close();
      check(await page.isHidden(`#${id}`), `${name}: ${id} closes on Escape`);
    }

    // JI: ratios carry over; a bad axis is flagged
    await open('tuningPop');
    await page.click('[data-domain="ji"]');
    await close();
    await page.waitForFunction(() => document.getElementById('tuningName').textContent === 'Just intonation');
    check(await page.inputValue('#axis0') === '3/2' && await page.inputValue('#axis1') === '5/4'
      && await page.textContent('#derivedMain') === '6/5', `${name}: JI shows exact ratios on all three axes`);
    await page.fill('#axis1', '7/4');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(100);
    check((await page.textContent('#axis1Val')).startsWith('≈ '), `${name}: a higher-limit JI axis shows a 5-limit approximation`);
    await page.fill('#axis1', 'nonsense');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(100);
    check(await page.locator('#axis1Wrap.is-error').count() === 1, `${name}: a bad axis is flagged`);
    await page.fill('#axis1', '5/4');
    await page.keyboard.press('Enter');
    check(await page.isHidden('[data-axis-step="1"]'), name + ' no arbitrary step buttons in JI');

    await open('commasPop');
    await page.check('#commaEnabled');
    await page.waitForTimeout(300);
    check((await page.locator('#commaList button').count()) > 0, `${name}: the comma finder lists commas`);
    if (shots) await page.screenshot({ path: `${shots}/${name}-ji-commas.png` });
    await page.uncheck('#commaEnabled');
    await close();
    await tab('tuning');

    check(await page.isHidden('#axis1Ref'), name + ' JI mode leaves ratios alone');
    // Temperament: meantone; vanishing commas; MOS defaults to 5L 2s
    await open('tuningPop');
    await page.click('[data-domain="temperament"]');
    await close();
    await page.waitForFunction(() => document.getElementById('tuningName').textContent === 'Meantone');
    check(await page.inputValue('#axis1') === '+4g' && await page.textContent('#axis1Val') === '≈ 5/4',
      `${name}: meantone shows the generator count and 5-limit reference`);
    await page.click('[data-axis-step="1"][data-direction="1"]');
    check(await page.inputValue('#axis1') === '+5g', name + ' temperament step raises one generator');
    await page.fill('#axis1', '5/4');
    await page.keyboard.press('Enter');
    await page.selectOption('#axis1Ref', '16/13');
    check(await page.inputValue('#axis1') === '+4g' && await page.textContent('#axis1Val') === '≈ 16/13',
      name + ' temperament references leave the generator alone');
    await page.selectOption('#axis1Ref', '');
    await open('commasPop');
    await page.check('#commaEnabled');
    await page.waitForTimeout(300);
    check((await page.textContent('#commaList')).includes('81/80'), `${name}: meantone shows 81/80 vanishing`);
    await page.uncheck('#commaEnabled');
    await close();
    await tab('tuning');
    await page.click('#scaleToggle');
    await page.click('[data-source="mos"]');
    await page.waitForTimeout(200);
    check(await page.textContent('#scaleToggleName') === '5L 2s MOS' && await page.isHidden('#scaleError'), `${name}: meantone MOS defaults to 5L 2s without summary text`);
    if (shots) await page.screenshot({ path: `${shots}/${name}-temperament.png` });
    await page.click('[data-scale-off]');
    check(await page.isHidden('#scaleMenu'), name + ' Turn off closes the scale flyout');

    // A new chord from the shape list
    const beforeChordDock = await dockMetrics();
    await choose('chordToggle', '[data-edit="new"]');
    check(await page.isVisible('#chordPop'), `${name}: New chord opens the chord editor`);
    check(await page.isDisabled('#chordAddBtn'), `${name}: Add is disabled until the pitches are valid`);
    await page.fill('#chordPitches', 'banana');
    check((await page.textContent('#chordInfo')).length > 0 && await page.isDisabled('#chordAddBtn'), `${name}: invalid pitches explain themselves`);
    await page.click('#chordQuick [data-name="7th"]');
    check(await page.isDisabled('#chordAddBtn'), `${name}: 7th is refused in 5-limit meantone`);
    check((await page.textContent('#chordInfo')).includes('subgroup'), `${name}: and the preview says why`);
    await page.click('#chordQuick [data-name="Major"]');
    check(!(await page.isDisabled('#chordAddBtn')), `${name}: a starter that fits enables Add`);
    await page.fill('#chordPitches', '4:5:6');
    const longChordName = 'Harmonic 7 with a long custom name';
    await page.fill('#chordName', longChordName);
    await page.click('#chordAddBtn');
    await page.waitForTimeout(200);
    check(await page.textContent('#chordToggleName') === longChordName && (await page.textContent('#chordMenu')).includes(longChordName)
      && await page.textContent('#chordToggle .dock-label') === 'Chord'
      && await page.getAttribute('#chordToggle', 'aria-label') === 'Chord: ' + longChordName,
      `${name}: the new chord becomes the current shape, without replacing the Chord label`);
    const afterChordDock = await dockMetrics();
    check(afterChordDock.fits && afterChordDock.layout
      && afterChordDock.widths.every((w, i) => Math.abs(w - beforeChordDock.widths[i]) < 1),
      name + ' long custom names never cause the dock to resize or scroll');
    check(await page.locator('#chordToggleName').evaluate(el => el.scrollWidth > el.clientWidth
      && getComputedStyle(el).textOverflow === 'ellipsis'), name + ' long chord name truncates visually but remains accessible');

    // 3D: tetrahedral layout, orbit, place an otonal tetrad on 1/1
    await choose('layoutToggle', '[data-geometry="tetrahedral"]');
    await page.waitForFunction(() => !document.getElementById('axis2Wrap').hidden);
    check((await page.getAttribute('#layoutToggle', 'aria-label')) === 'Lattice: Tetrahedral', `${name}: the lattice button shows the new type`);
    check(await page.isVisible('#planeTools') && await page.isVisible('#panMode') && await page.isVisible('#topViewBtn'),
      `${name}: 3D controls join the rail`);
    await page.click('#fadeToggle');
    const fade = page.locator('#depthFadeInput');
    await fade.press('End');
    if (shots) {
      await page.waitForTimeout(250);
      await page.screenshot({ path: shots + "/" + name + "-fade.png" });
    }
    check(await fade.inputValue() === '1' && await page.textContent('#depthFadeVal') === '1.00', name + ' adjusts depth fade to maximum');
    await fade.press('Home');
    check(await fade.inputValue() === '0' && await fade.isVisible(), name + ' can turn off depth fade without closing');
    await close();
    check(await fade.isHidden(), name + ' collapses depth fade');
    await page.waitForTimeout(300);
    check((await stored(page)).view.depthFade === 0, name + ' saves depth fade');
    const yaw0 = (await stored(page)).view.yaw;
    const b3 = await page.locator('#lattice').boundingBox();
    await page.mouse.move(b3.x + b3.width * 0.3, b3.y + b3.height * 0.4);
    await page.mouse.down();
    await page.mouse.move(b3.x + b3.width * 0.3 + 80, b3.y + b3.height * 0.4, { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(400);
    check(Math.abs((await stored(page)).view.yaw - yaw0) > 10, `${name}: dragging turns the 3D lattice`);
    await shape('otonal');
    await page.click('#resetViewBtn');
    await page.waitForTimeout(150);
    const c3 = await centre();
    await page.mouse.click(c3.x, c3.y);
    await page.waitForTimeout(400);
    check((await stored(page)).progression.steps.some(p => p.typeId === 'otonal'), `${name}: a tetrad can be placed in 3D`);

    // Moving through the 3D lattice: plane stepper, top view, double-click to fly
    await page.click('#layerUpBtn');
    await page.waitForTimeout(350);
    check(JSON.stringify((await stored(page)).view.focus) === '[0,0,1]', `${name}: the plane stepper moves the focus up`);
    check((await page.textContent('#planeVal')) === '↑+1', `${name}: the plane readout follows`);
    await page.click('#layerDownBtn');
    await page.click('#topViewBtn');
    await page.waitForTimeout(350);
    check((await stored(page)).view.pitch >= 85, `${name}: top view looks down on the plane`);
    // Ask the app's own projector where the next note along → is.
    const n4 = await page.evaluate(async () => {
      const g = await import('/src/lattice/geometry.js?v=1.3.0');
      const v = JSON.parse(localStorage.getItem('nv:tonnetz:state')).view;
      const c = document.getElementById('lattice');
      const r = c.getBoundingClientRect();
      const q = g.createProjector(v.geometry, g.viewFromState(v, c.clientWidth, c.clientHeight)).project([1, 0, 0]);
      return { x: r.left + q.x, y: r.top + q.y };
    });
    await page.mouse.dblclick(n4.x, n4.y);
    await page.waitForTimeout(400);
    check(JSON.stringify((await stored(page)).view.focus) === '[1,0,0]', `${name}: double-clicking a note flies to it (focus ${JSON.stringify((await stored(page)).view.focus)})`);
    if (shots) await page.screenshot({ path: `${shots}/${name}-3d-top.png` });
    await page.click('#topViewBtn');
    await page.click('#resetViewBtn');
    if (shots) await page.screenshot({ path: `${shots}/${name}-3d.png` });

    // Let the last audition fade before recording the reference image.
    await page.waitForTimeout(950);
    await viewExport('3d-view');
    await page.waitForTimeout(150);
    if (shots) await page.screenshot({ path: `${shots}/${name}-export.png` });
    await close();

    await page.click('#themeToggle');
    check((await page.getAttribute('html', 'data-theme')) === 'dark', `${name}: theme toggle switches to dark`);
    await page.waitForTimeout(100);
    if (shots) await page.screenshot({ path: `${shots}/${name}-dark.png` });

    check(!(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)), `${name}: no horizontal scroll`);

    // Reset, then undo it
    await tab('file');
    await page.click('#resetAllBtn');
    await page.waitForTimeout(400);
    check(await stepCount() === 0, `${name}: reset clears the lattice`);
    await page.click('#toast button');
    await page.waitForTimeout(300);
    check(await stepCount() > 0, `${name}: reset can be undone`);

    // An old Generalized Tonnetz link still opens
    const legacy = Buffer.from(JSON.stringify({ version: 7, edo: 19, axisRight: 11, axisUpRight: 6, axisDownRight: 5, overlayAnchors: { up: [{ q: 1, r: 1 }], down: [] } })).toString('base64');
    await page.goto(`${base}#${legacy}`, { waitUntil: 'load' });
    await page.waitForFunction(() => document.getElementById('edoInput').value === '19');
    check(await page.inputValue('#axis0') === '11\\19', `${name}: an old link restores its axes`);
    check(await page.locator('#seqList .chip').count() === 1, `${name}: an old link's overlay becomes a step`);

    // Saved setups: save the current lattice, change it, reopen the saved one, delete it
    await open('savePop');
    await page.fill('#saveName', 'My 12');
    await page.click('#saveBtn');
    check(await page.isHidden('#savePop') && (await page.textContent('#toast')).includes('My 12'), `${name}: saving closes the sheet and says so`);
    await open('savedPop');
    check((await page.textContent('#savedList')).includes('My 12'), `${name}: a saved setup is listed`);
    const savedEdo = (await stored(page)).tuning.edo;
    await close();
    await choose('layoutToggle', '[data-geometry="square"]');
    await page.waitForTimeout(350);
    check((await stored(page)).view.geometry === 'square', `${name}: the lattice changed after saving`);
    await open('savedPop');
    await page.click('[data-saved="0"]');
    await page.waitForTimeout(400);
    const back = await stored(page);
    check(back.view.geometry !== 'square' && back.tuning.edo === savedEdo, `${name}: opening a saved setup restores it`);
    await open('savedPop');
    await page.click('[data-del="0"]');
    check(!(await page.textContent('#savedList')).includes('My 12'), `${name}: a saved setup can be deleted`);
    await close();

    // A corrupt share link says so and still opens the app
    await page.goto(`${base}#s=%%%not-a-link`, { waitUntil: 'load' });
    await page.waitForFunction(() => document.getElementById('toast').classList.contains('is-visible'));
    check((await page.textContent('#toast')).includes('could not be opened'), `${name}: a corrupt link is reported`);
    check(await page.isVisible('#lattice'), `${name}: and the app still opens`);

    // Compose using actual touch events on phone. The lattice must stay put after the first tap.
    // Two chords, then Repeat on the first: a chord can return without a second tap on the lattice.
    // (Earlier links left chords in storage; start this progression from an empty track.)
    await page.evaluate(() => localStorage.clear());
    await page.goto(base + '?domain=edo&edo=22&axes=3/2,5/4,7/4');
    await page.waitForSelector('#lattice');
    await page.click('#resetViewBtn');
    await page.waitForTimeout(300);
    const point = await centre();
    const initialHeight = (await page.locator("#lattice").boundingBox()).height;
    for (const dir of [-1, 1]) {
      const x = point.x + 36, y = point.y + dir * 21;
      if (opts.hasTouch) await page.touchscreen.tap(x, y);
      else await page.mouse.click(x, y);
    }
    const steps = page.locator('#seqList button');
    check((await page.locator("#lattice").boundingBox()).height === initialHeight, name + " keeps the lattice still while composing");
    check(await page.isHidden('#stepTools')
      && await page.locator('#seqList [aria-pressed="true"]').count() === 0,
      name + ' new chords are not selected automatically');
    await steps.first().click();
    check(await page.isVisible('#stepTools') && await page.isVisible('#editStep')
      && await page.isDisabled('#seqLeft') && await page.isEnabled('#seqRight'),
      name + ' chord controls are available immediately and respect the first-step boundary');
    const trackBox = await page.locator('#seqList').boundingBox();
    const actionsBox = await page.locator('#stepTools').boundingBox();
    const dockBox = await page.locator('#dock').boundingBox();
    check(actionsBox.y + actionsBox.height <= trackBox.y + 1
      && dockBox.y + dockBox.height <= actionsBox.y
      && actionsBox.x >= 0 && actionsBox.x + actionsBox.width <= opts.viewport.width,
      name + ' attached chord controls remain above the blocks, clear of the dock and within the viewport');
    await steps.first().click();
    check(await page.isHidden('#stepTools') && await page.locator('#seqList [aria-pressed="true"]').count() === 0,
      name + ' tapping the selected block again hides its controls');
    await steps.first().click();
    await close();
    check(await page.isHidden('#stepTools'), name + ' Escape deselects the chord');
    await steps.first().click();
    await choose('stepMore', '#seqRepeat');
    check(await steps.count() === 3, name + ' repeats a chord with Repeat');
    check(await page.isEnabled('#seqDelete'), name + ' enables the track controls once there are steps');
    await page.click('#seqRight');
    await page.click('#seqLeft');
    const href = await page.getAttribute('#seqOpen', 'href');
    const studioURL = new URL(href);
    check(studioURL.origin + studioURL.pathname === 'https://nickvuci.github.io/XenStudio/' && studioURL.searchParams.get('from') === 'tonnetz-v2', name + ' targets standalone XenStudio for Tonnetz import');
    const data = JSON.parse(decodeURIComponent(studioURL.hash.slice(9)));
    check(JSON.stringify(data[5]) === '[[4,0,0,13,7],[4,0,0,13,7],[4,0,0,13,6]]', name + ' exact link after reordering');
    await tab('playback');
    check(await page.locator('#playbackBand #stepTools').count() === 0
      && await page.locator('#playbackBand #seqClear').count() === 1,
      name + ' Playback contains only progression-wide actions');
    // Silencing taps must leave the progression playable.
    await open('soundPop');
    await page.click('#soundInput');
    check(await page.getAttribute('#soundInput', 'aria-checked') === 'false', name + ' turns Play on click off');
    await close();
    check(await page.isEnabled('#seqPreview'), name + ' plays the progression with Play on click off');
    await page.click('#seqPreview');
    await page.waitForFunction(() => document.querySelector('#seqList button')?.classList.contains('is-playing-step'));
    check(await page.isHidden('#stepTools') && await page.locator('#seqList [aria-pressed="true"]').count() === 0,
      name + ' playback highlights chords without selecting them for editing');
    check(await page.textContent('#seqPreview') === 'Stop' && await page.evaluate(() => document.getElementById('playbackTab').classList.contains('is-playing')), name + ' marks the Playback tab while playing');
    await page.click('#seqPreview');
    await close();
    await steps.first().click();
    await page.click('#seqDelete');
    check(await steps.count() === 2 && await page.isHidden('#stepTools'), name + ' removes a progression step and clears its selection');
    await page.click('#undoBtn');
    check(await steps.count() === 3, name + ' restores a progression step');
    await page.reload();
    await page.waitForSelector('#seqOpen[href]', { state: 'attached' });
    check(await page.getAttribute('#seqOpen', 'href') === href, name + ' progression survives reload');
    if (shots) await page.screenshot({ path: shots + '/' + name + '-progression.png' });
    await page.goto(base + '?demo=22edo');
    await page.waitForSelector('#seqOpen[href]', { state: 'attached' });
    check(await steps.count() === 5 && await page.isHidden('#stepTools'), name + ' opens the 22edo example with no selected chord');
    await viewExport('dark-progression');
    if (shots) await page.screenshot({ path: shots + '/' + name + '-view-export.png' });
    await page.click('[data-output="custom"]');
    await page.selectOption('#dpiSelect', '96');
    for (const [btn, prefix] of [['png', 'PNG'], ['svg', '<svg'], ['pdf', '%PDF-'], ['saveJson', 'generalized-tonnetz']]) {
      if (btn === 'saveJson') await open('savePop');
      const bytes = await download(btn);
      if (btn === 'png') check(bytes.readUInt32BE(16) === 794 && bytes.readUInt32BE(20) === 1123, name + ' custom A4 size');
      check(bytes.subarray(0, 512).includes(prefix), name + ' downloaded a valid ' + btn + ' header');
    }
    await close();
    await tab('playback');
    await page.click('#seqClear');
    await page.waitForTimeout(300);
    check((await stored(page)).progression.steps.length === 3, name + ' demo preserves working lattice');

    await page.evaluate(() => localStorage.clear());
    await page.goto(base + '?geometry=tetrahedral&edo=22');
    await choose('chordToggle', '[data-edit="new"]');
    await page.click('#pickChordNotes');
    await page.selectOption('#shapeSeed', 'otonal');
    const root = await centre();
    await page.mouse.click(root.x, root.y);
    check((await page.textContent('#pickedChordName')).includes('Harmonic seventh'), name + ' recognizes the picked tetrad');
    await page.click('#voices button:last-child');
    await page.click('#makeBass');
    await page.click('[data-move="1"]');
    await page.click('#commitDraft');
    await page.waitForSelector('#seqOpen[href]', { state: 'attached' });
    const built = await page.getAttribute('#seqOpen', 'href');
    check(await steps.count() === 1 && JSON.parse(decodeURIComponent(new URL(built).hash.slice(9)))[5][0][1] === 3, name + ' builds a tetrad with a new bass');
    await choose('depthToggle', '[data-depth="solo"]');
    await page.waitForTimeout(300);
    check((await stored(page)).view.layers === 'solo' && (await page.getAttribute('#depthToggle', 'aria-label')) === 'Planes: Solo',
      name + ' the planes button switches to Solo and shows it');
    await steps.first().click();
    await page.click('#editStep');
    await page.click('#removeVoice');
    await page.click('#buildClose');
    check(await page.getAttribute('#seqOpen', 'href') === built, name + ' cancelling a draft preserves the chord');
    await page.click('#editStep');
    await page.click('#removeVoice');
    await page.click('#commitDraft');
    check(await steps.count() === 1 && await page.getAttribute('#seqOpen', 'href') !== built, name + ' edits a chord in place');

    await page.goto(base + '?demo=22edo');
    await steps.nth(1).click();
    const sequence = async () => JSON.parse(decodeURIComponent(new URL(await page.getAttribute('#seqOpen', 'href')).hash.slice(9)))[5];
    await choose('stepMore', '#seqRepeat');
    const repeated = await sequence();
    check(repeated.length === 6 && String(repeated[1]) === String(repeated[2]), name + ' duplicates step including bass and duration');
    await page.click('#undoBtn');
    check(await steps.count() === 5, name + ' undo removes just the duplicate');
    await steps.first().click();
    await choose('stepMore', '#seqReplace');
    await shape('down');
    const middle = await centre();
    const tapMiddle = () => opts.hasTouch ? page.touchscreen.tap(middle.x, middle.y) : page.mouse.click(middle.x, middle.y);
    await tapMiddle();
    const replaced = await sequence();
    check(replaced.length === 5 && String(replaced[0]) === '4,0,0,13,6', name + ' replacement keeps duration');
    await choose('stepMore', '#seqInsert');
    await tapMiddle();
    check(await steps.count() === 6 && String((await sequence())[1]) === '4,0,0,13,6', name + ' insert after selected step');
    await tab('playback');
    await page.click('#seqClear');
    await close();
    check(await page.isHidden('#progression'), name + ' hides the track after clearing');
    await tapMiddle();
    check(await steps.count() === 1 && await page.isHidden('#stepTools'), name + ' shows the first chord immediately without selecting it');
    await steps.first().click();
    check(await page.isDisabled('#seqLeft') && await page.isDisabled('#seqRight'),
      name + ' a single chord cannot be moved beyond either edge');
    await choose('stepMore', '#seqRepeat');
    await tab('playback');
    await page.fill('#seqTempo', '102');
    await page.locator('#seqTempo').blur();
    await page.click('[data-tempo-step="5"]');
    check(await page.inputValue('#seqTempo') === '105', name + ' + moves the tempo to the next five');
    await page.click('[data-tempo-step="-5"]');
    check(await page.inputValue('#seqTempo') === '100', name + ' − moves the tempo to the five before');
    await page.fill('#seqTempo', '300');
    await page.locator('#seqTempo').blur();
    await page.click('#seqLoop');
    await page.click('#seqPreview');
    await page.waitForTimeout(2600);
    check(await page.textContent('#seqPreview') === 'Stop', name + ' loops beyond three cycles');
    await page.click('#seqLoop');
    await page.waitForFunction(() => document.querySelector('#seqPreview').textContent === 'Play', null, { timeout: 2000 });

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
