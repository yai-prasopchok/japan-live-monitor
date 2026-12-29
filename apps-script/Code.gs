/**
 * Japan Live Monitor — Google Apps Script backend
 *
 * วางไฟล์นี้ทั้งไฟล์ใน Extensions → Apps Script ของ Google Sheet
 * แล้ว Deploy เป็น Web app (ดูขั้นตอนใน README)
 *
 * คอลัมน์ใน Sheet (อ่านจากชื่อหัวตารางในแถวที่ 1 ลำดับสลับกันได้):
 *   id          ลิงก์ YouTube หรือ video ID 11 ตัวอักษร (บังคับ)
 *   title       ชื่อกล้อง
 *   city        ชื่อย่าน เช่น tokyo · fuji · kyoto · niseko · naha (รายการเต็มอยู่ใน AREAS ด้านล่าง
 *               และใน areas.js ของหน้าเว็บ ซึ่งเป็นที่ผูกย่านกับสนามบิน) ค่าอื่นจะไปอยู่ "อื่นๆ"
 *   hide        ติ๊กเพื่อซ่อนกล้องจากหน้าเว็บโดยไม่ต้องลบแถว
 *   status      สคริปต์เขียนให้เอง (เมนู 🎥 Japan Live → ตรวจสถานะกล้อง)
 *   checked_at  สคริปต์เขียนให้เอง
 *   lat, lon    พิกัดกล้อง (ไม่บังคับ) ใช้ปักหมุดตำแหน่งจริงบนแผนที่
 *
 * Sheet แบบเก่าที่มีแค่ id / title / city ยังใช้ได้ตามเดิม
 * กดเมนู "ตั้งค่า Sheet" เพื่อเพิ่มคอลัมน์ใหม่ (ข้อมูลเดิมไม่ถูกแก้)
 *
 * การตรวจสถานะ: ถ้าเปิด Services → YouTube Data API v3 ไว้ จะใช้ API (แม่นและไม่โดนบล็อก)
 * ถ้าไม่ได้เปิด จะอ่านหน้า YouTube แทน ซึ่ง YouTube อาจบล็อกชั่วคราวจนได้ "ตรวจไม่ได้"
 */

// ใช้ทำ dropdown ในคอลัมน์ city เท่านั้น — ค่าที่ไม่อยู่ในรายการก็ส่งต่อให้หน้าเว็บตามเดิม
// เพิ่มย่านใหม่: เพิ่มใน areas.js ของหน้าเว็บ (และเพิ่มที่นี่ถ้าอยากให้มีใน dropdown)
var AREAS = [
  'tokyo', 'fuji', 'hakone_izu', 'kamakura', 'nikko', 'gunma', 'nagano', 'niigata', 'tokyo_more',
  'osaka', 'kyoto', 'nara', 'kobe', 'wakayama', 'chugoku', 'osaka_more', 'nagoya', 'takayama', 'kanazawa',
  'alps', 'gifu_ski', 'nagoya_more', 'sapporo', 'niseko', 'hakodate', 'tokachi', 'hokkaido_more', 'fukuoka', 'kyushu',
  'kagoshima', 'naha', 'okinawa_central', 'okinawa_north', 'okinawa_islands', 'sendai', 'fukushima', 'other',
];
var CITY_PATTERN = /^[a-z0-9_-]{1,40}$/;
var COLUMNS = ['id', 'title', 'city', 'hide', 'status', 'checked_at', 'lat', 'lon'];
var ALIASES = {
  url: 'id', link: 'id', video: 'id', video_id: 'id', youtube: 'id',
  name: 'title', hidden: 'hide', checked: 'checked_at',
  latitude: 'lat', longitude: 'lon', lng: 'lon',
};
var STATUS = {
  live:     { label: '🟢 กำลังไลฟ์',     color: '#d9f2e1' },
  not_live: { label: '🟡 ไม่ได้ไลฟ์',     color: '#fff4cc' },
  ended:    { label: '🔴 ไลฟ์จบแล้ว',     color: '#fbdada' },
  private:  { label: '🔒 ถูกตั้งเป็นส่วนตัว', color: '#fbdada' },
  removed:  { label: '⚫ ถูกลบ',          color: '#fbdada' },
  gone:     { label: '⚫ ถูกลบหรือเป็นส่วนตัว', color: '#fbdada' },
  no_embed: { label: '🚫 ห้ามฝังในเว็บอื่น', color: '#fbdada' },
  invalid:  { label: '⚠️ ID ไม่ถูกต้อง',   color: '#fbdada' },
  unknown:  { label: '⚪ ตรวจไม่ได้',      color: '#eeeeee' },
};
var PAGE_BATCH = 10;   // อ่านหน้า YouTube ทีละ 10 แล้วพัก 1 วินาที
var API_BATCH = 50;    // videos.list รับได้สูงสุด 50 ID ต่อครั้ง

