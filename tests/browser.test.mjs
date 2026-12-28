// Browser tests: features + accessibility, against a mocked Apps Script.
//   npm run test:browser          (needs Google Chrome installed)
import http from 'http';
import fs from 'fs';
import path from 'path';
import assert from 'assert/strict';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';
import { chromium } from 'playwright-core';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const axe = fs.readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');

// serve the repo at /japan-live-monitor/ like GitHub Pages
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg' };
const server = http.createServer((req, res) => {
  const u = new globalThis.URL(req.url, 'http://x');
  if (!u.pathname.startsWith('/japan-live-monitor/')) { res.writeHead(404); return res.end(); }
  let f = path.join(ROOT, decodeURIComponent(u.pathname.slice('/japan-live-monitor/'.length)) || 'index.html');
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = fs.existsSync(f) && fs.statSync(f).isDirectory() ? path.join(f, 'index.html') : null;
  if (!f || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}/japan-live-monitor/`;

const b = await chromium.launch({ channel: process.env.CHROME_CHANNEL || 'chrome', headless: true });
let passed = 0, failed = 0;
const t = async (name, fn) => { try { await fn(); passed++; console.log('✓', name); } catch (e) { failed++; console.log('✗', name, '—', e.message.split('\n').slice(0, 6).join(' | ')); } };

const SAMPLE = {
  cameras: [
    { id: '3Q5wZeTuttw', title: 'Shibuya', city: 'tokyo', status: 'live', lat: 35.6595, lon: 139.7005 },
    { id: 'bzn2QWfOLFY', title: 'Dotonbori', city: 'osaka', status: 'not_live' },
    { id: 'Y1XxYLwpJy4', title: 'Higashi Honganji', city: 'kyoto' },
    { id: 'aaaaaaaaaaa', title: 'Dead', city: 'tokyo', status: 'ended' },
    { id: 'bbbbbbbbbbb', title: 'Gone', city: 'tokyo', status: 'gone' },
    { id: 'ccccccccccc', title: 'Hidden', city: 'tokyo', hidden: true },
    { id: 'ddddddddddd', title: 'Unknown', city: 'nara', status: 'unknown' },
  ],
};

async function open(body = SAMPLE, prefs, opts = {}) {
  const ctx = await b.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block', ...opts });
  if (prefs !== undefined) await ctx.addInitScript(p => localStorage.setItem('japan_live_prefs', JSON.stringify(p)), prefs);
  await ctx.route(/script\.google\.com/, r => body === 'fail' ? r.abort() : r.fulfill({ contentType: 'application/json', body: JSON.stringify(body) }));
  const p = await ctx.newPage();
  p.errors = [];
  p.on('pageerror', e => p.errors.push(e.message));
  await p.goto(BASE, { waitUntil: 'load' });
  await p.waitForSelector('.cam-card, .state-title', { timeout: 15000 });
  return { ctx, p };
}
async function openQuiet(vp = { width: 1280, height: 800 }) {
  const ctx = await b.newContext({ viewport: vp, serviceWorkers: 'block', reducedMotion: 'reduce' });
  await ctx.route(/script\.google\.com/, r => r.fulfill({ contentType: 'application/json', body: JSON.stringify(SAMPLE) }));
  const p = await ctx.newPage();
  await p.goto(BASE); await p.waitForSelector('.cam-card');
  await p.waitForTimeout(3200); // let the load toast fade
  return { ctx, p };
}
async function runAxe(p, label) {
  await p.addScriptTag({ content: axe });
  const r = await p.evaluate(async () => (await axe.run(document, { exclude: [['iframe'], ['.leaflet-tile-pane']], runOnly: ['wcag2a', 'wcag2aa', 'best-practice'] })).violations.map(v => `${v.id} (${v.impact}) ×${v.nodes.length}: ${v.nodes.slice(0, 2).map(n => n.target.join(' ')).join(', ')}`));
  if (r.length) throw new Error(`${label}: ` + r.join(' | '));
}

console.log('— features');
await t('hidden and dead cameras are left out, badge says how many', async () => {
  const { ctx, p } = await open();
  assert.equal(await p.locator('.cam-card').count(), 4);
  assert.deepEqual((await p.locator('.cam-label').allTextContents()).map(s => s.replace('ไม่ได้ไลฟ์', '').trim()).sort(), ['Dotonbori', 'Higashi Honganji', 'Shibuya', 'Unknown']);
  assert.match(await p.locator('#source-text').textContent(), /4 กล้อง · ซ่อน 2 ที่ดูไม่ได้/);
  assert.deepEqual(p.errors, []);
  await ctx.close();
});

await t('not-live camera gets a tag', async () => {
  const { ctx, p } = await open();
  assert.equal(await p.locator('.cam-tag').count(), 1);
  assert.match(await p.locator('.cam-card:has(.cam-tag) .cam-label').textContent(), /Dotonbori/);
  await ctx.close();
});

await t('old Sheet format (id/title/city only) still works', async () => {
  const { ctx, p } = await open({ cameras: SAMPLE.cameras.map(({ id, title, city }) => ({ id, title, city })) });
  assert.equal(await p.locator('.cam-card').count(), 7);
  assert.doesNotMatch(await p.locator('#source-text').textContent(), /ซ่อน/);
  await ctx.close();
});

await t('map: camera with lat/lon gets its own pin, others one pin per city', async () => {
  const { ctx, p } = await open();
  await p.click('#btn-map');
  await p.waitForSelector('.leaflet-marker-icon', { timeout: 15000 });
  // Shibuya (own pin) + osaka + kyoto + nara city pins
  assert.equal(await p.locator('.leaflet-marker-icon').count(), 4);
  assert.equal(await p.locator('.map-item').count(), 4);
  assert.deepEqual(p.errors, []);
  await ctx.close();
});

await t('map popup buttons open the right camera', async () => {
  const { ctx, p } = await open();
  await p.click('#btn-map');
  await p.waitForSelector('.leaflet-marker-icon');
  const icons = p.locator('.leaflet-marker-icon');
  for (let i = 0; i < await icons.count(); i++) {
    await p.evaluate(() => leafletMap.closePopup());
    await icons.nth(i).dispatchEvent('click');
    // click the element itself, not screen coordinates: the map pans while the popup opens
    const btn = await p.locator('.leaflet-popup-content button').first().elementHandle();
    const label = await btn.textContent();
    await btn.evaluate(el => el.click());
    const title = await p.locator('#lb-title').textContent();
    if (label === 'ดูกล้อง') assert.match(title, /SHIBUYA/);
    else assert.ok(title.startsWith(label.toUpperCase()), `${label} → ${title}`);
    await p.keyboard.press('Escape');
  }
  await ctx.close();
});


await t('second visit shows cached cameras at once, then updates quietly', async () => {
  const ctx = await b.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' });
  let delay = 0, body = SAMPLE, calls = 0;
  await ctx.route(/script\.google\.com/, async r => { calls++; await new Promise(z => setTimeout(z, delay)); body === 'fail' ? r.abort() : r.fulfill({ contentType: 'application/json', body: JSON.stringify(body) }); });
  const p1 = await ctx.newPage();
  await p1.goto(BASE); await p1.waitForSelector('.cam-card'); await p1.close();

  delay = 4000;
  const p2 = await ctx.newPage();
  const t0 = Date.now();
  await p2.goto(BASE);
  await p2.waitForSelector('.cam-card', { timeout: 2000 });
  assert.ok(Date.now() - t0 < 2000, 'cards from cache before the Sheet answers');
  assert.match(await p2.locator('#source-text').textContent(), /กำลังอัปเดต/);
  const iframeSrcBefore = await p2.locator('.cam-card').count();
  await p2.waitForFunction(() => /^Sheet/.test(document.getElementById('source-text').textContent), null, { timeout: 8000 });
  assert.equal(await p2.locator('.cam-card').count(), iframeSrcBefore);
  await p2.close();

  // Sheet changes → page re-renders with the new list
  delay = 0; body = { cameras: SAMPLE.cameras.slice(0, 2) };
  const p3 = await ctx.newPage();
  await p3.goto(BASE);
  await p3.waitForFunction(() => document.querySelectorAll('.cam-card').length === 2, null, { timeout: 8000 });
  await p3.close();

  // Sheet down → keep the cached list, say so
  body = 'fail';
  const p4 = await ctx.newPage();
  await p4.goto(BASE);
  await p4.waitForSelector('.cam-card');
  await p4.waitForFunction(() => /อัปเดตไม่สำเร็จ/.test(document.getElementById('source-text').textContent), null, { timeout: 8000 });
  assert.equal(await p4.locator('.cam-card').count(), 2);
  await ctx.close();
});

await t('refresh with unchanged data does not rebuild the grid', async () => {
  const { ctx, p } = await open();
  await p.evaluate(() => { window.__first = document.querySelector('.cam-card'); });
  await p.click('.hbtn-accent');
  await p.waitForFunction(() => /^Sheet/.test(document.getElementById('source-text').textContent));
  await p.waitForTimeout(300);
  assert.equal(await p.evaluate(() => document.querySelector('.cam-card') === window.__first), true);
  await ctx.close();
});

await t('first visit with the Sheet down shows the error screen', async () => {
  const { ctx, p } = await open('fail');
  await p.waitForSelector('.retry-btn', { timeout: 15000 });
  await ctx.close();
});


await t('favourites: star a camera, filter by ★, survives reload, last one removed → back to all', async () => {
  const ctx = await b.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' });
  await ctx.route(/script\.google\.com/, r => r.fulfill({ contentType: 'application/json', body: JSON.stringify(SAMPLE) }));
  const p = await ctx.newPage();
  await p.goto(BASE); await p.waitForSelector('.cam-card');
  assert.equal(await p.locator('.city-pill[data-city="fav"]').count(), 0);
  const card = p.locator('.cam-card', { hasText: 'Dotonbori' });
  await card.hover();
  await card.locator('.cam-fav').click();
  assert.equal(await card.locator('.cam-fav').getAttribute('aria-pressed'), 'true');
  assert.equal(await p.locator('#lightbox.open').count(), 0, 'star click does not open the lightbox');
  await p.click('.city-pill[data-city="fav"]');
  assert.equal(await p.locator('.cam-card').count(), 1);
  await p.reload(); await p.waitForSelector('.cam-card');
  assert.equal(await p.locator('.cam-card').count(), 1, 'fav filter and star restored after reload');
  assert.equal(await p.locator('.cam-fav.on').count(), 1);
  await p.locator('.cam-card .cam-fav').click();
  assert.equal(await p.locator('.city-pill[data-city="fav"]').count(), 0);
  assert.equal(await p.locator('.cam-card').count(), 4, 'back to all cameras');
  await ctx.close();
});

await t('deep link #cam=ID opens that camera; closing clears the hash', async () => {
  const ctx = await b.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' });
  await ctx.route(/script\.google\.com/, r => r.fulfill({ contentType: 'application/json', body: JSON.stringify(SAMPLE) }));
  const p = await ctx.newPage();
  await p.goto(BASE + '#cam=Y1XxYLwpJy4');
  await p.waitForSelector('#lightbox.open', { timeout: 10000 });
  assert.match(await p.locator('#lb-title').textContent(), /HIGASHI HONGANJI/);
  assert.match(await p.locator('#lb-iframe').getAttribute('src'), /Y1XxYLwpJy4/);
  await p.keyboard.press('Escape');
  assert.equal(new globalThis.URL(p.url()).hash, '');
  await p.locator('.cam-card', { hasText: 'Shibuya' }).click();
  assert.equal(new globalThis.URL(p.url()).hash, '#cam=3Q5wZeTuttw');
  await ctx.close();
});

await t('deep link to a hidden/dead camera shows a toast instead', async () => {
  const ctx = await b.newContext({ serviceWorkers: 'block' });
  await ctx.route(/script\.google\.com/, r => r.fulfill({ contentType: 'application/json', body: JSON.stringify(SAMPLE) }));
  const p = await ctx.newPage();
  await p.goto(BASE + '#cam=aaaaaaaaaaa');
  await p.waitForSelector('.cam-card');
  await p.waitForFunction(() => /ไม่พบกล้องจากลิงก์/.test(document.getElementById('toast').textContent), null, { timeout: 10000 });
  assert.equal(await p.locator('#lightbox.open').count(), 0);
  assert.equal(new globalThis.URL(p.url()).hash, '');
  await ctx.close();
});

await t('share button copies the camera link', async () => {
  const { ctx, p } = await open(SAMPLE, undefined, { permissions: ['clipboard-read', 'clipboard-write'] });
  await p.locator('.cam-card', { hasText: 'Shibuya' }).click();
  await p.click('#lb-share');
  assert.match(await p.evaluate(() => navigator.clipboard.readText()), /\/japan-live-monitor\/#cam=3Q5wZeTuttw$/);
  assert.match(await p.locator('#toast').textContent(), /คัดลอกลิงก์/);
  await ctx.close();
});


console.log('— accessibility');
await t('axe: grid view, desktop', async () => { const { ctx, p } = await openQuiet(); await runAxe(p, 'grid'); await ctx.close(); });
await t('axe: grid view, mobile', async () => { const { ctx, p } = await openQuiet({ width: 390, height: 844 }); await runAxe(p, 'mobile'); await ctx.close(); });
await t('axe: lightbox open', async () => { const { ctx, p } = await openQuiet(); await p.locator('.cam-expand').first().click(); await runAxe(p, 'lightbox'); await ctx.close(); });
await t('axe: map view', async () => { const { ctx, p } = await openQuiet(); await p.click('#btn-map'); await p.waitForSelector('.leaflet-marker-icon'); await runAxe(p, 'map'); await ctx.close(); });

await t('keyboard: Tab reaches card buttons, Enter opens, focus trapped, Escape returns focus', async () => {
  const { ctx, p } = await openQuiet();
  let found = false;
  for (let i = 0; i < 40; i++) {
    await p.keyboard.press('Tab');
    if (await p.evaluate(() => document.activeElement.classList.contains('cam-expand'))) { found = true; break; }
  }
  assert.ok(found, 'expand button reachable by Tab');
  await p.waitForTimeout(250);
  assert.equal(await p.evaluate(() => getComputedStyle(document.activeElement.closest('.cam-btns')).opacity), '1', 'buttons visible when focused');
  const label = await p.evaluate(() => document.activeElement.getAttribute('aria-label'));
  await p.keyboard.press('Enter');
  await p.waitForSelector('#lightbox.open');
  assert.equal(await p.evaluate(() => document.activeElement.id), 'lb-close');
  const seen = new Set();
  for (let i = 0; i < 6; i++) { await p.keyboard.press('Tab'); seen.add(await p.evaluate(() => document.activeElement.closest('#lightbox') ? 'in' : 'out:' + document.activeElement.tagName)); }
  assert.deepEqual([...seen], ['in'], 'focus stays in lightbox');
  await p.keyboard.press('Escape');
  assert.equal(await p.evaluate(() => document.activeElement.getAttribute('aria-label')), label, 'focus back on the button that opened it');
  await ctx.close();
});

await t('touch screen: card buttons visible without hover', async () => {
  const ctx = await b.newContext({ viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
  await ctx.route(/script\.google\.com/, r => r.fulfill({ contentType: 'application/json', body: JSON.stringify(SAMPLE) }));
  const p = await ctx.newPage(); await p.goto(BASE); await p.waitForSelector('.cam-card');
  assert.equal(await p.evaluate(() => getComputedStyle(document.querySelector('.cam-btns')).opacity), '1');
  await ctx.close();
});


console.log('— regressions');
const MANY = { cameras: Array.from({ length: 30 }, (_, i) => ({ id: 'cam' + String(i).padStart(8, '0'), title: `Camera ${i}`, city: ['tokyo', 'osaka', 'kyoto'][i % 3] })) };

await t('cards scrolled far away unload and play again when scrolled back', async () => {
  const { ctx, p } = await open(MANY);
  await p.waitForSelector('.cam-card.loaded');
  const r = await p.evaluate(async () => {
    const sleep = ms => new Promise(z => setTimeout(z, ms));
    const c = document.querySelector('.cam-card.loaded');
    window.scrollBy(0, c.getBoundingClientRect().bottom + 800); await sleep(600);
    const gone = !c.classList.contains('loaded');
    c.scrollIntoView({ block: 'center' }); await sleep(600);
    return { gone, back: c.classList.contains('loaded'), loaded: document.querySelectorAll('.cam-card.loaded').length };
  });
  assert.deepEqual([r.gone, r.back], [true, true]);
  assert.ok(r.loaded < 30, 'only cards near the screen are loaded');
  await ctx.close();
});

await t('typing a search rebuilds the grid once, not per keystroke', async () => {
  const { ctx, p } = await open(MANY);
  await p.evaluate(() => {
    window.__built = 0;
    new MutationObserver(ms => ms.forEach(m => m.addedNodes.forEach(x => { if (x.classList?.contains('cam-grid') || x.querySelector?.('.cam-grid')) window.__built++; })))
      .observe(document.getElementById('main'), { childList: true, subtree: true });
  });
  await p.locator('#search-input').pressSequentially('camera 1', { delay: 50 }); // human typing speed
  await p.waitForTimeout(500);
  const built = await p.evaluate(() => window.__built);
  assert.equal(built, 1);
  assert.equal(await p.locator('.cam-card').count(), 11); // Camera 1, 10–19
  await ctx.close();
});

await t('markup in Sheet titles and in the search box is shown as text', async () => {
  const { ctx, p } = await open({ cameras: [{ id: '3Q5wZeTuttw', title: '<img src=x onerror="window.__xss=1">', city: 'tokyo' }, { id: 'too-short', title: 'bad id', city: 'tokyo' }, { id: 'x"><b>y', title: 'bad', city: 'tokyo' }] });
  assert.equal(await p.locator('.cam-card').count(), 1, 'malformed IDs dropped');
  await p.fill('#search-input', '<img src=x onerror="window.__xss=2">nomatch');
  await p.waitForSelector('.no-results');
  await p.waitForTimeout(800);
  assert.equal(await p.evaluate(() => window.__xss), undefined);
  assert.match(await p.locator('.no-results').textContent(), /<img src=x/);
  await ctx.close();
});

console.log('— fly-to filters');
const TRIP = { cameras: [
  { id: '3Q5wZeTuttw', title: 'Shibuya', city: 'tokyo' },
  { id: 'bzn2QWfOLFY', title: 'Kawaguchiko', city: 'fuji' },
  { id: 'Y1XxYLwpJy4', title: 'Lake Ashi', city: 'hakone_izu' },
  { id: 'DjdUEyjx8GM', title: 'Hirafu', city: 'niseko' },
  { id: 'gFRtAAmiFbE', title: 'Susukino', city: 'hokkaido' }, // old value → sapporo
  { id: 'Zhmmh7l6KEw', title: 'Somewhere', city: 'atlantis' },  // unknown → other
] };

await t('airport row groups areas; picking one shows its areas, then narrows to one area', async () => {
  const { ctx, p } = await open(TRIP);
  const hubs = await p.locator('#filter-bar .city-pill').evaluateAll(bs => bs.map(b => b.dataset.city + ':' + b.textContent.replace(/\s+/g, '')));
  assert.deepEqual(hubs, ['all:ทั้งหมด6', 'tokyo:โตเกียว3', 'sapporo:ซัปโปโร2', 'other:อื่นๆ1']);
  assert.equal(await p.locator('#area-bar').isHidden(), true, 'no area row on "all"');
  assert.deepEqual(await p.locator('.hub-heading .hub-name').allTextContents(), ['บินลงโตเกียว', 'บินลงซัปโปโร', 'อื่นๆ']);
  await p.click('.city-pill[data-city="tokyo"]');
  assert.equal(await p.locator('.cam-card').count(), 3);
  assert.equal(await p.locator('.hub-heading').count(), 0, 'no airport headings inside one airport');
  assert.deepEqual(await p.locator('#area-bar .city-pill').evaluateAll(bs => bs.map(b => b.dataset.area)), ['', 'tokyo', 'fuji', 'hakone_izu']);
  assert.deepEqual(await p.locator('.city-th').allTextContents(), ['ใจกลางโตเกียว', 'ฟูจิ', 'ฮาโกเนะ · อิซุ']);
  await p.click('#area-bar .city-pill[data-area="fuji"]');
  assert.deepEqual(await p.locator('.cam-label').allTextContents(), ['Kawaguchiko']);
  assert.equal(new globalThis.URL(p.url()).hash, '#fly=tokyo&area=fuji');
  await p.click('#area-bar .city-pill[data-area=""]');
  assert.equal(await p.locator('.cam-card').count(), 3);
  assert.equal(new globalThis.URL(p.url()).hash, '#fly=tokyo');
  await p.click('.city-pill[data-city="sapporo"]');
  assert.equal(await p.locator('.cam-card').count(), 2, 'old "hokkaido" value lands under Sapporo');
  await runAxe(p, 'area row');
  assert.deepEqual(p.errors, []);
  await ctx.close();
});

await t('a #fly= link opens on that airport and area, and wins over saved prefs', async () => {
  const ctx = await b.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' });
  await ctx.addInitScript(() => localStorage.setItem('japan_live_prefs', JSON.stringify({ hub: 'sapporo' })));
  await ctx.route(/script\.google\.com/, r => r.fulfill({ contentType: 'application/json', body: JSON.stringify(TRIP) }));
  const p = await ctx.newPage();
  await p.goto(BASE + '#fly=tokyo&area=hakone_izu'); await p.waitForSelector('.cam-card');
  assert.deepEqual(await p.locator('.cam-label').allTextContents(), ['Lake Ashi']);
  assert.equal(await p.locator('#area-bar .city-pill.active').getAttribute('data-area'), 'hakone_izu');
  // opening and closing a camera puts the filter link back
  await p.locator('.cam-card').first().click();
  assert.match(p.url(), /#cam=Y1XxYLwpJy4$/);
  await p.keyboard.press('Escape');
  assert.equal(new globalThis.URL(p.url()).hash, '#fly=tokyo&area=hakone_izu');
  await ctx.close();
});

await t('prefs saved by the old version (city: "kyoto") open on Osaka → Kyoto', async () => {
  const { ctx, p } = await open(SAMPLE, { city: 'kyoto' });
  assert.equal(await p.locator('.city-pill[data-city="osaka"]').getAttribute('aria-pressed'), 'true');
  assert.equal(await p.locator('#area-bar .city-pill.active').getAttribute('data-area'), 'kyoto');
  assert.deepEqual(await p.locator('.cam-label').allTextContents(), ['Higashi Honganji']);
  await ctx.close();
});

await t('search matches area and airport names', async () => {
  const { ctx, p } = await open(TRIP);
  await p.fill('#search-input', 'ฟูจิ');
  await p.waitForFunction(() => document.querySelectorAll('.cam-card').length === 1);
  await p.fill('#search-input', 'sapporo');
  await p.waitForFunction(() => document.querySelectorAll('.cam-card').length === 2);
  await ctx.close();
});

await t('every area in areas.js points at a real airport and has weather coordinates', async () => {
  const { AREAS, HUBS, AREA_ALIASES } = new Function(fs.readFileSync(path.join(ROOT, 'areas.js'), 'utf8') + '; return { AREAS, HUBS, AREA_ALIASES };')();
  for (const [k, a] of Object.entries(AREAS)) {
    assert.ok(HUBS[a.hub], `${k} → ${a.hub}`);
    assert.ok(/^[a-z0-9_-]+$/.test(k), k);
    assert.ok(a.lat > 24 && a.lat < 46 && a.lon > 122 && a.lon < 146, `${k} inside Japan`);
    assert.ok(a.th && a.en, k);
  }
  for (const [k, v] of Object.entries(AREA_ALIASES)) assert.ok(AREAS[v] && !AREAS[k], k);
});

console.log(`\n${passed} passed, ${failed} failed`);
await b.close();
server.close();
process.exit(failed ? 1 : 0);
