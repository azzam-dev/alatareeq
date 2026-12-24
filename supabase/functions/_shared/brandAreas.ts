// منسوخ من src/core/brandAreas.ts بـ npm run functions. لا تعدّله هنا
/**
 * البراند بالاسم من Google (قرار صاحب المشروع ٢٤ ديسمبر ٢٠٢٦): «دونات من دنكن» نطلب دانكن نفسه، مو كل المقاهي. طلب واحد لكل
 * منطقة ≈ ١٢ كم (Text Search يقبل مستطيل)، والنتائج محفوظة في الجوال ٣٠ يوم. لو المنطقة وصلت حد الـ٢٠ (دانكن وستاربكس في
 * وسط الرياض)، نطلب ربعها (≈ ٦ كم) اللي أنت فيه بس.
 */

/** ٠٫١٠٨° عرض و٠٫١٢° طول ≈ ١٢ كم (٨ × ٨ مربعات من `placeTiles.ts`) */
const AREA_LAT = 0.108;
const AREA_LON = 0.12;
/** كم قدامك نجيب المناطق: أبعد من نطاق التنبيه (١٫٨ كم) عشان النتيجة توصل قبل المحل */
const AREA_AHEAD_M = 2200;

export interface AreaBounds {
  south: number;
  west: number;
  north: number;
  east: number;
}

/** رقم المنطقة: «229:388» (صف:عمود) */
export function areaOf(lat: number, lon: number): string {
  return `${Math.floor(lat / AREA_LAT)}:${Math.floor(lon / AREA_LON)}`;
}

/** ربع المنطقة اللي فيه النقطة: «229:388:2» (٠ جنوب غرب، ١ جنوب شرق، ٢ شمال غرب، ٣ شمال شرق) */
export function quarterOf(lat: number, lon: number): string {
  const north = lat / AREA_LAT - Math.floor(lat / AREA_LAT) >= 0.5;
  const east = lon / AREA_LON - Math.floor(lon / AREA_LON) >= 0.5;
  return `${areaOf(lat, lon)}:${(north ? 2 : 0) + (east ? 1 : 0)}`;
}

const AREA_RE = /^-?\d{1,4}:-?\d{1,4}(:[0-3])?$/;

export function isAreaId(id: string): boolean {
  return AREA_RE.test(id);
}

export function areaBounds(id: string): AreaBounds {
  const [row, col, q] = id.split(':').map(Number);
  const south = row * AREA_LAT;
  const west = col * AREA_LON;
  if (q === undefined) return { south, west, north: (row + 1) * AREA_LAT, east: (col + 1) * AREA_LON };
  const s = south + (q >= 2 ? AREA_LAT / 2 : 0);
  const w = west + (q % 2 ? AREA_LON / 2 : 0);
  return { south: s, west: w, north: s + AREA_LAT / 2, east: w + AREA_LON / 2 };
}

/** النقاط اللي تهمنا: مكانك، و٢٫٢ كم قدامك ويمينها ويسارها (بدون اتجاه: مكانك بس). مناطقها هي اللي نطلبها */
export function pointsAhead(lat: number, lon: number, heading: number | null): { lat: number; lon: number }[] {
  const out = [{ lat, lon }];
  if (heading === null) return out;
  for (const turn of [0, -40, 40]) {
    const rad = ((heading + turn) * Math.PI) / 180;
    out.push({
      lat: lat + (AREA_AHEAD_M * Math.cos(rad)) / 111_320,
      lon: lon + (AREA_AHEAD_M * Math.sin(rad)) / (111_320 * Math.cos((lat * Math.PI) / 180)),
    });
  }
  return out;
}
