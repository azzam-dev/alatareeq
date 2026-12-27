import type { LatLon } from './geo';
import { readableName } from './readableName';

/**
 * محلات ومعالم خريطة الاختيار من بلاط OpenFreeMap المتجهي (مخطط OpenMapTiles، طبقة `poi`). نقرا النقاط اللي لها اسم بس، والباقي نتخطاه.
 * صيغة البلاط: https://github.com/mapbox/vector-tile-spec/tree/master/2.1
 */
export interface MapPlace extends LatLon {
  name: string;
  emoji: string;
  /** «مطعم»، وفاضي لو ما نعرف نوعه */
  kind: string;
  /** الأصغر أهم: يطلع اسمه أول إذا ازدحمت الخريطة */
  rank: number;
}

export interface TileId { z: number; x: number; y: number }

/** البلاط فيه المحلات كلها من ١٤، وقبلها الأهم بس. قبل ١٢ ما نجيب شي */
const FULL = 14;
const LEAST = 12;

export interface MapView { zoom: number; south: number; west: number; north: number; east: number }

const tileX = (lon: number, z: number) => Math.floor(((lon + 180) / 360) * 2 ** z);
const tileY = (lat: number, z: number) => {
  const r = (lat * Math.PI) / 180;
  return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z);
};

/** البلاط اللي تحتاجه الخريطة الحين. فاضي لو هي بعيدة */
export function tilesFor(v: MapView, max = 16): TileId[] {
  if (v.zoom < LEAST) return [];
  const z = Math.min(FULL, Math.floor(v.zoom));
  const out: TileId[] = [];
  for (let x = tileX(v.west, z); x <= tileX(v.east, z); x++) {
    for (let y = tileY(v.north, z); y <= tileY(v.south, z); y++) out.push({ z, x, y });
  }
  return out.slice(0, max);
}

/** نوع المكان في البلاط ← [رمزه، اسمه بالعربي]. `subclass` أول، ثم `class` */
const KINDS: Record<string, [string, string]> = {
  mall: ['🛍️', 'مول'], supermarket: ['🛒', 'سوبرماركت'], grocery: ['🛒', 'بقالة'], convenience: ['🛒', 'بقالة'], bakery: ['🥖', 'مخبز'],
  restaurant: ['🍽️', 'مطعم'], fast_food: ['🍔', 'وجبات سريعة'], cafe: ['☕', 'مقهى'], ice_cream: ['🍦', 'آيسكريم'],
  pharmacy: ['💊', 'صيدلية'], hospital: ['🏥', 'مستشفى'], clinic: ['🏥', 'عيادة'], doctors: ['🏥', 'عيادة'], dentist: ['🦷', 'عيادة أسنان'],
  fuel: ['⛽', 'محطة وقود'], car: ['🚗', 'سيارات'], car_repair: ['🔧', 'ورشة'], bank: ['🏦', 'بنك'], atm: ['🏧', 'صراف'],
  lodging: ['🏨', 'فندق'], hotel: ['🏨', 'فندق'], school: ['🏫', 'مدرسة'], college: ['🎓', 'جامعة'], university: ['🎓', 'جامعة'], library: ['📚', 'مكتبة'], books: ['📚', 'مكتبة'],
  place_of_worship: ['🕌', 'مسجد'], park: ['🌳', 'حديقة'], garden: ['🌳', 'حديقة'], playground: ['🌳', 'حديقة'], theme_park: ['🎡', 'ملاهي'], stadium: ['🏟️', 'ملعب'], museum: ['🏛️', 'متحف'], attraction: ['📸', 'معلم'], cinema: ['🎬', 'سينما'],
  office: ['🏢', 'مكتب'], railway: ['🚇', 'محطة مترو'], post: ['📮', 'بريد'], police: ['🚓', 'شرطة'], town_hall: ['🏛️', 'جهة حكومية'],
  clothing_store: ['👕', 'ملابس'], hairdresser: ['💈', 'حلاق'], laundry: ['🧺', 'مغسلة'], fitness_centre: ['🏋️', 'نادي'], sports_centre: ['🏋️', 'نادي'], shop: ['🏬', 'محل'],
};

/** ما هي وجهة، وتزحم الخريطة */
const SKIP = new Set([
  'bus', 'gate', 'bollard', 'lift_gate', 'cycle_barrier', 'sally_port', 'swing_gate', 'entrance', 'parking', 'waste_basket', 'toilets',
  'subway_entrance', 'drinking_water', 'toll_booth', 'bicycle_parking', 'motorcycle_parking',
]);

/** معالم يدوّر عليها الناس: اسمها يطلع قبل المحلات الصغيرة */
const MAJOR = new Set(['mall', 'hospital', 'university', 'college', 'stadium', 'museum', 'supermarket', 'attraction']);

/** كثيرة ونادر تكون وجهة: ما تاخذ مكان اسم محل */
const MINOR = new Set(['park', 'garden', 'playground', 'place_of_worship', 'atm']);

