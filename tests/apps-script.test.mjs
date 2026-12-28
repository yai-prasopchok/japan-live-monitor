// Tests for apps-script/Code.gs. Runs the script in a VM with mocked
// SpreadsheetApp / UrlFetchApp / ScriptApp / YouTube services.
//   node tests/apps-script.test.mjs
import fs from 'fs';
import vm from 'vm';
import assert from 'assert/strict';
import { fileURLToPath } from 'url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const CODE = `${ROOT}/apps-script/Code.gs`;
const FIX = `${ROOT}/tests/fixtures/youtube`;
const page = name => fs.readFileSync(`${FIX}/${name}.html`, 'utf8');

class Range {
  constructor(sh, r, c, nr = 1, nc = 1) { Object.assign(this, { sh, r, c, nr, nc }); }
  cells(fn) { for (let i = 0; i < this.nr; i++) for (let j = 0; j < this.nc; j++) fn(this.r + i - 1, this.c + j - 1, i, j); }
  getValue() { return this.sh.get(this.r - 1, this.c - 1); }
  getValues() { const o = []; for (let i = 0; i < this.nr; i++) { o.push([]); for (let j = 0; j < this.nc; j++) o[i].push(this.sh.get(this.r + i - 1, this.c + j - 1)); } return o; }
  setValue(v) { this.sh.set(this.r - 1, this.c - 1, v); return this; }
  setValues(v) { assert.equal(v.length, this.nr, 'setValues row count'); v.forEach(row => assert.equal(row.length, this.nc, 'setValues col count')); this.cells((r, c, i, j) => this.sh.set(r, c, v[i][j])); return this; }
  setBackgrounds(v) { assert.equal(v.length, this.nr); this.cells((r, c, i, j) => this.sh.bg[`${r},${c}`] = v[i][j]); return this; }
  insertCheckboxes() { this.cells((r, c) => { this.sh.checkbox.add(c); if (this.sh.get(r, c) === '') this.sh.set(r, c, false); }); return this; }
  setDataValidation(v) { this.sh.validation[this.c - 1] = v; return this; }
  setFontWeight() { return this; }
  setNote(n) { this.sh.notes[`${this.r - 1},${this.c - 1}`] = n; return this; }
}
class Sheet {
  constructor(rows, maxRows = 1000) { this.data = rows.map(r => [...r]); this.maxRows = maxRows; this.bg = {}; this.notes = {}; this.validation = {}; this.checkbox = new Set(); this.frozen = 0; }
  // like the real sheet: data range covers only cells with content (a checkbox counts as content)
  get(r, c) { const v = (this.data[r] || [])[c]; return v === undefined ? '' : v; }
  set(r, c, v) { while (this.data.length <= r) this.data.push([]); this.data[r][c] = v; }
  getLastRow() { let n = 0; this.data.forEach((row, i) => { if (row.some(v => v !== '' && v !== undefined && v !== false)) n = i + 1; }); return n; }
  getLastColumn() { let n = 0; this.data.slice(0, Math.max(this.getLastRow(), 1)).forEach(row => row.forEach((v, j) => { if (v !== '' && v !== undefined) n = Math.max(n, j + 1); })); return n; }
  getMaxRows() { return this.maxRows; }
  getDataRange() { return new Range(this, 1, 1, this.getLastRow(), this.getLastColumn()); }
  getRange(r, c, nr, nc) { return new Range(this, r, c, nr, nc); }
  insertRowBefore(r) { this.data.splice(r - 1, 0, []); }
  setFrozenRows(n) { this.frozen = n; }
}

