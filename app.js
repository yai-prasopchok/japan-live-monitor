const SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbw2M3MLnls1zD9pJSSgQ-7WLQaoaseAtuoLMNZyhAPs3fGU-URLidgM7nMPkJIaqBI0UA/exec';
const PREF_KEY = 'japan_live_prefs';
const VALID_ID = /^[\w-]{11}$/;
const ESC = { '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' };
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ESC[c]);

// HUBS / AREAS / AREA_ALIASES มาจาก areas.js
const areaOf = cam => AREAS[cam.area] || AREAS.other;
const hubOf = cam => HUBS[cam.hub] || HUBS.other;

// WMO weather code (Open-Meteo) → { icon: svgId, label }
const WX = {
  0:  { icon:'wx-sunny',         label:'แจ่มใส' },
  1:  { icon:'wx-sunny',         label:'ค่อนข้างแจ่มใส' },
  2:  { icon:'wx-partly-cloudy', label:'มีเมฆบางส่วน' },
  3:  { icon:'wx-cloudy',        label:'เมฆมาก' },
  45: { icon:'wx-fog',           label:'หมอก' },
  48: { icon:'wx-fog',           label:'หมอกน้ำค้างแข็ง' },
  51: { icon:'wx-drizzle',       label:'ฝนปรอยเล็กน้อย' },
  53: { icon:'wx-drizzle',       label:'ฝนปรอย' },
  55: { icon:'wx-drizzle',       label:'ฝนปรอยหนาแน่น' },
  56: { icon:'wx-drizzle',       label:'ฝนปรอยเยือกแข็ง' },
  57: { icon:'wx-drizzle',       label:'ฝนปรอยเยือกแข็ง' },
  61: { icon:'wx-rain',          label:'ฝนเล็กน้อย' },
  63: { icon:'wx-rain',          label:'ฝนปานกลาง' },
  65: { icon:'wx-rain',          label:'ฝนหนัก' },
  66: { icon:'wx-rain',          label:'ฝนเยือกแข็ง' },
  67: { icon:'wx-rain',          label:'ฝนเยือกแข็งหนัก' },
  71: { icon:'wx-snow',          label:'หิมะเล็กน้อย' },
  73: { icon:'wx-snow',          label:'หิมะ' },
  75: { icon:'wx-snow',          label:'หิมะหนัก' },
  77: { icon:'wx-snow',          label:'เกล็ดหิมะ' },
  80: { icon:'wx-rain',          label:'ฝนตกเป็นช่วง' },
  81: { icon:'wx-rain',          label:'ฝนตกเป็นช่วง' },
  82: { icon:'wx-rain',          label:'ฝนตกหนักเป็นช่วง' },
  85: { icon:'wx-snow',          label:'หิมะตกเป็นช่วง' },
  86: { icon:'wx-snow',          label:'หิมะตกหนักเป็นช่วง' },
  95: { icon:'wx-thunder',       label:'พายุฝนฟ้าคะนอง' },
  96: { icon:'wx-thunder',       label:'ฟ้าคะนอง มีลูกเห็บ' },
  99: { icon:'wx-thunder',       label:'ฟ้าคะนอง ลูกเห็บหนัก' },
};
const WEATHER_REFRESH_MS = 30 * 60 * 1000;

function wxHtml(w) {
  const info = WX[w.code] || { icon: 'wx-cloudy', label: '—' };
  // กลางคืนท้องฟ้าโปร่ง → ไอคอนพระจันทร์
  const icon = !w.isDay && info.icon === 'wx-sunny' ? 'wx-moon' : info.icon;
  return `<svg class="wicon" aria-hidden="true"><use href="#${icon}"/></svg><span class="wtemp">${w.temp}°</span><span>${info.label}</span>`;
}

let cameras = [];
let weatherCache = {};
let currentHub = 'all';   // 'all' | 'fav' | key ของ HUBS
let currentArea = '';     // '' = ทุกย่านในสนามบินนั้น | key ของ AREAS
let currentCols = 2;
let currentSort = 'default';
let searchQuery = '';
let currentView = 'grid';
let lastUpdated = null;
let favorites = new Set();

// ── 4. โหลด/บันทึก user preferences ──
function loadPrefs() {
  try {
    const p = JSON.parse(localStorage.getItem(PREF_KEY) || '{}');
    if (p.hub) setFilter(p.hub, p.area);
    else if (p.city) setFilter(p.city); // prefs รุ่นก่อนเก็บชื่อเมืองไว้ใน city
    if (Array.isArray(p.favs)) favorites = new Set(p.favs.filter(id => VALID_ID.test(id)));
    if ([2,3,4].includes(p.cols)) currentCols = p.cols;
    if (['default','az','za'].includes(p.sort)) currentSort = p.sort;
    document.getElementById('sort-select').value = currentSort;
    document.getElementById('mob-sort').value = currentSort;
    document.querySelectorAll('.col-btn').forEach(b => { b.classList.toggle('active', parseInt(b.dataset.cols) === currentCols); b.setAttribute('aria-pressed', String(parseInt(b.dataset.cols) === currentCols)); });
  } catch(e) {}
}