// ── Web app ──────────────────────────────────────────────

function doGet() {
  var data = readSheet_(getSheet_());
  var col = data.col;
  var cameras = [];
  data.rows.forEach(function (r) {
    var id = extractVideoId(r[col.id]);
    if (!id) return;
    var city = String(r[col.city] == null ? '' : r[col.city]).trim().toLowerCase();
    var cam = {
      id: id,
      title: String(r[col.title] == null ? '' : r[col.title]).trim() || 'Live Camera',
      city: CITY_PATTERN.test(city) ? city : 'other',
    };
    if (col.hide != null && isTicked_(r[col.hide])) cam.hidden = true;
    if (col.status != null) {
      var code = statusCode_(r[col.status]);
      if (code) cam.status = code;
    }
    if (col.checked_at != null && r[col.checked_at] instanceof Date) {
      cam.checkedAt = r[col.checked_at].toISOString();
    }
    if (col.lat != null && col.lon != null) {
      var lat = parseFloat(r[col.lat]), lon = parseFloat(r[col.lon]);
      if (isFinite(lat) && isFinite(lon)) { cam.lat = lat; cam.lon = lon; }
    }
    cameras.push(cam);
  });
  return ContentService
    .createTextOutput(JSON.stringify({ cameras: cameras, generatedAt: new Date().toISOString() }))
    .setMimeType(ContentService.MimeType.JSON);
}

// ── Sheet menu ───────────────────────────────────────────

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('🎥 Japan Live')
    .addItem('ตรวจสถานะกล้องทั้งหมดตอนนี้', 'checkAll')
    .addSeparator()
    .addItem('ตั้งค่า Sheet (เพิ่มคอลัมน์ / dropdown)', 'setupSheet')
    .addItem('เปิดการตรวจอัตโนมัติทุกวัน', 'installDailyCheck')
    .addItem('ปิดการตรวจอัตโนมัติ', 'removeDailyCheck')
    .addToUi();
}

/** เพิ่มคอลัมน์ที่ยังไม่มี, dropdown เมือง, checkbox ซ่อน — ไม่แก้ข้อมูลเดิม */
function setupSheet() {
  var sheet = getSheet_();
  // แถวแรกเป็นข้อมูลกล้อง ไม่ใช่หัวตาราง → แทรกหัวตารางด้านบน
  if (sheet.getLastRow() > 0 && extractVideoId(sheet.getRange(1, 1).getValue())) {
    sheet.insertRowBefore(1);
    sheet.getRange(1, 1, 1, 3).setValues([['id', 'title', 'city']]);
  }
  if (sheet.getLastRow() === 0) sheet.getRange(1, 1, 1, 3).setValues([['id', 'title', 'city']]);

  var col = readSheet_(sheet).col;
  var last = sheet.getLastColumn();
  COLUMNS.forEach(function (name) {
    if (col[name] == null) {
      last += 1;
      sheet.getRange(1, last).setValue(name);
      col[name] = last - 1;
    }
  });

  var rows = Math.max(sheet.getMaxRows() - 1, 1);
  sheet.getRange(1, 1, 1, sheet.getLastColumn()).setFontWeight('bold');
  sheet.setFrozenRows(1);

  sheet.getRange(2, col.city + 1, rows, 1).setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInList(AREAS, true).setAllowInvalid(true).build()
  );
  sheet.getRange(2, col.hide + 1, rows, 1).insertCheckboxes();

  sheet.getRange(1, col.id + 1).setNote('วางลิงก์ YouTube ทั้งลิงก์ หรือ video ID 11 ตัวอักษรก็ได้');
  sheet.getRange(1, col.hide + 1).setNote('ติ๊กเพื่อซ่อนกล้องจากหน้าเว็บ');
  sheet.getRange(1, col.status + 1).setNote('สคริปต์เขียนให้เอง — เมนู 🎥 Japan Live → ตรวจสถานะกล้อง');
  sheet.getRange(1, col.checked_at + 1).setNote('สคริปต์เขียนให้เอง');
  sheet.getRange(1, col.lat + 1).setNote('ไม่บังคับ — ใส่ lat/lon เพื่อปักหมุดตำแหน่งจริงบนแผนที่');

  toast_('ตั้งค่า Sheet เรียบร้อย');
}

