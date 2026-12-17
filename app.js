const SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbw2M3MLnls1zD9pJSSgQ-7WLQaoaseAtuoLMNZyhAPs3fGU-URLidgM7nMPkJIaqBI0UA/exec';
const PREF_KEY = 'japan_live_prefs';
const VALID_ID = /^[\w-]{11}$/;
const ESC = { '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' };
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ESC[c]);

const CITIES = {
  tokyo:    { th: 'โตเกียว',  en: 'TOKYO',    color: '#ff3b4e', lat: 35.6762, lon: 139.6503 },
  osaka:    { th: 'โอซาก้า',  en: 'OSAKA',    color: '#ff8c42', lat: 34.6937, lon: 135.5023 },
  kyoto:    { th: 'เกียวโต',  en: 'KYOTO',    color: '#f0c040', lat: 35.0116, lon: 135.7681 },
  hokkaido: { th: 'ฮอกไกโด',  en: 'HOKKAIDO', color: '#4ab0ff', lat: 43.0642, lon: 141.3469 },
  fukuoka:  { th: 'ฟุกุโอกะ', en: 'FUKUOKA',  color: '#a078f0', lat: 33.5904, lon: 130.4017 },
  nara:     { th: 'นารา',     en: 'NARA',     color: '#50c878', lat: 34.6851, lon: 135.8050 },
  other:    { th: 'อื่นๆ',    en: 'OTHER',    color: '#607080', lat: 36.2048, lon: 138.2529 },
};

// weather code → { icon: svgId, label }
const WX = {
  0:  { icon:'wx-sunny',        label:'แจ่มใส' },
  1:  { icon:'wx-sunny',        label:'แจ่มใส' },
  2:  { icon:'wx-partly-cloudy',label:'มีเมฆบาง' },
  3:  { icon:'wx-cloudy',       label:'มืดครึ้ม' },
  45: { icon:'wx-fog',          label:'หมอก' },
  48: { icon:'wx-fog',          label:'หมอก' },
  51: { icon:'wx-drizzle',      label:'ฝนปรอย' },
  53: { icon:'wx-drizzle',      label:'ฝนปรอย' },
  55: { icon:'wx-rain',         label:'ฝน' },
  61: { icon:'wx-rain',         label:'ฝน' },
  63: { icon:'wx-rain',         label:'ฝนหนัก' },
  65: { icon:'wx-thunder',      label:'ฝนหนักมาก' },
  71: { icon:'wx-snow',         label:'หิมะ' },
  73: { icon:'wx-snow',         label:'หิมะ' },
  75: { icon:'wx-snow',         label:'หิมะหนัก' },
  80: { icon:'wx-drizzle',      label:'ฝนฟ้า' },
  95: { icon:'wx-thunder',      label:'ฟ้าคะนอง' },
  99: { icon:'wx-thunder',      label:'ฝนฟ้าคะนอง' },
};

function wxHtml(code, temp) {
  const w = WX[code] || { icon: 'wx-cloudy', label: '—' };
  return `<svg class="wicon"><use href="#${w.icon}"/></svg><span class="wtemp">${temp}°</span><span>${w.label}</span>`;
}

let cameras = [];
let weatherCache = {};
let currentCity = 'all';
let currentCols = 2;
let currentSort = 'default';
let searchQuery = '';
let currentView = 'grid';
let lastUpdated = null;

// ── 4. โหลด/บันทึก user preferences ──
function loadPrefs() {
  try {
    const p = JSON.parse(localStorage.getItem(PREF_KEY) || '{}');
    if (p.city && (p.city === 'all' || CITIES[p.city])) currentCity = p.city;
    if ([2,3,4].includes(p.cols)) currentCols = p.cols;
    if (['default','az','za'].includes(p.sort)) currentSort = p.sort;
    document.getElementById('sort-select').value = currentSort;
    document.getElementById('mob-sort').value = currentSort;
    document.querySelectorAll('.col-btn').forEach(b => b.classList.toggle('active', parseInt(b.dataset.cols) === currentCols));
  } catch(e) {}
}

function savePrefs() {
  try { localStorage.setItem(PREF_KEY, JSON.stringify({ city: currentCity, cols: currentCols, sort: currentSort })); } catch(e) {}
}

