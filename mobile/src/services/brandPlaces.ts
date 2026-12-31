import AsyncStorage from '@react-native-async-storage/async-storage';
import { areaOf, pointsAhead, quarterOf } from '../../../src/core/brandAreas';
import { brandCore, brandFilter, knownBrand, sameWrittenKind, storeOptions, type StoreOption } from '../../../src/core/brandMatch';
import { cityOf, type City } from '../../../src/core/cities';
import { distanceM, type LatLon } from '../../../src/core/geo';
import { GOOGLE_TTL_DAYS, type BrandPlace } from '../../../src/core/googlePlaces';
import { splitCity } from '../../../src/core/parser';
import { hoodName, withHood } from '../../../src/core/readableName';
import { savedEntries } from '../../../src/core/savedState';
import type { CategoryId, Place, Reminder, Target } from '../../../src/core/types';
import { store } from '../state/store';
import { googlePaused, pauseGoogle } from './googleQuota';
import { tripLog } from '../testing/tools';

/**
 * فروع البراند بالاسم من Google (قرار صاحب المشروع ٢٤ ديسمبر ٢٠٢٦): «دونات من دانكن» يطلب دانكن بس، مو كل المقاهي. طلب واحد
 * لكل منطقة ≈ ١٢ كم، ولو وصلت حد الـ٢٠ طلب لربعها اللي أنت فيه. محفوظة في الجوال ٣٠ يوم (شروط Google)، والسيرفر ما يحفظها.
 */

export type BrandTarget = Extract<Target, { kind: 'brand' }>;

const URL = process.env.EXPO_PUBLIC_SUPABASE_URL;
const KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
const STORE_KEY = 'alatareeq:brands:google:v2';
/** قبل ما نعرف «دايت ون» = «دايت وان»: المنطقة الفاضية فيه ممكن غلط، فننسأل عنها من جديد */
const OLD_KEY = 'alatareeq:brands:google:v1';
const TTL_MS = GOOGLE_TTL_DAYS * 86_400_000;
const MAX_ENTRIES = 300;
/** مفتاح الفروع اللي طلعت من «تقصد كذا؟»، بدل رقم منطقة: ما يعني إن منطقة انسألت كاملة */
const FOUND = 'found';
/** طلب فشل (نت ضعيف): ما نعيده على طول */
const RETRY_MS = 60_000;
const TIMEOUT_MS = 10_000;
/** ما نعرف موقع المستخدم: وسط الرياض، وإلا Google يبحث حول السيرفر نفسه («دنكن» طلع في سويسرا) */
const NO_POSITION: LatLon = { lat: 24.7136, lon: 46.6753 };

interface Entry {
  at: number;
  /** وصل حد الـ٢٠: فيه فروع ما طلعت، فنطلب الربع */
  full: boolean;
  places: BrandPlace[];
}

type Answer = { places: BrandPlace[]; full: boolean };

