// منسوخ من src/core/googleRoutes.ts بـ npm run functions. لا تعدّله هنا
/**
 * وقت الطريق من Google (Routes API، ‏`computeRoutes`) مع زحمة الحين. دالة `route-times` ترسل الطلب والمفتاح عندها، والتطبيق يرسل
 * النقاط بس. طلب Google واحد لكل طريق. شروط Google (بند 20.2) تمنع عرض نتايج Routes مع خريطة مو من Google، فالوقت ينعرض في «الطرق»
 * (بدون خريطة) وما نرسم خط Google على خريطة OpenStreetMap، وما نحفظه: يبقى في الذاكرة للمشوار الحالي بس.
 */

/** الطريق المباشر + ٣ طرق بالكثير */
export const MAX_ROUTES = 4;
/** البداية والوجهة و٩ محلات ونقطة مرور */
export const MAX_POINTS = 12;

export interface RoutePoint {
  lat: number;
  lon: number;
  /** رقم المكان عند Google، بدون `gp:` */
  id?: string;
  /** نقطة نمر منها عشان نلزم Google بهالطريق، بدون وقوف. `heading` اتجاه السير عندها */
  pass?: boolean;
  heading?: number;
}

export interface RouteTime {
  /** الوقت مع الزحمة الحين */
  sec: number;
  /** نفس الطريق بدون زحمة */
  freeSec: number;
  meters: number;
}

const num = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && v >= min && v <= max;

/** السعودية تقريبًا (نفس حدود دالة الأماكن) */
function readPoint(v: unknown): RoutePoint | null {
  const p = v as Partial<RoutePoint> | null;
  if (!p || !num(p.lat, 16, 33) || !num(p.lon, 34, 56)) return null;
  return {
    lat: p.lat, lon: p.lon,
    ...(typeof p.id === 'string' && /^[\w-]{10,200}$/.test(p.id) ? { id: p.id } : {}),
    ...(p.pass === true ? { pass: true, ...(num(p.heading, 0, 360) ? { heading: Math.round(p.heading) % 360 } : {}) } : {}),
  };
}

/** يقرأ طلب التطبيق. `null` = غلط أو برا السعودية أو أكثر من الحد: ما نسأل Google أبد */
export function readRoutes(v: unknown): RoutePoint[][] | null {
  if (!Array.isArray(v) || !v.length || v.length > MAX_ROUTES) return null;
  const out: RoutePoint[][] = [];
  for (const r of v) {
    if (!Array.isArray(r) || r.length < 2 || r.length > MAX_POINTS) return null;
    const points = r.map(readPoint);
    if (points.some((p) => !p)) return null;
    out.push(points as RoutePoint[]);
  }
  return out;
}

function waypoint(p: RoutePoint) {
  if (p.id && !p.pass) return { placeId: p.id };
  return {
    ...(p.pass ? { via: true } : {}),
    location: { latLng: { latitude: p.lat, longitude: p.lon }, ...(p.heading !== undefined ? { heading: p.heading } : {}) },
  };
}

export const ROUTE_FIELDS = 'routes.duration,routes.staticDuration,routes.distanceMeters';

export function routesBody(points: RoutePoint[]) {
  return {
    origin: waypoint(points[0]),
    destination: waypoint(points[points.length - 1]),
    ...(points.length > 2 ? { intermediates: points.slice(1, -1).map(waypoint) } : {}),
    travelMode: 'DRIVE',
    routingPreference: 'TRAFFIC_AWARE',
    languageCode: 'ar',
    regionCode: 'SA',
  };
}

const seconds = (v: unknown) => (typeof v === 'string' && /^\d+(\.\d+)?s$/.test(v) ? Math.round(parseFloat(v)) : null);

export function readAnswer(json: unknown): RouteTime | null {
  const r = (json as { routes?: { duration?: string; staticDuration?: string; distanceMeters?: number }[] } | null)?.routes?.[0];
  const sec = seconds(r?.duration);
  if (!r || sec === null) return null;
  return { sec, freeSec: seconds(r.staticDuration) ?? sec, meters: r.distanceMeters ?? 0 };
}

/** فيه فرق بين الوقتين ولو في طريق واحد: الزحمة داخلة فعلًا. متساويين كلهم: ما نقدر نقول «مع الزحمة» */
export function hasTraffic(times: (RouteTime | null)[]): boolean {
  return times.some((t) => !!t && t.sec !== t.freeSec);
}
