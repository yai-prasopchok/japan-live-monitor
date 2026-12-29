// หมวดกล้อง: "บินลงที่ไหน" (HUBS) → ย่านที่ไปต่อได้จากสนามบินนั้น (AREAS)
// คอลัมน์ city ใน Sheet ใส่ key ของ AREAS (เช่น fuji, niseko) — ย่านผูกกับสนามบินที่นี่ที่เดียว
// เพิ่มย่านใหม่: เพิ่มบรรทัดใน AREAS (lat/lon = จุดดึงพยากรณ์อากาศ) แล้วใส่ key เดียวกันใน Sheet

const HUBS = {
  tokyo:   { th: 'โตเกียว',   en: 'TOKYO',   code: 'NRT · HND', color: '#ff3b4e' },
  osaka:   { th: 'โอซาก้า',   en: 'OSAKA',   code: 'KIX',       color: '#ff8c42' },
  nagoya:  { th: 'นาโกย่า',   en: 'NAGOYA',  code: 'NGO',       color: '#f0c040' },
  sapporo: { th: 'ซัปโปโร',   en: 'SAPPORO', code: 'CTS',       color: '#4ab0ff' },
  fukuoka: { th: 'ฟุกุโอกะ',  en: 'FUKUOKA', code: 'FUK',       color: '#a078f0' },
  okinawa: { th: 'โอกินาว่า', en: 'OKINAWA', code: 'OKA',       color: '#2ec4b6' },
  sendai:  { th: 'เซนได',     en: 'SENDAI',  code: 'SDJ',       color: '#50c878' },
  other:   { th: 'อื่นๆ',     en: 'OTHER',   code: '',          color: '#607080' },
};