/** سؤال واحد. `null` = بدون نت أو Google رفض */
async function ask(brand: { text: string; area: string } | { text: string; lat: number; lon: number }): Promise<Answer | null> {
  if (!URL || !KEY || googlePaused()) return null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const r = await fetch(`${URL}/functions/v1/nearby-places-google`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${KEY}`, apikey: KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ brand }),
      signal: ctrl.signal,
    });
    if (r.status === 429) pauseGoogle();
    if (!r.ok) return null;
    const j = (await r.json()) as Partial<Answer> | null;
    if (!Array.isArray(j?.places)) return null;
    // محل ناقص من السيرفر ما يوقف الباقي
    return { places: j.places.filter((p) => !!p?.name && Number.isFinite(p.lat) && Number.isFinite(p.lon)).map((p) => ({ ...p, categories: p.categories ?? [] })), full: !!j.full };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** وجهة بالاسم من Google («مطعم كذا»): طلب واحد، والأقرب أول. `null` = ما وصل رد */
export async function searchByName(text: string, me: LatLon | null): Promise<BrandPlace[] | null> {
  const p = me ?? NO_POSITION;
  return (await ask({ text, lat: p.lat, lon: p.lon }))?.places ?? null;
}

/** محل ممكن يقصده، ووين أقرب فروعه عشان يعرفه («حي الحزم، العقيق»). المعروف في القاموس بدون مكان (ما سألنا) */
export interface BrandOption {
  target: BrandTarget;
  where?: string;
  /** كم فرع طلع */
  count: number;
  /** مو نفس الاسم، بس يشبهه: نقول له «ما لقيناه بالضبط» */
  similar?: true;
}

/** `offline`: ما قدرنا نسأل. `none`: سألنا وما لقينا محل بهالاسم */
export type BrandLookup = BrandOption[] | 'offline' | 'none';

/** وين ندوّر: المدينة المكتوبة أول، ثم موقعه. `item`: فئات الغرض («بروست» ← مطعم)، ومحلاتها تطلع أول */
export interface LookupHint {
  me: LatLon | null;
  city?: City;
  item?: CategoryId[];
}

/** «ما لقينا»: ما نعيد السؤال على طول، بس ما نحفظه لين يقفل التطبيق (ممكن غيّر مكانه أو النتائج تغيرت) */
const NONE_MS = 5 * 60_000;

function whereOf(p: BrandPlace): string | undefined {
  const city = cityOf(p);
  return [hoodName(p.branch), city].filter((x, i, a) => x && a.indexOf(x) === i).join('، ') || undefined;
}

class BrandPlaces {
  /** «229:388|name:دانكن دونتس» ← فروعه */
  private entries = new Map<string, Entry>();
  private merged: Place[] = [];
  private busy = false;
  /** أسماء سألنا عنها من فتح التطبيق: نفس الاسم ما يصرف مرتين */
  private asked = new Map<string, { at: number; found: BrandOption[] | 'none' }>();
  private failedAt = new Map<string, number>();
  private saveTimer: ReturnType<typeof setTimeout> | undefined;
  private loaded = this.load();

  near(me: LatLon, radiusM: number): Place[] {
    return this.merged.filter((p) => distanceM(me, p) <= radiusM);
  }

  byId(id: string): Place | undefined {
    return this.merged.find((p) => p.id === id);
  }

  private fresh(key: string): Entry | undefined {
    const e = this.entries.get(key);
    return e && Date.now() - e.at <= TTL_MS ? e : undefined;
  }

  /** فروع البراندات اللي في تذاكيرك حول طريقك: طلب واحد في المرة، والباقي مع المواقع الجاية */
  want(me: LatLon, heading: number | null, rems: Reminder[]) {
    if (this.busy || googlePaused()) return;
    const now = Date.now();
    const brands = new Map<string, BrandTarget>();
    for (const r of rems) if (r.target?.kind === 'brand') brands.set(r.target.brandId, r.target);
    for (const b of brands.values()) {
      for (const p of pointsAhead(me.lat, me.lon, heading)) {
        const area = this.missingAt(p, b);
        const key = `${area}|${b.brandId}`;
        if (!area || now - (this.failedAt.get(key) ?? 0) < RETRY_MS) continue;
        void this.fetchArea(area, b, key);
        return;
      }
    }
  }

  /** المنطقة اللي ناقصة عند هالنقطة: كلها، أو ربعها لو المنطقة وصلت حد الـ٢٠. `null` = محفوظة */
  private missingAt(p: LatLon, b: BrandTarget): string | null {
    const area = areaOf(p.lat, p.lon);
    const whole = this.fresh(`${area}|${b.brandId}`);
    const need = !whole ? area : whole.full ? quarterOf(p.lat, p.lon) : null;
    return need && !this.fresh(`${need}|${b.brandId}`) ? need : null;
  }

  // ——— «رايح لوجهة»: فروع على طريق كامل ———

  all(): Place[] {
    return this.merged;
  }

  /** مناطق البراندات الناقصة على الطريق، بالدور بين البراندات عشان كل واحد ياخذ نصيبه من الطلبات */
  missingAlong(points: LatLon[], brands: BrandTarget[]): { area: string; b: BrandTarget }[] {
    const seen = new Set<string>();
    const out: { area: string; b: BrandTarget }[] = [];
    for (const p of points) {
      for (const b of brands) {
        const area = this.missingAt(p, b);
        const key = `${area}|${b.brandId}`;
        if (!area || seen.has(key)) continue;
        seen.add(key);
        out.push({ area, b });
      }
    }
    // المناطق الكاملة قبل الأرباع، عشان الطلبات القليلة تغطي الطريق كله
    return [...out.filter((x) => x.area.split(':').length < 3), ...out.filter((x) => x.area.split(':').length === 3)];
  }

  /**
   * يسأل عن المناطق الناقصة، طلب Google لكل منطقة و`max` بالكثير. يرجّع كم طلب انصرف. `enough`: لقينا فرع على الطريق، فما نكمّل
   * نسأل عن هالبراند
   */
  async askAlong(points: LatLon[], brands: BrandTarget[], max: number, enough: (b: BrandTarget) => boolean = () => false): Promise<number> {
    await this.loaded;
    let used = 0;
    const tried = new Set<string>();
    // نحسب الناقص من جديد بعد كل رد: المنطقة اللي وصلت حد الـ٢٠ (دانكن في وسط الرياض) ينقصها ربعها اللي على طريقك
    while (used < max && !googlePaused()) {
      const next = this.missingAlong(points, brands.filter((b) => !enough(b))).find((x) => !tried.has(`${x.area}|${x.b.brandId}`));
      if (!next) break;
      const { area, b } = next;
      tried.add(`${area}|${b.brandId}`);
      for (let i = 0; this.busy && i < 40; i++) await new Promise((r) => setTimeout(r, 250));
      if (this.busy) break;
      used++;
      await this.fetchArea(area, b, `${area}|${b.brandId}`);
    }
    return used;
  }

  private async fetchArea(area: string, b: BrandTarget, key: string) {
    this.busy = true;
    try {
      await this.loaded;
      if (this.fresh(key)) return;
      const got = await ask({ text: b.label, area });
      if (!got) { this.failedAt.set(key, Date.now()); return; }
      this.keep(key, b, got);
      tripLog.event(Date.now(), 'brand', `${b.label}: ${this.entries.get(key)!.places.length} فرع في المنطقة ${area}`);
    } finally {
      this.busy = false;
    }
  }

  private keep(key: string, b: BrandTarget, got: Answer) {
    const mine = brandFilter(b.brandId, b.label, b.keys);
    this.entries.set(key, { at: Date.now(), full: got.full, places: got.places.filter((p) => mine(p.name)) });
    this.rebuild();
    this.save();
  }

  /**
   * «تقصد كذا؟» لأي اسم كتبه المستخدم، سلسلة أو محل واحد في قرية. المعروف في القاموس أو اللي أكده قبل بدون طلب Google. غيره طلبين
   * بالكثير، والثاني لما الأول ما يعطي محل اسمه يبدأ باللي كتبه:
   * - كتب مدينة («في الباحة»): الاسم والمدينة حول وسطها، ثم الاسم لحاله حولها.
   * - نعرف موقعه: منطقته (١٢ كم، وتنحفظ فالسواقة هناك ما تصرف)، ثم السعودية كلها والأقرب أول.
   * - ما نعرف شي: السعودية كلها.
   * الفروع اللي طلعت تنحفظ، فـ«رايح لوجهة» يلقى محل بعيد عن أول الطريق بدون طلبات.
   */
  async lookup(raw: string, { me, city: said, item = [] }: LookupHint): Promise<BrandLookup> {
    const { name: text, city: written } = splitCity(raw.trim());
    const city = said ?? written;
    const known = knownBrand(text);
    if (known) return [{ target: { kind: 'brand', brandId: known.id, label: known.label }, count: 0 }];
    const core = brandCore(text);
    if (!core) return 'none';
    const area = !city && me ? areaOf(me.lat, me.lon) : undefined;
    const key = `${text}|${city?.name ?? area ?? ''}`;
    const before = this.asked.get(key);
    if (before && (before.found !== 'none' || Date.now() - before.at < NONE_MS)) return before.found;
    if (!city) {
      const { reminders, learned } = store.get();
      for (const { target: t } of [...reminders, ...Object.values(learned)]) {
        if (t?.kind === 'brand' && (t.label === text || t.keys?.includes(core)) && sameWrittenKind(t.label, text)) return [{ target: t, count: 0 }];
      }
    }

    const near = city ?? me ?? NO_POSITION;
    const at = { lat: near.lat, lon: near.lon };
    const first = await ask(city ? { text: `${text} ${city.name}`, ...at } : area ? { text, area } : { text, ...at });
    if (!first) return 'offline';
    // نفس الاسم، ثم كلماته بترتيب أو كتابة ثانية، ثم اللي يشبهه
    const rank = (list: StoreOption[]) => (!list.length ? 0 : list[0].similar ? 1 : list[0].exact ? 3 : 2);
    let options = storeOptions(text, first.places, at, item);
    let second: Answer | null = null;
    if (rank(options) < 3 && (city || area)) {
      second = await ask({ text, ...at });
      const more = second ? storeOptions(text, second.places, at, item) : [];
      if (rank(more) > rank(options)) options = more;
      if (!second && !options.length) return 'offline';
    }
    const found = options.map((o) => this.optionOf(o, area ? first : undefined, area, second ? { places: [...first.places, ...second.places], full: false } : first));
    this.asked.set(key, { at: Date.now(), found: found.length ? found : 'none' });
    return found.length ? found : 'none';
  }

  private optionOf(o: StoreOption<BrandPlace>, here: Answer | undefined, area: string | undefined, all: Answer): BrandOption {
    const target: BrandTarget = { kind: 'brand', brandId: `name:${o.label}`, label: o.label, keys: o.keys };
    if (here && area) this.keep(`${area}|${target.brandId}`, target, here);
    if (all !== here) this.keep(`${FOUND}|${target.brandId}`, target, all);
    return { target, count: o.places.length, where: o.places[0] && whereOf(o.places[0]), ...(o.similar ? { similar: true as const } : {}) };
  }

  private rebuild() {
    if (this.entries.size > MAX_ENTRIES) {
      const oldest = [...this.entries].sort((a, b) => a[1].at - b[1].at).slice(0, this.entries.size - MAX_ENTRIES);
      for (const [k] of oldest) this.entries.delete(k);
    }
    const byId = new Map<string, Place>();
    for (const [key, e] of this.entries) {
      const brandId = key.slice(key.indexOf('|') + 1);
      for (const p of e.places) {
        const have = byId.get(p.id);
        if (have) { if (!have.brands.includes(brandId)) have.brands.push(brandId); continue; }
        byId.set(p.id, { ...p, categories: [...p.categories], brands: [brandId] });
      }
    }
    this.merged = withHood([...byId.values()]);
  }

  private async load() {
    try {
      const now = await AsyncStorage.getItem(STORE_KEY);
      const saved = savedEntries<Entry>(JSON.parse(now ?? (await AsyncStorage.getItem(OLD_KEY)) ?? '[]'));
      if (now === null) AsyncStorage.removeItem(OLD_KEY).catch(() => undefined);
      for (const [k, e] of saved) {
        if (Date.now() - e.at > TTL_MS || this.entries.has(k) || (now === null && !e.places.length && k.includes('|name:'))) continue;
        // محفوظ قبل تضييق المطابقة: «حلويات جرير» تحت جرير
        const brandId = k.slice(k.indexOf('|') + 1);
        const mine = brandId.startsWith('name:') ? () => true : brandFilter(brandId, '');
        this.entries.set(k, { ...e, places: e.places.filter((p) => mine(p.name)) });
      }
      this.rebuild();
      if (now === null && this.entries.size) this.save();
    } catch { /* تخزين تالف: نبدأ فاضي */ }
  }

  /** «احذف كل بياناتي»: المحلات اللي كتبت أسماءها */
  forget() {
    clearTimeout(this.saveTimer);
    this.entries.clear();
    this.rebuild();
    AsyncStorage.removeItem(STORE_KEY).catch(() => undefined);
  }

  private save() {
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      AsyncStorage.setItem(STORE_KEY, JSON.stringify([...this.entries])).catch(() => undefined);
    }, 1000);
  }
}

export const brandPlaces = new BrandPlaces();