function savePrefs() {
  try { localStorage.setItem(PREF_KEY, JSON.stringify({ hub: currentHub, area: currentArea, cols: currentCols, sort: currentSort, favs: [...favorites] })); } catch(e) {}
}

// รับได้ทั้ง key สนามบิน ('sapporo'), key ย่าน ('niseko') หรือ 'all' / 'fav'
function setFilter(hub, area) {
  hub = String(hub || '').toLowerCase();
  area = String(area || '').toLowerCase();
  if (AREA_ALIASES[hub]) hub = AREA_ALIASES[hub];
  if (!HUBS[hub] && AREAS[hub]) { area = hub; hub = AREAS[hub].hub; }
  if (hub !== 'all' && hub !== 'fav' && !HUBS[hub]) return false;
  currentHub = hub;
  currentArea = AREAS[area] && AREAS[area].hub === hub ? area : '';
  return true;
}

// ลิงก์ตัวกรอง: #fly=sapporo&area=niseko
function filterHash() {
  if (!HUBS[currentHub]) return '';
  return `#fly=${currentHub}${currentArea ? `&area=${currentArea}` : ''}`;
}
function syncFilterHash() {
  if (lbCam) return; // ระหว่างเปิดกล้อง hash เป็น #cam=
  history.replaceState(null, '', location.pathname + location.search + filterHash());
}
function readFilterHash() {
  const m = location.hash.match(/^#fly=([\w-]+)(?:&area=([\w-]+))?$/);
  return m ? setFilter(m[1], m[2]) : false;
}

// ── Header offset ──
function updateHeaderOffset() {
  document.documentElement.style.setProperty('--header-h', document.getElementById('header').offsetHeight + 'px');
}
updateHeaderOffset();
window.addEventListener('resize', updateHeaderOffset);

// ── Clock ──
const jstFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Tokyo', hourCycle: 'h23',
  hour: '2-digit', minute: '2-digit', second: '2-digit',
  weekday: 'short', day: 'numeric', month: 'short', year: 'numeric',
});
function updateClock() {
  const p = Object.fromEntries(jstFormat.formatToParts(new Date()).map(x => [x.type, x.value]));
  document.getElementById('jst-clock').textContent = `${p.hour}:${p.minute}:${p.second}`;
  document.getElementById('jst-sub').textContent = `JST · ${p.weekday} ${p.day} ${p.month} ${p.year}`.toUpperCase();
}
updateClock();
setInterval(updateClock, 1000);

// ── 3. Auto refresh เมื่อ tab กลับมา active (threshold 5 นาที) ──
let lastLoadTime = Date.now();
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && cameras.length > 0) {
    if (Date.now() - lastLoadTime >= 5 * 60 * 1000) loadFromSheet();
    if (weatherLoadedAt && Date.now() - weatherLoadedAt >= WEATHER_REFRESH_MS) fetchWeather();
  }
});

function src(id) {
  return `https://www.youtube.com/embed/${id}?autoplay=1&mute=1&controls=0&loop=1&playlist=${id}&modestbranding=1`;
}

function setBadge(state, text) {
  const b = document.getElementById('source-badge');
  b.className = state;
  document.getElementById('source-text').textContent = text + (lastUpdated ? ` · ${lastUpdated}` : '');
}

// ── SKELETON ──
function showSkeleton() {
  document.getElementById('main').style.display = 'none';
  document.getElementById('map-view').classList.remove('active');
  const ss = document.getElementById('state-screen');
  ss.style.display = 'block';
  ss.innerHTML = [4,3,3].map(count => `
    <div class="skeleton-section">
      <div class="skeleton-city">
        <div class="skeleton-bar"></div>
        <div class="skeleton-name">
          <div class="skeleton-text" style="width:50px;height:10px"></div>
          <div class="skeleton-text" style="width:90px;height:18px;margin-top:3px"></div>
        </div>
      </div>
      <div class="skeleton-grid" style="grid-template-columns:repeat(${currentCols},1fr)">${Array(count).fill('<div class="skeleton-card"></div>').join('')}</div>
    </div>`).join('');
}

function showState(html) {
  document.getElementById('main').style.display = 'none';
  document.getElementById('map-view').classList.remove('active');
  const ss = document.getElementById('state-screen');
  ss.style.display = 'flex';
  ss.innerHTML = html;
}

function showMain() {
  const ss = document.getElementById('state-screen');
  ss.style.display = 'none';
  ss.innerHTML = '';
  if (currentView === 'map') {
    document.getElementById('main').style.display = 'none';
    document.getElementById('map-view').classList.add('active');
  } else {
    document.getElementById('main').style.display = 'block';
    document.getElementById('map-view').classList.remove('active');
  }
}