class Reader {
  pos = 0;
  constructor(readonly b: Uint8Array, public end = b.length) {}
  varint(): number {
    let r = 0; let m = 1; let c: number;
    do { c = this.b[this.pos++]; r += (c & 0x7f) * m; m *= 128; } while (c & 0x80 && this.pos < this.end);
    return r;
  }
  /** يمر على حقول الرسالة، و`on` ترجع `true` لو قرت الحقل */
  each(on: (field: number) => boolean) {
    while (this.pos < this.end) {
      const key = this.varint();
      if (on(Math.floor(key / 8))) continue;
      const type = key & 7;
      if (type === 0) this.varint();
      else if (type === 1) this.pos += 8;
      else if (type === 5) this.pos += 4;
      else if (type === 2) { const n = this.varint(); this.pos += n; } else throw new Error('بلاط تالف');
    }
  }
  sub(): Reader { const n = this.varint(); const r = new Reader(this.b, this.pos + n); r.pos = this.pos; this.pos += n; return r; }
  text(): string { const r = this.sub(); return utf8(r.b, r.pos, r.end); }
  list(): number[] { const r = this.sub(); const out: number[] = []; while (r.pos < r.end) out.push(r.varint()); return out; }
}

/** `TextDecoder` ما هو مضمون في كل نسخ محرك الجوال */
function utf8(b: Uint8Array, from: number, to: number): string {
  let out = '';
  for (let i = from; i < to;) {
    const c = b[i++];
    if (c < 0x80) out += String.fromCharCode(c);
    else if (c < 0xe0) out += String.fromCharCode(((c & 0x1f) << 6) | (b[i++] & 0x3f));
    else if (c < 0xf0) out += String.fromCharCode(((c & 0x0f) << 12) | ((b[i++] & 0x3f) << 6) | (b[i++] & 0x3f));
    else out += String.fromCodePoint(((c & 0x07) << 18) | ((b[i++] & 0x3f) << 12) | ((b[i++] & 0x3f) << 6) | (b[i++] & 0x3f));
  }
  return out;
}

const zigzag = (n: number) => (n % 2 ? -(n + 1) / 2 : n / 2);

/** المحلات والمعالم اللي لها اسم في بلاطة وحدة */
export function readTile(bytes: Uint8Array, t: TileId): MapPlace[] {
  const out: MapPlace[] = [];
  const tile = new Reader(bytes);
  tile.each((field) => {
    if (field !== 3) return false;
    out.push(...readLayer(tile.sub(), t));
    return true;
  });
  return out;
}

function readLayer(r: Reader, t: TileId): MapPlace[] {
  let name = ''; let extent = 4096;
  const keys: string[] = []; const values: (string | number | null)[] = []; const features: Reader[] = [];
  r.each((f) => {
    if (f === 1) name = r.text();
    else if (f === 2) features.push(r.sub());
    else if (f === 3) keys.push(r.text());
    else if (f === 4) {
      const v = r.sub(); let got: string | number | null = null;
      v.each((k) => { if (k === 1) got = v.text(); else if (k === 4 || k === 5) got = v.varint(); else if (k === 6) got = zigzag(v.varint()); else return false; return true; });
      values.push(got);
    } else if (f === 5) extent = r.varint();
    else return false;
    return true;
  });
  if (name !== 'poi') return [];
  const out: MapPlace[] = [];
  for (const f of features) {
    let tags: number[] = []; let type = 0; let geo: number[] = [];
    f.each((k) => { if (k === 2) tags = f.list(); else if (k === 3) type = f.varint(); else if (k === 4) geo = f.list(); else return false; return true; });
    if (type !== 1 || geo.length < 3) continue;
    const p: Record<string, string | number | null> = {};
    for (let i = 0; i + 1 < tags.length; i += 2) p[keys[tags[i]]] = values[tags[i + 1]];
    const names = [p['name:ar'], p['name:nonlatin'], p.name, p['name:latin'], p['name:en']].filter(Boolean).map(String);
    const cls = String(p.class ?? ''); const sub = String(p.subclass ?? '');
    if (!names.length || SKIP.has(cls) || SKIP.has(sub)) continue;
    const kind = KINDS[sub] ?? KINDS[cls];
    const x = (t.x + zigzag(geo[1]) / extent) / 2 ** t.z; const y = (t.y + zigzag(geo[2]) / extent) / 2 ** t.z;
    out.push({
      // اسم بلغة ما تنقرا: الاسم الثاني لو له، وإلا نوعه
      name: names.map(readableName).find(Boolean) ?? kind?.[1] ?? 'مكان', emoji: kind?.[0] ?? '📌', kind: kind?.[1] ?? '',
      rank: (Number(p.rank) || 99) + (MAJOR.has(sub) || MAJOR.has(cls) ? -1000 : MINOR.has(sub) || MINOR.has(cls) ? 500 : 0),
      lat: (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI, lon: x * 360 - 180,
    });
  }
  return out;
}