/** ตรวจว่ากล้องแต่ละตัวยังไลฟ์อยู่ไหม แล้วเขียนผลลงคอลัมน์ status / checked_at */
function checkAll() {
  var sheet = getSheet_();
  var data = readSheet_(sheet);
  var col = data.col;
  if (col.status == null || col.checked_at == null) {
    setupSheet();
    data = readSheet_(sheet);
    col = data.col;
  }

  var codes = data.rows.map(function (r) { return extractVideoId(r[col.id]) ? null : 'invalid'; });
  var targets = [];
  data.rows.forEach(function (r, i) {
    var id = extractVideoId(r[col.id]);
    if (id) targets.push({ i: i, id: id });
  });

  var ids = targets.map(function (t) { return t.id; });
  var useApi = typeof YouTube !== 'undefined';
  console.log('checkAll: ' + ids.length + ' cameras via ' + (useApi ? 'YouTube Data API' : 'watch pages (YouTube service not added)'));
  var result = useApi ? checkWithApi_(ids) : checkWithPages_(ids);
  targets.forEach(function (t) { codes[t.i] = result[t.id] || 'unknown'; });

  if (!data.rows.length) return toast_('ยังไม่มีกล้องใน Sheet');
  var now = new Date();
  var n = data.rows.length;
  // ข้ามแถวว่าง (ไม่มี id เลย) ไม่ต้องเขียนสถานะ
  var blank = data.rows.map(function (r) { return String(r[col.id] == null ? '' : r[col.id]).trim() === ''; });
  sheet.getRange(2, col.status + 1, n, 1).setValues(codes.map(function (c, i) { return [blank[i] ? '' : STATUS[c].label]; }));
  sheet.getRange(2, col.status + 1, n, 1).setBackgrounds(codes.map(function (c, i) { return [blank[i] ? null : STATUS[c].color]; }));
  sheet.getRange(2, col.checked_at + 1, n, 1).setValues(codes.map(function (c, i) { return [blank[i] ? '' : now]; }));

  var summary = {};
  codes.forEach(function (c, i) { if (!blank[i]) summary[c] = (summary[c] || 0) + 1; });
  var text = Object.keys(summary).map(function (c) { return STATUS[c].label + ' ' + summary[c]; }).join(' · ');
  if (summary.unknown && typeof YouTube === 'undefined') text += ' — เปิด Services → YouTube Data API v3 เพื่อผลที่แม่นกว่า';
  if (lastCheckError_) text += ' — YouTube API error: ' + lastCheckError_.slice(0, 200);
  console.log('checkAll result: ' + JSON.stringify(summary) + (lastCheckError_ ? ' — last API error: ' + lastCheckError_ : ''));
  toast_('ตรวจเสร็จ: ' + text);
  return summary;
}

function installDailyCheck() {
  removeDailyCheck(true);
  ScriptApp.newTrigger('checkAll').timeBased().everyDays(1).atHour(6).create();
  toast_('ตั้งให้ตรวจอัตโนมัติทุกวันช่วง 06:00–07:00 แล้ว');
}

function removeDailyCheck(silent) {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'checkAll') ScriptApp.deleteTrigger(t);
  });
  if (silent !== true) toast_('ปิดการตรวจอัตโนมัติแล้ว');
}

/** เลือกฟังก์ชันนี้ในหน้า Apps Script แล้วกด "เรียกใช้" — ดูผลในบันทึกการดำเนินการ */
function diagnose() {
  console.log('Code.gs version: 2026-12-18b');
  console.log('YouTube advanced service: ' + (typeof YouTube === 'undefined' ? 'NOT added' : 'added'));
  var data = readSheet_(getSheet_());
  console.log('columns: ' + JSON.stringify(data.col) + ', rows: ' + data.rows.length);
  var id = '';
  for (var i = 0; i < data.rows.length && !id; i++) id = extractVideoId(data.rows[i][data.col.id]);
  console.log('first video id: ' + (id || '(none)'));
  if (!id || typeof YouTube === 'undefined') return;
  try {
    var res = YouTube.Videos.list('snippet,status,liveStreamingDetails', { id: id });
    var v = (res.items || [])[0];
    console.log('API ok, items: ' + (res.items || []).length + (v ? ', status: ' + statusFromApi(v) +
      ', liveBroadcastContent: ' + (v.snippet || {}).liveBroadcastContent + ', privacy: ' + (v.status || {}).privacyStatus : ''));
  } catch (e) {
    console.error('API call failed: ' + (e && e.stack || e));
  }
}

// ── Helpers (exported for tests) ─────────────────────────

/** รับลิงก์ YouTube ได้หลายรูปแบบ หรือ ID ล้วน คืนค่า ID 11 ตัว หรือ '' */
function extractVideoId(value) {
  var s = String(value == null ? '' : value).trim();
  if (/^[\w-]{11}$/.test(s)) return s;
  var m = s.match(/(?:[?&]v=|youtu\.be\/|\/(?:live|embed|shorts|v)\/)([\w-]{11})(?![\w-])/);
  return m ? m[1] : '';
}