// ── fetch + timeout ──
async function fetchWithTimeout(url, ms = 10000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    clearTimeout(t); return res;
  } catch(e) {
    clearTimeout(t);
    if (e.name === 'AbortError') throw new Error('หมดเวลา — Sheet ตอบสนองช้าเกินไป (10s)');
    throw e;
  }
}

// ── 12. Weather (Open-Meteo ฟรี ไม่ต้อง key) — ทุกย่านที่มีกล้องในคำขอเดียว ──
let weatherTimer = null;
let weatherLoadedAt = 0;
async function fetchWeather() {
  const used = new Set(cameras.map(c => c.area));
  const cities = Object.entries(AREAS).filter(([k]) => k !== 'other' && used.has(k));
  if (!cities.length) return;
  const lat = cities.map(([, c]) => c.lat).join(',');
  const lon = cities.map(([, c]) => c.lon).join(',');
  try {
    const res = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,weather_code,is_day&timezone=Asia%2FTokyo`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const list = Array.isArray(data) ? data : [data];
    list.forEach((d, i) => {
      if (!d || !d.current || !cities[i]) return;
      weatherCache[cities[i][0]] = { temp: Math.round(d.current.temperature_2m), code: d.current.weather_code, isDay: d.current.is_day === 1 };
    });
    weatherLoadedAt = Date.now();
    renderWeatherBadges();
  } catch(e) {}
  clearTimeout(weatherTimer);
  weatherTimer = setTimeout(fetchWeather, WEATHER_REFRESH_MS);
}

function renderWeatherBadges() {
  document.querySelectorAll('.city-weather').forEach(el => {
    const key = el.dataset.city;
    const w = weatherCache[key];
    if (!w) return;
    el.innerHTML = wxHtml(w);
    el.style.opacity = '1';
  });
}

// ── แปลงข้อมูลจาก Sheet ──
// status มาจากเมนู "ตรวจสถานะกล้อง" ใน Sheet (apps-script/Code.gs); Sheet แบบเก่าไม่มีฟิลด์นี้ก็ใช้ได้
const DEAD_STATUS = new Set(['ended', 'private', 'removed', 'gone', 'no_embed', 'invalid']);
let hiddenInfo = { dead: 0, hidden: 0 };

function parseCameras(list) {
  let dead = 0, hidden = 0;
  const out = [];
  list.forEach(c => {
    const id = String(c.id ?? '').trim();
    if (!VALID_ID.test(id)) return;
    if (c.hidden === true) { hidden++; return; }
    const status = typeof c.status === 'string' ? c.status : '';
    if (DEAD_STATUS.has(status)) { dead++; return; }
    let area = String(c.city ?? '').trim().toLowerCase();
    if (AREA_ALIASES[area]) area = AREA_ALIASES[area];
    if (!AREAS[area]) area = 'other';
    const cam = { id, title: String(c.title ?? '').trim() || 'Live Camera', area, hub: AREAS[area].hub, status };
    const lat = Number(c.lat), lon = Number(c.lon);
    if (c.lat != null && c.lon != null && Number.isFinite(lat) && Number.isFinite(lon)) { cam.lat = lat; cam.lon = lon; }
    out.push(cam);
  });
  return { cameras: out, dead, hidden };
}

// ── Load ──
// แสดงรายการล่าสุดที่เก็บไว้ในเครื่องทันที แล้วค่อยอัปเดตจาก Sheet
const CACHE_KEY = 'japan_live_cameras';
let currentRaw = null;

function readCache() {
  try {
    const c = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
    return c && Array.isArray(c.cameras) ? c : null;
  } catch(e) { return null; }
}
function writeCache(raw) {
  try { localStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), cameras: raw })); } catch(e) {}
}
const hhmm = d => { const p = n => String(n).padStart(2,'0'); return `${p(d.getHours())}:${p(d.getMinutes())}`; };

function applyCameras(raw) {
  const parsed = parseCameras(raw);
  if (!parsed.cameras.length) return false;
  cameras = parsed.cameras;
  hiddenInfo = parsed;
  currentRaw = JSON.stringify(raw);
  showMain();
  buildFilters();
  renderView();
  return true;
}
function okBadge(prefix) {
  setBadge('ok', `${prefix} · ${cameras.length} กล้อง${hiddenInfo.dead ? ` · ซ่อน ${hiddenInfo.dead} ที่ดูไม่ได้` : ''}`);
}

async function loadFromSheet() {
  if (!cameras.length) {
    const cached = readCache();
    if (cached && applyCameras(cached.cameras)) {
      lastUpdated = hhmm(new Date(cached.at));
      fetchWeather();
      handleDeepLink(false);
    } else {
      showSkeleton();
    }
  }
  setBadge('loading', cameras.length ? 'กำลังอัปเดต...' : 'กำลังโหลด...');
  try {
    const res = await fetchWithTimeout(SCRIPT_URL);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (!data.cameras || !Array.isArray(data.cameras)) throw new Error('รูปแบบข้อมูลไม่ถูกต้อง');
    const firstLoad = !cameras.length;
    const changed = JSON.stringify(data.cameras) !== currentRaw;
    if (changed && !applyCameras(data.cameras)) throw new Error('ไม่พบข้อมูลกล้องใน Sheet');
    writeCache(data.cameras);
    lastUpdated = hhmm(new Date());
    lastLoadTime = Date.now();
    okBadge('Sheet');
    if (firstLoad) {
      showToast(`โหลดสำเร็จ ${cameras.length} กล้อง`);
      fetchWeather();
    } else if (changed) {
      showToast(`อัปเดตรายการกล้องแล้ว (${cameras.length} กล้อง)`);
    }
    handleDeepLink(true); // หลัง toast ด้านบน เพื่อไม่ให้ข้อความ "ไม่พบกล้อง" ถูกทับ
  } catch(e) {
    if (cameras.length) {
      setBadge('err', 'อัปเดตไม่สำเร็จ · ใช้รายการเดิม');
      handleDeepLink(true);
      showToast(`อัปเดตจาก Sheet ไม่สำเร็จ — ${e.message}`);
      return;
    }
    setBadge('err', 'โหลดไม่สำเร็จ');
    showState(`
      <svg class="ico-lg" style="color:var(--accent)"><use href="#ico-warning"/></svg>
      <div class="state-title">ดึงข้อมูลไม่สำเร็จ</div>
      <div class="state-sub">${esc(e.message)}<br><br>ตรวจสอบว่า Deploy ถูกต้องและ Who has access เป็น <strong>Anyone</strong></div>
      <button class="retry-btn" onclick="loadFromSheet()">ลองใหม่</button>`);
  }
}

// ── 9. Sort + Search filter ──
function getFilteredCameras() {
  let list = [...cameras];
  if (currentHub === 'fav') list = list.filter(c => favorites.has(c.id));
  else if (currentHub !== 'all') list = list.filter(c => c.hub === currentHub && (!currentArea || c.area === currentArea));
  if (searchQuery) {
    const q = searchQuery.toLowerCase();
    list = list.filter(c => {
      const a = areaOf(c), h = hubOf(c);
      return [c.title, a.th, a.en, h.th, h.en].some(s => s.toLowerCase().includes(q));
    });
  }
  if (currentSort === 'az') list.sort((a,b) => a.title.localeCompare(b.title));
  if (currentSort === 'za') list.sort((a,b) => b.title.localeCompare(a.title));
  return list;
}

function renderView() {
  if (currentView === 'map') { renderMap(); return; }
  render();
}

// ── 1. โหลด iframe เมื่อเข้าใกล้จอ และหยุดเมื่อพ้นจอ ──
// ใช้ observer ตัวเดียวและระยะเดียว ไม่งั้นการ์ดที่อยู่ระหว่างสองระยะจะค้างเป็นภาพนิ่ง
const cardObserver = new IntersectionObserver((entries) => {
  entries.forEach(entry => {
    const card = entry.target;
    const iframe = card.querySelector('iframe');
    if (!iframe) return;
    const loaded = card.classList.contains('loaded');
    if (entry.isIntersecting && !loaded) {
      iframe.src = card.dataset.src;
      card.classList.add('loaded');
    } else if (!entry.isIntersecting && loaded) {
      iframe.src = '';
      card.classList.remove('loaded');
    }
  });
}, { rootMargin: '200px' });

function thumbUrl(id) { return `https://i.ytimg.com/vi/${id}/mqdefault.jpg`; }

function render() {
  const main = document.getElementById('main');
  cardObserver.disconnect();
  main.innerHTML = '';
  const filtered = getFilteredCameras();
  const countEl = document.getElementById('search-count');

  if (searchQuery || currentSort !== 'default') {
    countEl.textContent = `${filtered.length} กล้อง`;
  } else {
    countEl.textContent = '';
  }

  if (filtered.length === 0) {
    main.innerHTML = `<div class="no-results">ไม่พบกล้องที่ตรงกับ "${esc(searchQuery)}"</div>`;
    return;
  }

  const order = Object.keys(AREAS); // เรียงตามสนามบินอยู่แล้วใน areas.js

  if (currentSort !== 'default' || searchQuery) {
    // flatten mode — ไม่แบ่งตามเมือง
    const grid = document.createElement('div');
    grid.className = 'cam-grid';
    grid.style.gridTemplateColumns = `repeat(${currentCols}, 1fr)`;
    filtered.forEach(cam => { grid.appendChild(makeCard(cam)); });
    main.appendChild(grid);
  } else {
    // แบ่งตามย่าน; หน้า "ทั้งหมด"/"โปรด" มีหัวข้อสนามบินคั่น
    const grouped = {};
    order.forEach(k => grouped[k] = []);
    filtered.forEach(c => { grouped[c.area].push(c); });
    const showHubHeads = !HUBS[currentHub];
    let lastHub = null;
    order.forEach(key => {
      const cams = grouped[key];
      if (!cams.length) return;
      const area = AREAS[key];
      const hub = HUBS[area.hub];
      if (showHubHeads && area.hub !== lastHub) {
        lastHub = area.hub;
        const n = filtered.filter(c => c.hub === area.hub).length;
        const head = document.createElement('h2');
        head.className = 'hub-heading';
        head.style.setProperty('--hub', hub.color);
        head.innerHTML = area.hub === 'other'
          ? `<span class="hub-name">อื่นๆ</span><span class="hub-count">${n} กล้อง</span>`
          : `<span class="hub-plane" aria-hidden="true">✈</span><span class="hub-name">บินลง${hub.th}</span><span class="hub-code">${hub.code}</span><span class="hub-count">${n} กล้อง</span>`;
        main.appendChild(head);
      }
      const sec = document.createElement('div');
      sec.className = 'city-section';
      sec.dataset.city = key;
      const wx = weatherCache[key];
      const wxBadge = key !== 'other' ? `<div class="city-weather" data-city="${key}" style="opacity:${wx?1:0}">${wx ? wxHtml(wx) : ''}</div>` : '';
      sec.innerHTML = `<div class="city-header"><div class="city-bar" style="background:${hub.color}"></div><div class="city-name-block"><span class="city-th">${area.th}</span><span class="city-en">${area.en}</span></div><span class="city-count">${cams.length} CAM</span><div class="city-spacer"></div>${wxBadge}</div><div class="city-divider"></div>`;
      const grid = document.createElement('div');
      grid.className = 'cam-grid';
      grid.style.gridTemplateColumns = `repeat(${currentCols}, 1fr)`;
      cams.forEach(cam => { grid.appendChild(makeCard(cam)); });
      sec.appendChild(grid);
      main.appendChild(sec);
    });
  }
}

function makeCard(cam) {
  const card = document.createElement('div');
  card.className = 'cam-card';
  card.dataset.src = src(cam.id);
  card.innerHTML = `
    <img class="cam-thumb" src="${thumbUrl(cam.id)}" alt="${esc(cam.title)}" loading="lazy" decoding="async">
    <div class="cam-fallback"><div class="cam-fallback-label">${esc(cam.title)}<br><span style="font-size:10px;color:var(--muted)">ไม่สามารถโหลดภาพได้</span></div></div>
    <iframe src="" title="${esc(cam.title)}" tabindex="-1" aria-hidden="true" allow="autoplay" allowfullscreen></iframe>
    <div class="thumb-play"><svg class="ico" style="width:18px;height:18px;color:#fff"><use href="#ico-play"/></svg></div>
    <div class="cam-overlay"></div>
    <div class="cam-bar">
      <span class="cam-label">${esc(cam.title)}${cam.status === 'not_live' ? '<span class="cam-tag">ไม่ได้ไลฟ์</span>' : ''}</span>
      <div class="cam-btns">
        <button class="cam-act cam-fav" title="กล้องโปรด" aria-label="กล้องโปรด" aria-pressed="false"><svg class="ico"><use href="#ico-star"/></svg></button>
        <button class="cam-act cam-expand" title="ขยาย" aria-label="เปิดกล้อง ${esc(cam.title)} เต็มจอ"><svg class="ico"><use href="#ico-expand"/></svg></button>
      </div>
    </div>`;
  const thumb = card.querySelector('.cam-thumb');
  const fallback = card.querySelector('.cam-fallback');
  thumb.addEventListener('load', () => thumb.classList.add('visible'));
  thumb.addEventListener('error', () => { thumb.style.display = 'none'; fallback.classList.add('show'); });
  card.querySelector('.cam-expand').addEventListener('click', e => { e.stopPropagation(); openLB(cam); });
  const favBtn = card.querySelector('.cam-fav');
  setFavButton(favBtn, favorites.has(cam.id));
  favBtn.addEventListener('click', e => { e.stopPropagation(); toggleFavorite(cam, favBtn); });
  card.addEventListener('click', () => openLB(cam));
  cardObserver.observe(card);
  return card;
}

// ── 11. Map view (Leaflet.js) ──
let leafletMap = null;
let leafletLoaded = false;

async function ensureLeaflet() {
  if (leafletLoaded) return;
  await new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js';
    s.onload = resolve;
    s.onerror = reject;
    document.head.appendChild(s);
  });
  leafletLoaded = true;
}