function load(sheet, pages = {}, youtube) {
  const triggers = [];
  const toasts = [];
  const ctx = {
    SpreadsheetApp: {
      getActiveSpreadsheet: () => ({ getSheets: () => [sheet], toast: m => toasts.push(m) }),
      newDataValidation: () => { const v = { list: null, allowInvalid: null, requireValueInList(l) { this.list = l; return this; }, setAllowInvalid(b) { this.allowInvalid = b; return this; }, build() { return this; } }; return v; },
      getUi: () => ({ createMenu: () => { const m = { items: [], addItem(a, f) { m.items.push(f); return m; }, addSeparator: () => m, addToUi: () => { ctx.__menu = m.items; } }; return m; } }),
    },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: t => ({ text: t, setMimeType() { return this; } }) },
    UrlFetchApp: { fetchAll: reqs => { ctx.__fetches += reqs.length; return reqs.map(q => { const id = q.url.match(/v=([\w-]{11})/)[1]; const html = pages[id]; return { getResponseCode: () => html ? 200 : 500, getContentText: () => html || '' }; }); } },
    ScriptApp: {
      getProjectTriggers: () => triggers.map(t => ({ getHandlerFunction: () => t.fn, _t: t })),
      deleteTrigger: t => triggers.splice(triggers.indexOf(t._t), 1),
      newTrigger: fn => ({ timeBased: () => ({ everyDays: d => ({ atHour: h => ({ create: () => triggers.push({ fn, d, h }) }) }) }) }),
    },
    Utilities: { sleep: ms => { ctx.__slept += ms; } },
    console: { log: m => ctx.__logs.push(m), error: m => ctx.__logs.push('ERROR ' + m) },
    __logs: [],
    __fetches: 0, __slept: 0,
  };
  if (youtube) ctx.YouTube = youtube;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(CODE, 'utf8'), ctx);
  ctx.__triggers = triggers; ctx.__toasts = toasts;
  return ctx;
}
const out = ctx => JSON.parse(ctx.doGet().text).cameras;
let passed = 0, failed = 0;
const t = (name, fn) => { try { fn(); passed++; console.log('✓', name); } catch (e) { failed++; console.log('✗', name, '—', e.message.split('\n')[0]); } };

// sample sheet: one camera per fixture status
const CAMS = [
  { id: 'DjdUEyjx8GM', title: 'Kabukicho', city: 'tokyo', fixture: 'live' },
  { id: 'nvjYhbiznNk', title: 'Senso-ji', city: 'tokyo', fixture: 'ended' },
  { id: '8H3nRCFVR6Y', title: 'Shibuya', city: 'Tokyo', fixture: 'private' },
  { id: 'ARMcsyMa-BQ', title: 'DisneySea', city: 'tokyo', fixture: 'removed' },
  { id: 'ZLa1t6D171c', title: 'Nakano', city: 'tokyo', fixture: 'not_live' },
  { id: 'bzn2QWfOLFY', title: 'Dotonbori', city: 'osaka', fixture: 'blocked' },
  { id: 'Y1XxYLwpJy4', title: '', city: 'nowhere', fixture: 'live' },
];
const PAGES = Object.fromEntries(CAMS.map(c => [c.id, page(c.fixture)]));
const oldRows = [['id', 'title', 'city'], ...CAMS.map(c => [c.id, c.title, c.city])];

t('extractVideoId accepts IDs and common URL forms', () => {
  const { extractVideoId: x } = load(new Sheet([]));
  const id = '3Q5wZeTuttw';
  for (const u of [id, ` ${id} `, `https://www.youtube.com/watch?v=${id}`, `https://youtube.com/watch?feature=share&v=${id}&t=5`, `https://youtu.be/${id}?si=abc`, `https://www.youtube.com/live/${id}?si=x`, `https://www.youtube.com/embed/${id}`, `https://m.youtube.com/shorts/${id}`])
    assert.equal(x(u), id, u);
  for (const bad of ['', null, 'abc', 'not a video!', 'https://www.youtube.com/@channel', `${id}x`, 'https://example.com/watch?v=short'])
    assert.equal(x(bad), '', String(bad));
});

t('parseStatus reads each kind of YouTube watch page', () => {
  const { parseStatus } = load(new Sheet([]));
  for (const name of ['live', 'ended', 'private', 'removed', 'not_live']) assert.equal(parseStatus(page(name)), name, name);
  assert.equal(parseStatus(page('blocked')), 'unknown', 'block page');
  assert.equal(parseStatus(''), 'unknown');
});

t('doGet on the old id/title/city layout', () => {
  assert.deepEqual(out(load(new Sheet(oldRows))), CAMS.map(c => ({ id: c.id, title: c.title || 'Live Camera', city: c.city.toLowerCase() })));
});

t('doGet passes any area name through, and turns junk or blanks into other', () => {
  const cams = out(load(new Sheet([['id', 'title', 'city'], ['3Q5wZeTuttw', 'a', ' Niseko '], ['bzn2QWfOLFY', 'b', ''], ['Y1XxYLwpJy4', 'c', 'ฟูจิ'], ['DjdUEyjx8GM', 'd', '<b>x</b>']])));
  assert.deepEqual(cams.map(c => c.city), ['niseko', 'other', 'other', 'other']);
});

