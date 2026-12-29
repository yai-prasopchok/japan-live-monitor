# 🇯🇵 Japan Live Monitor

หน้าจอรวม live camera จากสถานที่ต่างๆ ในประเทศญี่ปุ่น สำหรับดูสภาพอากาศ ความหนาแน่นของผู้คน และบรรยากาศก่อนเดินทาง — เลือกสนามบินที่จะบินลง แล้วดูได้เลยว่าแต่ละย่านรอบๆ ตอนนี้เป็นยังไง

🔗 **[เปิดใช้งาน](https://yai-prasopchok.github.io/japan-live-monitor/)**

![Japan Live Monitor Screenshot](screenshot.jpg)

[![test](https://github.com/yai-prasopchok/japan-live-monitor/actions/workflows/test.yml/badge.svg)](https://github.com/yai-prasopchok/japan-live-monitor/actions/workflows/test.yml)

---

## Features

- ✈️ จัดกล้องตาม **สนามบินที่บินลง** (โตเกียว · โอซาก้า · นาโกย่า · ซัปโปโร · ฟุกุโอกะ · โอกินาว่า · เซนได) แล้วแยกย่อยเป็นย่านที่ไปต่อได้ เช่น บินลงโตเกียว → ฟูจิ, ฮาโกเนะ, ฮาคุบะ
- 🔗 ลิงก์ตรงไปที่ตัวกรอง เช่น `#fly=sapporo&area=niseko`
- 🟢 ซ่อนกล้องที่ไลฟ์จบ ถูกลบ หรือถูกตั้งเป็นส่วนตัวให้อัตโนมัติ (ตรวจจาก Google Sheet ทุกวัน)
- ★ กล้องโปรด และลิงก์ตรงไปที่กล้อง (`#cam=<video id>`) พร้อมปุ่มคัดลอก/แชร์ลิงก์
- 🌤 สภาพอากาศแต่ละย่านแบบ real-time อัปเดตทุก 30 นาที
- 🗺 Map view ปักหมุดตำแหน่งกล้องจริงเมื่อใส่ lat/lon ใน Sheet (ไม่ใส่ก็ปักกลางย่าน)
- ⚡ เปิดแล้วเห็นกล้องทันทีจากรายการที่เก็บไว้ในเครื่อง แล้วค่อยอัปเดตจาก Sheet
- 🕐 นาฬิกา Japan Standard Time (JST)
- 🔍 ค้นหากล้องและเรียงลำดับ (A-Z / Z-A)
- ⛶ คลิกขยายกล้องเต็มจอ
- ⏸ โหลดวิดีโอเฉพาะกล้องที่อยู่ใกล้จอ และหยุดเมื่อ scroll พ้นไป ประหยัด CPU
- 💾 จำตัวกรอง คอลัมน์ การเรียงลำดับ และกล้องโปรด
- ♿ ใช้ด้วยคีย์บอร์ดและ screen reader ได้ (ตรวจด้วย axe-core ทุกครั้งที่ push)
- 📱 รองรับมือถือ แท็บเล็ต และติดตั้งเป็นแอปได้ (PWA)

---

## ตั้งค่าครั้งแรก

### 1. สร้าง Google Sheet

สร้าง Google Sheet ใหม่ แถวที่ 1 เป็นหัวตาราง แล้วใส่กล้องตั้งแต่แถวที่ 2

| id | title | city |
|----|-------|------|
| https://www.youtube.com/watch?v=3Q5wZeTuttw | Shibuya Crossing | tokyo |
| bzn2QWfOLFY | Dotonbori Canal | osaka |

- **id** — วางลิงก์ YouTube ทั้งลิงก์ หรือ video ID 11 ตัวอักษรก็ได้ (รองรับ `watch?v=`, `youtu.be/`, `/live/`, `/embed/`, `/shorts/`)
- **city** — ชื่อย่าน เช่น `tokyo` · `fuji` · `kyoto` · `niseko` · `naha` (ตัวพิมพ์เล็ก/ใหญ่ได้หมด) รายการเต็มและสนามบินของแต่ละย่านอยู่ใน [`areas.js`](areas.js) ค่าที่ไม่รู้จักจะไปอยู่ "อื่นๆ" · ค่าเก่า `hokkaido` นับเป็น `sapporo`

คอลัมน์อื่นจะถูกเพิ่มให้เองในขั้นตอนที่ 4

### 2. ใส่ Apps Script

1. ใน Sheet ไปที่ **Extensions → Apps Script**
2. ลบโค้ดเดิมในไฟล์ `Code.gs` แล้ววางโค้ดทั้งหมดจาก [`apps-script/Code.gs`](apps-script/Code.gs)
3. **แนะนำ:** ที่แถบซ้ายกด **Services ➕ → YouTube Data API v3 → Add**
   ใช้ตรวจสถานะกล้องได้แม่นและไม่โดน YouTube บล็อก ใช้บัญชี Google ของคุณเอง ไม่ต้องมี API key
   (โควตาฟรี 10,000 หน่วย/วัน ตรวจ 50 กล้องใช้ 1 หน่วย)
4. กด **Save**

### 3. Deploy เป็น Web App

1. กด **Deploy → New deployment** → เลือก Type: **Web app**
2. Execute as: **Me** · Who has access: **Anyone**
3. กด **Deploy** อนุญาตสิทธิ์ตามที่ Google ถาม แล้ว copy URL ที่ได้

### 4. ตั้งค่า Sheet และเปิดการตรวจอัตโนมัติ

reload หน้า Sheet จะมีเมนู **🎥 Japan Live** ขึ้นมา

1. **ตั้งค่า Sheet** — เพิ่มคอลัมน์ `hide`, `status`, `checked_at`, `lat`, `lon` ต่อท้าย พร้อม dropdown ย่านและ checkbox (ข้อมูลเดิมไม่ถูกแก้)
2. **ตรวจสถานะกล้องทั้งหมดตอนนี้** — เขียนผลลงคอลัมน์ `status` พร้อมระบายสีแถว
3. **เปิดการตรวจอัตโนมัติทุกวัน** — ตรวจซ้ำทุกวันช่วง 06:00–07:00

### 5. ใส่ URL ใน app.js

เปิด `app.js` แล้วแก้บรรทัดแรก:

```javascript
const SCRIPT_URL = 'https://script.google.com/macros/s/.../exec';
```

push ขึ้น GitHub แล้วเปิด GitHub Pages ของ repo ได้เลย

---

## อัปเกรดจากเวอร์ชันเก่า (Sheet มีแค่ id / title / city)

หน้าเว็บเวอร์ชันใหม่ใช้กับ Apps Script ตัวเก่าได้ แต่จะยังไม่ซ่อนกล้องที่ตาย จนกว่าจะอัปเกรด:

1. **Extensions → Apps Script** → แทนที่โค้ดทั้งหมดด้วย [`apps-script/Code.gs`](apps-script/Code.gs) → เพิ่ม Service **YouTube Data API v3** (แนะนำ) → Save
2. **Deploy → Manage deployments** → กดดินสอ ✏️ → Version: **New version** → **Deploy**
   (วิธีนี้ URL เดิมไม่เปลี่ยน ไม่ต้องแก้ `app.js`)
3. reload Sheet แล้วทำขั้นตอนที่ 4 ด้านบน

---

## คอลัมน์ใน Sheet

ลำดับคอลัมน์สลับได้ ระบบอ่านจากชื่อหัวตาราง

| คอลัมน์ | ใครกรอก | ความหมาย |
|---------|---------|----------|
| `id` | คุณ | ลิงก์ YouTube หรือ video ID (บังคับ) |
| `title` | คุณ | ชื่อกล้อง |
| `city` | คุณ | ย่าน (dropdown) |
| `hide` | คุณ | ติ๊กเพื่อซ่อนกล้องจากหน้าเว็บโดยไม่ต้องลบแถว |
| `lat`, `lon` | คุณ (ไม่บังคับ) | พิกัดกล้อง ใช้ปักหมุดตำแหน่งจริงบนแผนที่ |
| `status` | สคริปต์ | 🟢 กำลังไลฟ์ · 🟡 ไม่ได้ไลฟ์ · 🔴 ไลฟ์จบแล้ว · 🔒 ส่วนตัว · ⚫ ถูกลบ · 🚫 ห้ามฝัง · ⚪ ตรวจไม่ได้ |
| `checked_at` | สคริปต์ | เวลาที่ตรวจล่าสุด |

หน้าเว็บจะซ่อนกล้องที่ติ๊ก `hide` และกล้องที่ status เป็น ไลฟ์จบ / ส่วนตัว / ถูกลบ / ห้ามฝัง
กล้องที่ "ไม่ได้ไลฟ์" ยังแสดงอยู่พร้อมป้ายกำกับ ส่วน "ตรวจไม่ได้" แสดงตามปกติ

**วิธีเพิ่มกล้องใหม่:** เพิ่มแถวใน Sheet เลือกย่านจาก dropdown ในคอลัมน์ `city` แล้วกดปุ่ม ↻ บนหน้าเว็บ

---

## สนามบินและย่าน

กล้องถูกจัดเป็น 2 ชั้น: **บินลงที่ไหน** (สนามบิน) → **ย่านที่ไปต่อได้** ใน Sheet ใส่แค่ชื่อย่าน ส่วนย่านไหนอยู่สนามบินไหนกำหนดไว้ใน [`areas.js`](areas.js) ที่เดียว

| ✈️ บินลง | ย่าน (ค่าในคอลัมน์ `city`) |
|---|---|
| โตเกียว (NRT · HND) | `tokyo` `fuji` `hakone_izu` `kamakura` `nikko` `gunma` `nagano` `niigata` `tokyo_more` |
| โอซาก้า (KIX) | `osaka` `kyoto` `nara` `kobe` `wakayama` `chugoku` `osaka_more` |
| นาโกย่า (NGO) | `nagoya` `takayama` `kanazawa` `alps` `gifu_ski` `nagoya_more` |
| ซัปโปโร (CTS) | `sapporo` `niseko` `hakodate` `tokachi` `hokkaido_more` |
| ฟุกุโอกะ (FUK) | `fukuoka` `kyushu` `kagoshima` |
| โอกินาว่า (OKA) | `naha` `okinawa_central` `okinawa_north` `okinawa_islands` |
| เซนได (SDJ) | `sendai` `fukushima` |

ย่านที่ยังไม่มีกล้องจะไม่แสดงบนหน้าเว็บ ค่าที่ไม่รู้จักจะไปอยู่ "อื่นๆ"

**เพิ่มย่านใหม่**

1. เพิ่มบรรทัดใน `AREAS` ของ [`areas.js`](areas.js) ใส่ `hub` (สนามบิน), ชื่อไทย/อังกฤษ และ `lat`/`lon` ของจุดที่ใช้ดึงสภาพอากาศ
2. เพิ่มชื่อเดียวกันในรายการ `AREAS` ของ [`apps-script/Code.gs`](apps-script/Code.gs) เพื่อให้ขึ้นใน dropdown แล้ววางโค้ดใหม่ใน Apps Script → Deploy เวอร์ชันใหม่ → กดเมนู **ตั้งค่า Sheet**
3. `npm test` จะเตือนถ้าสองรายการไม่ตรงกัน

**เพิ่มสนามบินใหม่:** เพิ่มใน `HUBS` ของ `areas.js` (ชื่อ, รหัสสนามบิน, สี) แล้วเพิ่มย่านของสนามบินนั้นตามขั้นตอนด้านบน

---

## ติดตั้งบนมือถือ (PWA)

**Android** — เปิด Chrome → กด ⋮ → Add to Home screen

**iOS** — เปิด Safari → กด Share → Add to Home Screen

---

## พัฒนาต่อ

ไม่มี build step แก้ไฟล์แล้วเปิดผ่าน static server ได้เลย เช่น `npx serve .`

```bash
npm install
npm test               # ทดสอบ apps-script/Code.gs (ไม่ต้องใช้เน็ต)
npm run test:browser   # ทดสอบหน้าเว็บ + accessibility ด้วย Google Chrome
```

GitHub Actions รันทั้งสองชุดทุกครั้งที่ push ขึ้น `main` และทุก pull request

### โครงสร้างไฟล์

```
japan-live-monitor/
├── index.html              # โครงหน้า + SVG icons
├── style.css
├── areas.js                # รายชื่อสนามบินและย่าน (ผูกย่านกับสนามบิน)
├── app.js                  # โค้ดหน้าเว็บทั้งหมด (SCRIPT_URL อยู่บรรทัดแรก)
├── sw.js                   # Service Worker (ไฟล์ของเว็บดึงจากเน็ตก่อน ออฟไลน์ใช้ cache)
├── manifest.json           # PWA manifest
├── apps-script/Code.gs     # วางใน Apps Script ของ Google Sheet
├── tests/                  # ชุดทดสอบ (ไม่ถูกใช้บนหน้าเว็บ)
├── icon-192.png, icon-512.png, icon-maskable-512.png
├── og-image.jpg            # ภาพตอนแชร์ลิงก์
├── screenshot.jpg
└── LICENSE
```

---

## Tech Stack

- **Frontend:** HTML, CSS, JavaScript (vanilla — ไม่มี build step)
- **Data source:** Google Sheets + Google Apps Script (+ YouTube Data API v3 สำหรับตรวจสถานะ)
- **Video:** YouTube embed
- **Weather:** [Open-Meteo](https://open-meteo.com/) (ฟรี ไม่ต้อง API key)
- **Map:** [Leaflet](https://leafletjs.com/) (โหลดจาก CDN เมื่อเปิด Map view) + OpenStreetMap tiles
- **Font:** Bebas Neue, Sarabun (Google Fonts)
- **Tests:** Node.js, Playwright, axe-core

---

## ข้อจำกัด

- กล้องต้องเป็น YouTube live stream ที่อนุญาตให้ฝังในเว็บอื่น
- ไลฟ์จบ ถูกตั้งเป็นส่วนตัว หรือถูกลบได้ตลอด — เปิดการตรวจอัตโนมัติไว้ แล้วหากล้องใหม่มาแทนตัวที่ซ่อนไป
- ถ้าไม่ได้เปิด YouTube Data API v3 สคริปต์จะอ่านหน้า YouTube แทน ซึ่งอาจโดนบล็อกชั่วคราวจนได้ "⚪ ตรวจไม่ได้" (กล้องเหล่านั้นจะยังแสดงอยู่)
- Apps Script มี [quota การใช้งานรายวัน](https://developers.google.com/apps-script/guides/services/quotas) — ใช้ส่วนตัวมักไม่ถึง
- ขณะโฟกัสอยู่ในวิดีโอ YouTube ปุ่ม Esc ปิดหน้าต่างไม่ได้ (YouTube รับปุ่มไว้เอง) ให้กด Tab ไปที่ปุ่มปิด
- PWA ต้องเสิร์ฟผ่าน HTTPS (GitHub Pages รองรับอยู่แล้ว)

---

## License

[MIT](LICENSE) — ภาพจากกล้องเป็นลิขสิทธิ์ของเจ้าของช่อง YouTube แต่ละช่อง