async function renderMap() {
  const filtered = getFilteredCameras();

  try {
    await ensureLeaflet();
  } catch(e) {
    document.getElementById('map-canvas').innerHTML = `<div style="display:flex;align-items:center;justify-content:center;height:100%;color:var(--muted);font-size:13px;">โหลดแผนที่ไม่สำเร็จ</div>`;
    return;
  }

  // สร้างหรือ reset map
  if (leafletMap) {
    leafletMap.remove();
    leafletMap = null;
  }
  document.getElementById('map-canvas').innerHTML = '';

  // zoomSnap 0.25: ญี่ปุ่นยาวแนวตั้ง ถ้าซูมได้แค่เลขเต็ม แผนที่จะถอยไปไกลจนเห็นจีนทั้งประเทศ
  leafletMap = L.map('map-canvas', { zoomControl: true, zoomSnap: 0.25 });
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '© OpenStreetMap',
    maxZoom: 18,
  }).addTo(leafletMap);

  // popup เรียกกล้องผ่าน index ใน mapCams
  const mapCams = [];
  window._mapOpenCam = idx => { if (mapCams[idx]) openLB(mapCams[idx]); };
  const camButton = (cam, label = cam.title) => { mapCams.push(cam); return `<button onclick="window._mapOpenCam(${mapCams.length - 1})">${esc(label)}</button>`; };
  const dotIcon = (color, size) => L.divIcon({
    className: '',
    html: `<div style="width:${size}px;height:${size}px;background:${color};border-radius:50%;border:2px solid rgba(255,255,255,0.6);box-shadow:0 0 6px ${color}88;"></div>`,
    iconSize: [size, size], iconAnchor: [size / 2, size / 2], popupAnchor: [0, -size / 2 - 3],
  });
  const points = [];

  // กล้องที่มี lat/lon ใน Sheet → หมุดตำแหน่งจริง
  filtered.filter(c => c.lat != null).forEach(cam => {
    const color = hubOf(cam).color;
    L.marker([cam.lat, cam.lon], { icon: dotIcon(color, 12), title: cam.title }).addTo(leafletMap)
      .bindPopup(`<strong>${esc(cam.title)}</strong>${areaOf(cam).th}${camButton(cam, 'ดูกล้อง')}`);
    points.push([cam.lat, cam.lon]);
  });

  // กล้องที่ไม่มีพิกัด → หมุดกลางย่าน หนึ่งหมุดต่อย่าน
  const grouped = {};
  Object.keys(AREAS).forEach(k => grouped[k] = []);
  filtered.forEach(c => grouped[c.area].push(c));
  Object.entries(AREAS).forEach(([key, area]) => {
    const cams = grouped[key].filter(c => c.lat == null);
    if (!cams.length) return;
    L.marker([area.lat, area.lon], { icon: dotIcon(HUBS[area.hub].color, key === 'other' ? 10 : 14), title: `${area.th} · ${cams.length} กล้อง` }).addTo(leafletMap)
      .bindPopup(`<strong>${area.th} · ${cams.length} กล้อง</strong>${cams.map(c => camButton(c)).join('')}`);
    points.push([area.lat, area.lon]);
  });

  if (points.length > 1) leafletMap.fitBounds(points, { padding: [40, 40], maxZoom: 13 });
  else leafletMap.setView(points[0] || [AREAS.other.lat, AREAS.other.lon], points.length ? 12 : 5);

  // รายการด้านล่างแผนที่
  const list = document.getElementById('map-list');
  list.innerHTML = '';
  Object.entries(AREAS).forEach(([key, area]) => {
    const cams = grouped[key];
    if (!cams.length) return;
    cams.forEach(cam => {
      const item = document.createElement('div');
      item.className = 'map-item';
      item.innerHTML = `<div><span class="map-item-city" style="background:${HUBS[area.hub].color}"></span><span class="map-item-title">${esc(cam.title)}</span></div><div class="map-item-loc">${area.th}</div>`;
      item.addEventListener('click', () => openLB(cam));
      list.appendChild(item);
    });
  });
}