const AREAS = {
  // ✈ โตเกียว
  tokyo:           { hub: 'tokyo',   th: 'ใจกลางโตเกียว',             en: 'CENTRAL TOKYO',       lat: 35.6812, lon: 139.7671 },
  fuji:            { hub: 'tokyo',   th: 'ฟูจิ',                      en: 'MT FUJI',             lat: 35.4980, lon: 138.7690 },
  hakone_izu:      { hub: 'tokyo',   th: 'ฮาโกเนะ · อิซุ',            en: 'HAKONE · IZU',        lat: 35.2324, lon: 139.1069 },
  kamakura:        { hub: 'tokyo',   th: 'คามาคุระ · โยโกฮาม่า',      en: 'KAMAKURA · YOKOHAMA', lat: 35.3192, lon: 139.5467 },
  nikko:           { hub: 'tokyo',   th: 'นิกโก้',                    en: 'NIKKO',               lat: 36.7500, lon: 139.6000 },
  gunma:           { hub: 'tokyo',   th: 'คุซัตสึ · กุมมะ',           en: 'KUSATSU · GUNMA',     lat: 36.6220, lon: 138.5960 },
  nagano:          { hub: 'tokyo',   th: 'ฮาคุบะ · นากาโนะ',          en: 'HAKUBA · NAGANO',     lat: 36.6980, lon: 137.8620 },
  niigata:         { hub: 'tokyo',   th: 'นีงาตะ',                    en: 'NIIGATA',             lat: 37.9160, lon: 139.0360 },
  tokyo_more:      { hub: 'tokyo',   th: 'อื่นๆ รอบโตเกียว',          en: 'AROUND TOKYO',        lat: 35.7720, lon: 140.3920 },
  // ✈ โอซาก้า
  osaka:           { hub: 'osaka',   th: 'โอซาก้า',                   en: 'OSAKA',               lat: 34.6937, lon: 135.5023 },
  kyoto:           { hub: 'osaka',   th: 'เกียวโต',                   en: 'KYOTO',               lat: 35.0116, lon: 135.7681 },
  nara:            { hub: 'osaka',   th: 'นารา',                      en: 'NARA',                lat: 34.6851, lon: 135.8050 },
  kobe:            { hub: 'osaka',   th: 'โกเบ · อาวาจิ',             en: 'KOBE · AWAJI',        lat: 34.6901, lon: 135.1955 },
  wakayama:        { hub: 'osaka',   th: 'วากายามะ · ชิราฮามะ',       en: 'WAKAYAMA',            lat: 33.6800, lon: 135.3480 },
  chugoku:         { hub: 'osaka',   th: 'ฮิโรชิมะ · ชูโกกุ · ชิโกกุ', en: 'HIROSHIMA · CHUGOKU', lat: 34.3853, lon: 132.4553 },
  osaka_more:      { hub: 'osaka',   th: 'อื่นๆ รอบโอซาก้า',          en: 'AROUND OSAKA',        lat: 35.4100, lon: 134.5100 },
  // ✈ นาโกย่า
  nagoya:          { hub: 'nagoya',  th: 'นาโกย่า',                   en: 'NAGOYA',              lat: 35.1709, lon: 136.8815 },
  takayama:        { hub: 'nagoya',  th: 'ทาคายามะ · ฮิดะ',           en: 'TAKAYAMA · HIDA',     lat: 36.1461, lon: 137.2522 },
  kanazawa:        { hub: 'nagoya',  th: 'คานาซาวะ · โนโตะ · โฮคุริกุ', en: 'KANAZAWA · HOKURIKU', lat: 36.5613, lon: 136.6562 },
  alps:            { hub: 'nagoya',  th: 'ทาเตยามะ · คามิโคจิ · มัตสึโมโตะ', en: 'JAPAN ALPS',    lat: 36.5800, lon: 137.3800 },
  gifu_ski:        { hub: 'nagoya',  th: 'ลานสกีกิฟุ · ฟุกุอิ',        en: 'GIFU · FUKUI SKI',    lat: 35.9900, lon: 136.8800 },
  nagoya_more:     { hub: 'nagoya',  th: 'อื่นๆ รอบนาโกย่า',          en: 'AROUND NAGOYA',       lat: 34.7108, lon: 137.7261 },
  // ✈ ซัปโปโร
  sapporo:         { hub: 'sapporo', th: 'ซัปโปโร',                   en: 'SAPPORO',             lat: 43.0618, lon: 141.3545 },
  niseko:          { hub: 'sapporo', th: 'นิเซโกะ',                   en: 'NISEKO',              lat: 42.8600, lon: 140.7000 },
  hakodate:        { hub: 'sapporo', th: 'ฮาโกดาเตะ',                 en: 'HAKODATE',            lat: 41.7687, lon: 140.7288 },
  tokachi:         { hub: 'sapporo', th: 'โทคาจิ · ฝั่งตะวันออก',     en: 'TOKACHI · EAST',      lat: 42.9236, lon: 143.1966 },
  hokkaido_more:   { hub: 'sapporo', th: 'อื่นๆ ในฮอกไกโด',           en: 'MORE HOKKAIDO',       lat: 45.2420, lon: 141.2425 },
  // ✈ ฟุกุโอกะ
  fukuoka:         { hub: 'fukuoka', th: 'ฮากาตะ · เท็นจิน',          en: 'HAKATA · TENJIN',     lat: 33.5902, lon: 130.4017 },
  kyushu:          { hub: 'fukuoka', th: 'คุมาโมโตะ · นางาซากิ · โออิตะ', en: 'KUMAMOTO · NAGASAKI', lat: 32.8031, lon: 130.7079 },
  kagoshima:       { hub: 'fukuoka', th: 'คาโกชิมะ · ซากุระจิมะ',     en: 'KAGOSHIMA',           lat: 31.5966, lon: 130.5571 },
  // ✈ โอกินาว่า
  naha:            { hub: 'okinawa', th: 'นาฮะ',                      en: 'NAHA',                lat: 26.2124, lon: 127.6809 },
  okinawa_central: { hub: 'okinawa', th: 'โอนนะ · ชายหาดตอนกลาง',     en: 'ONNA · CENTRAL',      lat: 26.4970, lon: 127.8530 },
  okinawa_north:   { hub: 'okinawa', th: 'โมโตบุ · ตอนเหนือ',         en: 'MOTOBU · NORTH',      lat: 26.6950, lon: 127.8780 },
  okinawa_islands: { hub: 'okinawa', th: 'หมู่เกาะ มิยาโกะ · อิชิงากิ', en: 'ISLANDS',           lat: 24.8055, lon: 125.2812 },
  // ✈ เซนได
  sendai:          { hub: 'sendai',  th: 'เซนได · โทโฮคุ',            en: 'SENDAI · TOHOKU',     lat: 38.2682, lon: 140.8694 },
  fukushima:       { hub: 'sendai',  th: 'ฟุกุชิมะ · โออุจิจุกุ',     en: 'FUKUSHIMA',           lat: 37.3340, lon: 139.8610 },
  // ยังไม่จัดหมวด
  other:           { hub: 'other',   th: 'อื่นๆ',                     en: 'OTHER',               lat: 36.2048, lon: 138.2529 },
};

// ค่าจาก Sheet รุ่นก่อนที่ไม่ใช่ชื่อย่านแล้ว
const AREA_ALIASES = { hokkaido: 'sapporo' };