var lastCheckError_ = '';

/** ตรวจผ่าน YouTube Data API v3 (Advanced Service) — คืน { id: code } */
function checkWithApi_(ids) {
  var out = {};
  for (var b = 0; b < ids.length; b += API_BATCH) {
    var chunk = ids.slice(b, b + API_BATCH);
    try {
      // ส่งแค่ id: maxResults ถูกเมินเมื่อใช้คู่กับ id (ตามเอกสาร videos.list)
      var res = YouTube.Videos.list('snippet,status,liveStreamingDetails', { id: chunk.join(',') });
      chunk.forEach(function (id) { out[id] = 'gone'; }); // ไม่อยู่ในผลลัพธ์ = ถูกลบหรือเป็นส่วนตัว
      (res.items || []).forEach(function (v) { out[v.id] = statusFromApi(v); });
    } catch (e) {
      lastCheckError_ = String(e && e.message || e);
      console.error('YouTube.Videos.list failed: ' + lastCheckError_);
      chunk.forEach(function (id) { out[id] = 'unknown'; });
    }
  }
  return out;
}

/** แปลงผลจาก videos.list หนึ่งรายการเป็น status code */
function statusFromApi(v) {
  var status = v.status || {}, snippet = v.snippet || {}, live = v.liveStreamingDetails || {};
  if (status.privacyStatus === 'private') return 'private';
  if (status.embeddable === false) return 'no_embed';
  if (snippet.liveBroadcastContent === 'live') return 'live';
  if (snippet.liveBroadcastContent === 'upcoming') return 'not_live';
  if (live.actualEndTime) return 'ended';
  return 'not_live';
}

/** สำรอง: อ่านหน้า watch ของ YouTube ทีละน้อย — คืน { id: code } */
function checkWithPages_(ids) {
  var out = {};
  for (var b = 0; b < ids.length; b += PAGE_BATCH) {
    if (b > 0) Utilities.sleep(1000);
    var chunk = ids.slice(b, b + PAGE_BATCH);
    var responses = UrlFetchApp.fetchAll(chunk.map(function (id) {
      return {
        url: 'https://www.youtube.com/watch?v=' + id + '&hl=en',
        muteHttpExceptions: true,
        headers: { 'Accept-Language': 'en-US,en;q=0.9' },
      };
    }));
    responses.forEach(function (res, k) {
      out[chunk[k]] = res.getResponseCode() === 200 ? parseStatus(res.getContentText()) : 'unknown';
    });
  }
  return out;
}

/** อ่านสถานะจากหน้า watch ของ YouTube */
function parseStatus(html) {
  var m = html.match(/"playabilityStatus":\{"status":"([A-Z_]+)"(?:,"reason":"([^"]*)")?/);
  if (!m) return 'unknown';
  var st = m[1], reason = m[2] || '';
  if (st === 'OK') {
    if (/"playableInEmbed":false/.test(html)) return 'no_embed';
    return /"isLiveNow":true/.test(html) ? 'live' : 'not_live';
  }
  if (st === 'LIVE_STREAM_OFFLINE') return 'not_live';
  if (st === 'LOGIN_REQUIRED') return /private/i.test(reason) ? 'private' : 'unknown';
  if (st === 'UNPLAYABLE') return /live stream recording/i.test(reason) ? 'ended' : 'unknown';
  if (st === 'ERROR') return 'removed';
  return 'unknown';
}

function getSheet_() {
  return SpreadsheetApp.getActiveSpreadsheet().getSheets()[0];
}

function readSheet_(sheet) {
  var values = sheet.getLastRow() > 0 ? sheet.getDataRange().getValues() : [];
  var header = values[0] || [];
  var col = {};
  header.forEach(function (h, i) {
    var key = String(h).trim().toLowerCase().replace(/\s+/g, '_');
    key = ALIASES[key] || key;
    if (COLUMNS.indexOf(key) >= 0 && col[key] == null) col[key] = i;
  });
  // ไม่มีหัวตารางที่รู้จัก → ใช้ตำแหน่งแบบเดิม A=id B=title C=city
  if (col.id == null) col = { id: 0, title: 1, city: 2 };
  return { col: col, rows: values.slice(1) };
}

function statusCode_(cell) {
  var s = String(cell == null ? '' : cell).trim();
  if (!s) return '';
  for (var code in STATUS) if (STATUS[code].label === s || code === s) return code;
  return '';
}

function isTicked_(v) {
  return v === true || /^(true|yes|1|x|✓)$/i.test(String(v).trim());
}

function toast_(msg) {
  try { SpreadsheetApp.getActiveSpreadsheet().toast(msg, 'Japan Live', 8); } catch (e) {}
  return msg;
}