// ── Filter bar ──
function applyFilterChange() {
  savePrefs();
  buildFilters();
  syncFilterHash();
  renderView();
}
document.getElementById('filter-bar').addEventListener('click', e => {
  const b = e.target.closest('.city-pill');
  if (!b) return;
  setFilter(b.dataset.city);
  applyFilterChange();
});
document.getElementById('area-bar').addEventListener('click', e => {
  const b = e.target.closest('.city-pill');
  if (!b) return;
  currentArea = b.dataset.area;
  applyFilterChange();
});

function makePill(attrs, label, pip, count, isActive, activeColor) {
  const b = document.createElement('button');
  b.className = 'city-pill' + (isActive ? ' active' : '');
  b.setAttribute('aria-pressed', String(isActive));
  Object.assign(b.dataset, attrs);
  if (isActive && activeColor) { b.style.borderColor = activeColor; b.style.color = activeColor; b.style.background = `${activeColor}14`; }
  b.innerHTML = `${pip ? `<span class="pip" style="background:${pip}"></span>` : ''}${label}<span style="color:var(--muted);font-size:10px;margin-left:3px">${count}</span>`;
  return b;
}

function buildFilters() {
  const bar = document.getElementById('filter-bar');
  // เก็บ search/sort/count ไว้ ลบแค่ปุ่มก่อน spacer
  const spacer = bar.querySelector('.ctrl-spacer');
  while (bar.firstChild && bar.firstChild !== spacer) bar.removeChild(bar.firstChild);

  // ตัวกรองที่บันทึกไว้ไม่มีกล้องแล้ว (หรือไม่มีกล้องโปรดเหลือ) → กลับไปหน้าทั้งหมด
  const favCount = cameras.filter(c => favorites.has(c.id)).length;
  if (currentHub === 'fav' ? !favCount : currentHub !== 'all' && !cameras.some(c => c.hub === currentHub)) { currentHub = 'all'; currentArea = ''; }
  if (currentArea && !cameras.some(c => c.area === currentArea)) currentArea = '';

  const pills = [];
  pills.push(makePill({ city: 'all' }, 'ทั้งหมด', '#fff', cameras.length, currentHub === 'all', null));
  if (favCount) pills.push(makePill({ city: 'fav' }, '★ โปรด', '#f0c040', favCount, currentHub === 'fav', '#f0c040'));
  const label = document.createElement('span');
  label.className = 'ctrl-label';
  label.textContent = '✈ บินลง';
  pills.push(label);
  Object.entries(HUBS).forEach(([k, h]) => {
    const n = cameras.filter(c => c.hub === k).length;
    if (!n) return;
    const p = makePill({ city: k }, h.th, h.color, n, currentHub === k, h.color);
    if (h.code) p.title = `บินลง${h.th} (${h.code})`;
    pills.push(p);
  });
  pills.reverse().forEach(p => bar.insertBefore(p, bar.firstChild));

  // แถวย่าน — แสดงเมื่อเลือกสนามบินที่มีกล้องมากกว่าหนึ่งย่าน
  const sub = document.getElementById('area-bar');
  sub.innerHTML = '';
  const hub = HUBS[currentHub];
  const areas = hub ? Object.entries(AREAS).filter(([k, a]) => a.hub === currentHub)
    .map(([k, a]) => [k, a, cameras.filter(c => c.area === k).length]).filter(([, , n]) => n) : [];
  sub.hidden = areas.length < 2;
  if (!sub.hidden) {
    sub.setAttribute('aria-label', `ย่านรอบ${hub.th}`);
    sub.appendChild(makePill({ area: '' }, `ทั้งหมดรอบ${hub.th}`, null, cameras.filter(c => c.hub === currentHub).length, !currentArea, hub.color));
    areas.forEach(([k, a, n]) => sub.appendChild(makePill({ area: k }, a.th, null, n, currentArea === k, hub.color)));
  }
  updateHeaderOffset();
}