t('doGet without a header row falls back to A=id B=title C=city', () => {
  const cams = out(load(new Sheet([['x', 'y', 'z'], ['3Q5wZeTuttw', 'Shibuya', 'Tokyo'], ['https://youtu.be/bzn2QWfOLFY', '', 'nowhere']])));
  assert.deepEqual(cams, [{ id: '3Q5wZeTuttw', title: 'Shibuya', city: 'tokyo' }, { id: 'bzn2QWfOLFY', title: 'Live Camera', city: 'nowhere' }]);
});

t('setupSheet on old layout appends columns without touching data', () => {
  const sh = new Sheet(oldRows);
  const ctx = load(sh);
  ctx.setupSheet();
  assert.deepEqual(sh.data[0].slice(0, 8), ['id', 'title', 'city', 'hide', 'status', 'checked_at', 'lat', 'lon']);
  CAMS.forEach((c, i) => assert.deepEqual(sh.data[i + 1].slice(0, 3), [c.id, c.title, c.city]));
  assert.ok(sh.checkbox.has(3), 'hide column has checkboxes');
  const list = [...sh.validation[2].list];
  for (const k of ['tokyo', 'fuji', 'kyoto', 'niseko', 'naha', 'other']) assert.ok(list.includes(k), k);
  const webAreas = Object.keys(new Function(fs.readFileSync(new URL('../areas.js', import.meta.url), 'utf8') + '; return AREAS;')());
  assert.deepEqual(list, webAreas, 'dropdown matches areas.js');
  assert.equal(sh.validation[2].allowInvalid, true);
  assert.equal(sh.frozen, 1);
  assert.equal(out(ctx).length, CAMS.length, 'unticked checkboxes do not hide cameras');
  ctx.setupSheet();
  assert.equal(sh.data[0].filter(Boolean).length, 8, 'running it twice adds nothing');
});

t('setupSheet inserts a header when row 1 is camera data', () => {
  const sh = new Sheet([['3Q5wZeTuttw', 'Shibuya', 'tokyo']]);
  load(sh).setupSheet();
  assert.deepEqual(sh.data[0].slice(0, 3), ['id', 'title', 'city']);
  assert.deepEqual(sh.data[1].slice(0, 3), ['3Q5wZeTuttw', 'Shibuya', 'tokyo']);
});

t('checkAll (page fallback) writes status + date and skips blank/invalid rows', () => {
  const sh = new Sheet([...oldRows, ['', '', ''], ['not a video!', 'Broken', 'tokyo']]);
  const ctx = load(sh, PAGES);
  const summary = ctx.checkAll();
  assert.equal(ctx.__fetches, CAMS.length);
  const col = sh.data[0].indexOf('status');
  assert.deepEqual(CAMS.map((c, i) => sh.data[i + 1][col]), ['🟢 กำลังไลฟ์', '🔴 ไลฟ์จบแล้ว', '🔒 ถูกตั้งเป็นส่วนตัว', '⚫ ถูกลบ', '🟡 ไม่ได้ไลฟ์', '⚪ ตรวจไม่ได้', '🟢 กำลังไลฟ์']);
  assert.equal(sh.data[CAMS.length + 1][col], '', 'blank row left empty');
  assert.equal(sh.data[CAMS.length + 2][col], '⚠️ ID ไม่ถูกต้อง');
  assert.equal(Object.prototype.toString.call(sh.data[1][col + 1]), '[object Date]');
  assert.equal(summary.invalid, 1);
  assert.deepEqual(out(ctx).map(c => c.status), CAMS.map(c => c.fixture === 'blocked' ? 'unknown' : c.fixture));
  assert.ok(out(ctx).every(c => c.checkedAt));
  assert.match(ctx.__toasts.at(-1), /^ตรวจเสร็จ.*YouTube Data API/, 'suggests the API when some checks failed');
  assert.equal(ctx.__slept, 0, 'no pause for a single batch');
});

t('page fallback pauses between batches of 10', () => {
  const rows = [['id'], ...Array.from({ length: 25 }, (_, i) => ['vid' + String(i).padStart(8, '0')])];
  const ctx = load(new Sheet(rows), {});
  ctx.checkAll();
  assert.equal(ctx.__slept, 2000);
});