// ── Header offset ──
function updateHeaderOffset() {
  document.documentElement.style.setProperty('--header-h', document.getElementById('header').offsetHeight + 'px');
}
updateHeaderOffset();
window.addEventListener('resize', updateHeaderOffset);

// ── Clock ──
function updateClock() {
  const jst = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Tokyo' }));
  const p = n => String(n).padStart(2,'0');
  document.getElementById('jst-clock').textContent = `${p(jst.getHours())}:${p(jst.getMinutes())}:${p(jst.getSeconds())}`;
  const days = ['SUN','MON','TUE','WED','THU','FRI','SAT'];
  const mos  = ['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'];
  document.getElementById('jst-sub').textContent = `JST · ${days[jst.getDay()]} ${jst.getDate()} ${mos[jst.getMonth()]} ${jst.getFullYear()}`;
}
updateClock();
setInterval(updateClock, 1000);

// ── 3. Auto refresh เมื่อ tab กลับมา active (threshold 5 นาที) ──
let lastLoadTime = Date.now();
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && cameras.length > 0) {
    if (Date.now() - lastLoadTime >= 5 * 60 * 1000) loadFromSheet();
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

// ── 12. Weather (Open-Meteo ฟรี ไม่ต้อง key) ──
async function fetchWeather() {
  const cities = Object.entries(CITIES).filter(([k]) => k !== 'other');
  await Promise.all(cities.map(async ([key, c]) => {
    try {
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${c.lat}&longitude=${c.lon}&current=temperature_2m,weathercode&timezone=Asia%2FTokyo`;
      const res = await fetch(url);
      const data = await res.json();
      weatherCache[key] = { temp: Math.round(data.current.temperature_2m), code: data.current.weathercode };
    } catch(e) {}
  }));
  renderWeatherBadges();
}

function renderWeatherBadges() {
  document.querySelectorAll('.city-weather').forEach(el => {
    const key = el.dataset.city;
    const w = weatherCache[key];
    if (!w) return;
    el.innerHTML = wxHtml(w.code, w.temp);
    el.style.opacity = '1';
  });
}

// ── Load ──
async function loadFromSheet() {
  showSkeleton();
  setBadge('loading', 'กำลังโหลด...');
  try {
    const res = await fetchWithTimeout(SCRIPT_URL);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (!data.cameras || !Array.isArray(data.cameras)) throw new Error('รูปแบบข้อมูลไม่ถูกต้อง');
    cameras = data.cameras
      .map(c => {
        const city = String(c.city ?? '').trim().toLowerCase();
        return { id: String(c.id ?? '').trim(), title: String(c.title ?? '').trim() || 'Live Camera', city: CITIES[city] ? city : 'other' };
      })
      .filter(c => VALID_ID.test(c.id));
    if (!cameras.length) throw new Error('ไม่พบข้อมูลกล้องใน Sheet');
    const now = new Date();
    const p = n => String(n).padStart(2,'0');
    lastUpdated = `${p(now.getHours())}:${p(now.getMinutes())}`;
    setBadge('ok', `Sheet · ${cameras.length} กล้อง`);
    lastLoadTime = Date.now();
    showMain();
    buildFilters();
    renderView();
    showToast(`โหลดสำเร็จ ${cameras.length} กล้อง`);
    fetchWeather();
  } catch(e) {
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
  if (currentCity !== 'all') list = list.filter(c => c.city === currentCity);
  if (searchQuery) {
    const q = searchQuery.toLowerCase();
    list = list.filter(c => c.title.toLowerCase().includes(q) || (CITIES[c.city]?.th || '').includes(q) || (CITIES[c.city]?.en || '').toLowerCase().includes(q));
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

  const order = Object.keys(CITIES);

  if (currentSort !== 'default' || searchQuery) {
    // flatten mode — ไม่แบ่งตามเมือง
    const grid = document.createElement('div');
    grid.className = 'cam-grid';
    grid.style.gridTemplateColumns = `repeat(${currentCols}, 1fr)`;
    filtered.forEach(cam => { grid.appendChild(makeCard(cam)); });
    main.appendChild(grid);
  } else {
    // grouped by city
    const grouped = {};
    order.forEach(k => grouped[k] = []);
    filtered.forEach(c => { (grouped[CITIES[c.city] ? c.city : 'other']).push(c); });
    order.forEach(key => {
      const cams = grouped[key];
      if (!cams.length) return;
      const city = CITIES[key];
      const sec = document.createElement('div');
      sec.className = 'city-section';
      sec.dataset.city = key;
      const wx = weatherCache[key];
      const wxBadge = key !== 'other' ? `<div class="city-weather" data-city="${key}" style="opacity:${wx?1:0}">${wx ? wxHtml(wx.code, wx.temp) : ''}</div>` : '';
      sec.innerHTML = `<div class="city-header"><div class="city-bar" style="background:${city.color}"></div><div class="city-name-block"><span class="city-th">${city.th}</span><span class="city-en">${city.en}</span></div><span class="city-count">${cams.length} CAM</span><div class="city-spacer"></div>${wxBadge}</div><div class="city-divider"></div>`;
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
    <iframe src="" allow="autoplay" allowfullscreen></iframe>
    <div class="thumb-play"><svg class="ico" style="width:18px;height:18px;color:#fff"><use href="#ico-play"/></svg></div>
    <div class="cam-overlay"></div>
    <div class="cam-bar">
      <span class="cam-label">${esc(cam.title)}</span>
      <div class="cam-btns"><button class="cam-act" title="ขยาย"><svg class="ico"><use href="#ico-expand"/></svg></button></div>
    </div>`;
  const thumb = card.querySelector('.cam-thumb');
  const fallback = card.querySelector('.cam-fallback');
  thumb.addEventListener('load', () => thumb.classList.add('visible'));
  thumb.addEventListener('error', () => { thumb.style.display = 'none'; fallback.classList.add('show'); });
  card.querySelector('.cam-act').addEventListener('click', e => { e.stopPropagation(); openLB(cam); });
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

  const uniqueCities = [...new Set(filtered.map(c => c.city))];
  const bounds = uniqueCities.map(k => CITIES[k] || CITIES.other);
  const mlat = bounds.reduce((s,c) => s + c.lat, 0) / bounds.length;
  const mlon = bounds.reduce((s,c) => s + c.lon, 0) / bounds.length;
  const zoom = uniqueCities.length <= 1 ? 12 : uniqueCities.length <= 3 ? 8 : 6;

  leafletMap = L.map('map-canvas', { zoomControl: true }).setView([mlat, mlon], zoom);

  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '© OpenStreetMap',
    maxZoom: 18,
  }).addTo(leafletMap);

  // จัดกลุ่มกล้องตามเมือง — marker ต่อเมือง 1 อัน แสดงรายการกล้องใน popup
  const grouped = {};
  Object.keys(CITIES).forEach(k => grouped[k] = []);
  filtered.forEach(c => (grouped[c.city] || grouped['other']).push(c));

  Object.entries(CITIES).forEach(([key, city]) => {
    const cams = grouped[key];
    if (!cams.length || key === 'other') return;

    const icon = L.divIcon({
      className: '',
      html: `<div style="width:14px;height:14px;background:${city.color};border-radius:50%;border:2px solid rgba(255,255,255,0.6);box-shadow:0 0 6px ${city.color}88;"></div>`,
      iconSize: [14, 14],
      iconAnchor: [7, 7],
      popupAnchor: [0, -10],
    });

    const camLinks = cams.map((cam, i) =>
      `<button onclick="window._mapOpenCam(${i}, '${key}')">${esc(cam.title)}</button>`
    ).join('');

    const marker = L.marker([city.lat, city.lon], { icon }).addTo(leafletMap);
    marker.bindPopup(`<strong>${city.th} · ${cams.length} กล้อง</strong>${camLinks}`);
  });

  // other — marker แยกต่างหากได้ถ้ามีข้อมูล lat/lon
  const otherCams = grouped['other'];
  if (otherCams.length) {
    const icon = L.divIcon({
      className: '',
      html: `<div style="width:10px;height:10px;background:#607080;border-radius:50%;border:2px solid rgba(255,255,255,0.4);"></div>`,
      iconSize: [10, 10], iconAnchor: [5, 5], popupAnchor: [0, -8],
    });
    const camLinks = otherCams.map((cam, i) =>
      `<button onclick="window._mapOpenCam(${i}, 'other')">${esc(cam.title)}</button>`
    ).join('');
    L.marker([36.2048, 138.2529], { icon }).addTo(leafletMap)
      .bindPopup(`<strong>อื่นๆ · ${otherCams.length} กล้อง</strong>${camLinks}`);
  }

  // ฟังก์ชัน callback จาก popup
  window._mapOpenCam = (idx, cityKey) => {
    const cams = grouped[cityKey];
    if (cams && cams[idx]) openLB(cams[idx]);
  };

  // รายการด้านล่างแผนที่
  const list = document.getElementById('map-list');
  list.innerHTML = '';
  Object.entries(CITIES).forEach(([key, city]) => {
    const cams = grouped[key];
    if (!cams.length) return;
    cams.forEach(cam => {
      const item = document.createElement('div');
      item.className = 'map-item';
      item.innerHTML = `<div><span class="map-item-city" style="background:${city.color}"></span><span class="map-item-title">${esc(cam.title)}</span></div><div class="map-item-loc">${city.th}</div>`;
      item.addEventListener('click', () => openLB(cam));
      list.appendChild(item);
    });
  });
}

// ── Filter bar ──
document.getElementById('filter-bar').addEventListener('click', e => {
  const b = e.target.closest('.city-pill');
  if (!b) return;
  currentCity = b.dataset.city;
  savePrefs();
  buildFilters();
  renderView();
});

function buildFilters() {
  const bar = document.getElementById('filter-bar');
  // เก็บ search/sort/count ไว้
  const spacer = bar.querySelector('.ctrl-spacer');
  // ลบแค่ city pills (ก่อน spacer)
  while (bar.firstChild && bar.firstChild !== spacer) bar.removeChild(bar.firstChild);

  const mk = (city, label, pip, count, activeColor) => {
    const b = document.createElement('button');
    const isActive = currentCity === city;
    b.className = 'city-pill' + (isActive ? ' active' : '');
    b.dataset.city = city;
    if (isActive && activeColor) { b.style.borderColor = activeColor; b.style.color = activeColor; b.style.background = `${activeColor}14`; }
    b.innerHTML = `<span class="pip" style="background:${pip}"></span>${label}<span style="color:var(--muted);font-size:10px;margin-left:3px">${count}</span>`;
    return b;
  };

  const pills = [];
  pills.push(mk('all', 'ทั้งหมด', '#fff', cameras.length, null));
  Object.entries(CITIES).forEach(([k,v]) => {
    const n = cameras.filter(c => c.city === k).length;
    if (!n) return;
    pills.push(mk(k, v.th, v.color, n, v.color));
  });

  pills.reverse().forEach(p => bar.insertBefore(p, bar.firstChild));
}

// ── Columns ──
document.querySelectorAll('.col-btn').forEach(b => {
  b.addEventListener('click', () => {
    currentCols = parseInt(b.dataset.cols);
    document.querySelectorAll('.col-btn').forEach(x => x.classList.toggle('active', x === b));
    document.querySelectorAll('.cam-grid').forEach(g => g.style.gridTemplateColumns = `repeat(${currentCols}, 1fr)`);
    savePrefs();
  });
});

// ── View toggle ──
document.getElementById('btn-grid').addEventListener('click', () => {
  currentView = 'grid';
  document.getElementById('btn-grid').classList.add('active');
  document.getElementById('btn-map').classList.remove('active');
  showMain();
  renderView();
});
document.getElementById('btn-map').addEventListener('click', () => {
  currentView = 'map';
  document.getElementById('btn-map').classList.add('active');
  document.getElementById('btn-grid').classList.remove('active');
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
function openLB(cam) {
  document.getElementById('lb-title').textContent = `${cam.title.toUpperCase()} · ${(CITIES[cam.city]||CITIES.other).en}`;
  document.getElementById('lb-iframe').src = src(cam.id);
  document.getElementById('lightbox').classList.add('open');
}
function closeLB() {
  document.getElementById('lightbox').classList.remove('open');
  document.getElementById('lb-iframe').src = '';
}
document.getElementById('lb-close').addEventListener('click', closeLB);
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
document.querySelectorAll('.col-btn').forEach(b => b.classList.toggle('active', parseInt(b.dataset.cols) === currentCols));
loadFromSheet();

// ── PWA Service Worker ──
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