// ── Columns ──
document.querySelectorAll('.col-btn').forEach(b => {
  b.addEventListener('click', () => {
    currentCols = parseInt(b.dataset.cols);
    document.querySelectorAll('.col-btn').forEach(x => { x.classList.toggle('active', x === b); x.setAttribute('aria-pressed', String(x === b)); });
    document.querySelectorAll('.cam-grid').forEach(g => g.style.gridTemplateColumns = `repeat(${currentCols}, 1fr)`);
    savePrefs();
  });
});

// ── View toggle ──
function setViewButtons() {
  [['btn-grid', 'grid'], ['btn-map', 'map']].forEach(([id, v]) => {
    const b = document.getElementById(id);
    b.classList.toggle('active', currentView === v);
    b.setAttribute('aria-pressed', String(currentView === v));
  });
}
document.getElementById('btn-grid').addEventListener('click', () => {
  currentView = 'grid';
  setViewButtons();
  showMain();
  renderView();
});
document.getElementById('btn-map').addEventListener('click', () => {
  currentView = 'map';
  setViewButtons();
  showMain();
  renderView();
});

// ── 9. Search ──
// หน่วง 200ms ไม่ให้สร้าง iframe ใหม่ทั้งหน้าทุกครั้งที่พิมพ์
let searchTimer;
function onSearchInput(value, otherId) {
  document.getElementById(otherId).value = value;
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    searchQuery = value.trim();
    renderView();
  }, 200);
}
document.getElementById('search-input').addEventListener('input', e => onSearchInput(e.target.value, 'mob-search'));
document.getElementById('mob-search').addEventListener('input', e => onSearchInput(e.target.value, 'search-input'));