t('checkAll via YouTube Data API maps every status, in batches of 50', () => {
  const ids = Array.from({ length: 60 }, (_, i) => 'vid' + String(i).padStart(8, '0'));
  const kinds = [
    { snippet: { liveBroadcastContent: 'live' }, status: { privacyStatus: 'public', embeddable: true } },
    { snippet: { liveBroadcastContent: 'none' }, status: { privacyStatus: 'public', embeddable: true }, liveStreamingDetails: { actualEndTime: '2026-01-01T00:00:00Z' } },
    { snippet: { liveBroadcastContent: 'upcoming' }, status: { privacyStatus: 'public', embeddable: true } },
    { snippet: { liveBroadcastContent: 'live' }, status: { privacyStatus: 'public', embeddable: false } },
    { snippet: { liveBroadcastContent: 'none' }, status: { privacyStatus: 'public', embeddable: true } },
    null,
  ];
  const calls = [];
  const yt = { Videos: { list: (part, opt) => { calls.push(opt.id.split(',').length); assert.equal(part, 'snippet,status,liveStreamingDetails'); assert.deepEqual(Object.keys(opt), ['id'], 'only id is needed; maxResults is ignored with id'); return { items: opt.id.split(',').map(id => { const k = kinds[ids.indexOf(id) % 6]; return k && { id, ...k }; }).filter(Boolean) }; } } };
  const ctx = load(new Sheet([['id', 'title', 'city'], ...ids.map(id => [id, id, 'tokyo'])]), {}, yt);
  ctx.checkAll();
  assert.deepEqual(calls, [50, 10]);
  assert.equal(ctx.__fetches, 0, 'no page reads when the API is on');
  assert.deepEqual(out(ctx).slice(0, 6).map(c => c.status), ['live', 'ended', 'not_live', 'no_embed', 'not_live', 'gone']);
});

t('API errors give unknown, never dead', () => {
  const ctx = load(new Sheet(oldRows), {}, { Videos: { list: () => { throw new Error('quotaExceeded'); } } });
  ctx.checkAll();
  assert.ok(out(ctx).every(c => c.status === 'unknown'));
  assert.match(ctx.__toasts.at(-1), /YouTube API error: quotaExceeded/, 'the error reason is shown');
});

t('hide checkbox and lat/lon flow through doGet; header aliases work', () => {
  const sh = new Sheet([['URL', 'Title', 'City', 'Hidden', 'Latitude', 'Longitude'], ['https://youtu.be/3Q5wZeTuttw', 'A', 'tokyo', true, '35.6595', '139.7005'], ['bzn2QWfOLFY', 'B', 'osaka', false, '', '']]);
  assert.deepEqual(out(load(sh)), [{ id: '3Q5wZeTuttw', title: 'A', city: 'tokyo', hidden: true, lat: 35.6595, lon: 139.7005 }, { id: 'bzn2QWfOLFY', title: 'B', city: 'osaka' }]);
});

t('daily trigger installs once and can be removed', () => {
  const ctx = load(new Sheet(oldRows));
  ctx.installDailyCheck(); ctx.installDailyCheck();
  assert.equal(ctx.__triggers.length, 1);
  assert.deepEqual({ ...ctx.__triggers[0] }, { fn: 'checkAll', d: 1, h: 6 });
  ctx.removeDailyCheck();
  assert.equal(ctx.__triggers.length, 0);
});

t('onOpen menu points at real functions', () => {
  const ctx = load(new Sheet([]));
  ctx.onOpen();
  assert.ok(ctx.__menu.length >= 4);
  ctx.__menu.forEach(fn => assert.equal(typeof ctx[fn], 'function', fn));
});

t('diagnose logs the service state and one real API result', () => {
  const ok = load(new Sheet(oldRows), {}, { Videos: { list: (p, o) => ({ items: [{ id: o.id, snippet: { liveBroadcastContent: 'live' }, status: { privacyStatus: 'public', embeddable: true } }] }) } });
  ok.diagnose();
  assert.ok(ok.__logs.some(l => /service: added/.test(l)));
  assert.ok(ok.__logs.some(l => /API ok, items: 1, status: live/.test(l)), ok.__logs.join(' | '));
  const bad = load(new Sheet(oldRows), {}, { Videos: { list: () => { throw new Error('accessNotConfigured'); } } });
  bad.diagnose();
  assert.ok(bad.__logs.some(l => /^ERROR API call failed: .*accessNotConfigured/.test(l)));
  const none = load(new Sheet(oldRows));
  none.diagnose();
  assert.ok(none.__logs.some(l => /service: NOT added/.test(l)));
});

t('checkAll always logs which method it used and the result', () => {
  const ctx = load(new Sheet(oldRows), {}, { Videos: { list: () => { throw new Error('boom'); } } });
  ctx.checkAll();
  assert.ok(ctx.__logs.some(l => /via YouTube Data API/.test(l)));
  assert.ok(ctx.__logs.some(l => /^checkAll result: .*last API error: boom/.test(l)), ctx.__logs.join(' | '));
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