// ── 9. Sort ──
document.getElementById('sort-select').addEventListener('change', e => {
  currentSort = e.target.value;
  document.getElementById('mob-sort').value = currentSort;
  savePrefs();
  renderView();
});
document.getElementById('mob-sort').addEventListener('change', e => {
  currentSort = e.target.value;
  document.getElementById('sort-select').value = currentSort;
  savePrefs();
  renderView();
});

// ── Lightbox ──
let lbCam = null;
function openLB(cam) {
  lbCam = cam;
  document.getElementById('lb-title').textContent = `${cam.title.toUpperCase()} · ${areaOf(cam).en}`;
  document.getElementById('lb-iframe').src = src(cam.id);
  if (!document.getElementById('lightbox').classList.contains('open')) lbReturnFocus = document.activeElement;
  document.getElementById('lightbox').classList.add('open');
  document.getElementById('lb-close').focus();
  history.replaceState(null, '', `#cam=${cam.id}`);
}
function closeLB() {
  lbCam = null;
  document.getElementById('lightbox').classList.remove('open');
  document.getElementById('lb-iframe').src = '';
  history.replaceState(null, '', location.pathname + location.search + filterHash());
  if (lbReturnFocus && document.contains(lbReturnFocus)) lbReturnFocus.focus();
  lbReturnFocus = null;
}

// ── ลิงก์ตรงไปที่กล้อง: #cam=<video id> ──
let deepLinkDone = false;
function handleDeepLink(final) {
  if (deepLinkDone) return;
  if (location.hash.startsWith('#fly=')) { deepLinkDone = true; return; } // ลิงก์ตัวกรอง อ่านไปแล้วตอนเริ่ม
  const m = location.hash.match(/^#cam=([\w-]{11})$/);
  if (!m) { deepLinkDone = true; return; }
  const cam = cameras.find(c => c.id === m[1]);
  if (cam) { deepLinkDone = true; openLB(cam); return; }
  if (final) {
    deepLinkDone = true;
    history.replaceState(null, '', location.pathname + location.search);
    showToast('ไม่พบกล้องจากลิงก์ — อาจถูกซ่อนหรือออฟไลน์แล้ว');
  }
}
window.addEventListener('hashchange', () => {
  if (readFilterHash()) { if (cameras.length) { savePrefs(); buildFilters(); renderView(); } return; }
  deepLinkDone = false; handleDeepLink(true);
});

document.getElementById('lb-share').addEventListener('click', async () => {
  if (!lbCam) return;
  const url = `${location.origin}${location.pathname}#cam=${lbCam.id}`;
  try {
    if (navigator.share && matchMedia('(pointer: coarse)').matches) {
      await navigator.share({ title: `${lbCam.title} · Japan Live`, url });
    } else {
      await navigator.clipboard.writeText(url);
      showToast('คัดลอกลิงก์กล้องแล้ว');
    }
  } catch(e) {
    if (e.name !== 'AbortError') showToast(url);
  }
});

// ── กล้องโปรด ──
function setFavButton(btn, on) {
  btn.classList.toggle('on', on);
  btn.setAttribute('aria-pressed', String(on));
  const label = on ? 'เอาออกจากกล้องโปรด' : 'เพิ่มเป็นกล้องโปรด';
  btn.title = label;
  btn.setAttribute('aria-label', label);
}
function toggleFavorite(cam, btn) {
  const on = !favorites.has(cam.id);
  if (on) favorites.add(cam.id); else favorites.delete(cam.id);
  setFavButton(btn, on);
  const inFavView = currentHub === 'fav';
  buildFilters(); // อาจพากลับไปหน้าทั้งหมดถ้าไม่เหลือกล้องโปรด
  savePrefs();
  if (inFavView) renderView();
  showToast(on ? `เพิ่ม ${cam.title} เป็นกล้องโปรดแล้ว` : `เอา ${cam.title} ออกจากกล้องโปรดแล้ว`);
}
document.getElementById('lb-close').addEventListener('click', closeLB);
document.getElementById('btn-refresh').addEventListener('click', () => loadFromSheet());

// lightbox: keep keyboard focus inside while open, give it back on close
let lbReturnFocus = null;
// guards at both ends catch focus leaving — also out of the cross-origin YouTube iframe,
// where our keydown handlers never see the Tab key
document.querySelectorAll('.lb-guard').forEach(g => g.addEventListener('focus', () => {
  const items = [...document.querySelectorAll('#lb-actions button, #lb-iframe')];
  (g.dataset.to === 'first' ? items[0] : items[items.length - 1]).focus();
}));
document.getElementById('lightbox').addEventListener('click', e => { if (e.target.id === 'lightbox') closeLB(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && document.getElementById('lightbox').classList.contains('open')) closeLB(); });

// ── Toast ──
let toastTimer;
function showToast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2800);
}

// ── Init ──
loadPrefs();
readFilterHash(); // ลิงก์ #fly= ชนะค่าที่บันทึกไว้
document.querySelectorAll('.col-btn').forEach(b => { b.classList.toggle('active', parseInt(b.dataset.cols) === currentCols); b.setAttribute('aria-pressed', String(parseInt(b.dataset.cols) === currentCols)); });
loadFromSheet();

// ── PWA Service Worker ──
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
