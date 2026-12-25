import AsyncStorage from '@react-native-async-storage/async-storage';
import { areaOf, pointsAhead, quarterOf } from '../../../src/core/brandAreas';
import { brandCore, brandFilter, guessBrand, knownBrand } from '../../../src/core/brandMatch';
import { distanceM, type LatLon } from '../../../src/core/geo';
import { GOOGLE_TTL_DAYS, type BrandPlace } from '../../../src/core/googlePlaces';
import type { Place, Reminder, Target } from '../../../src/core/types';
import { store } from '../state/store';
import { googlePaused, pauseGoogle } from './googleQuota';
import { tripLog } from './tripLog';

/**
 * فروع البراند بالاسم من Google (قرار صاحب المشروع ٢٤ ديسمبر ٢٠٢٦): «دونات من دانكن» يطلب دانكن بس، مو كل المقاهي. طلب واحد
 * لكل منطقة ≈ ١٢ كم، ولو وصلت حد الـ٢٠ طلب لربعها اللي أنت فيه. محفوظة في الجوال ٣٠ يوم (شروط Google)، والسيرفر ما يحفظها.
 */

export type BrandTarget = Extract<Target, { kind: 'brand' }>;

const URL = process.env.EXPO_PUBLIC_SUPABASE_URL;
const KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
const STORE_KEY = 'alatareeq:brands:google:v1';
const TTL_MS = GOOGLE_TTL_DAYS * 86_400_000;
const MAX_ENTRIES = 300;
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
    const j = (await r.json()) as Partial<Answer>;
    return { places: j.places ?? [], full: !!j.full };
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

/** `offline`: ما قدرنا نسأل. `none`: سألنا وما لقينا محل بهالاسم */
export type BrandLookup = BrandTarget | 'offline' | 'none';

class BrandPlaces {
  /** «229:388|name:دانكن دونتس» ← فروعه */
  private entries = new Map<string, Entry>();
  private merged: Place[] = [];
  private busy = false;
  /** أسماء سألنا عنها من فتح التطبيق: نفس الاسم ما يصرف مرتين */
  private asked = new Map<string, BrandTarget | 'none'>();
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
   * «تقصد كذا؟» لاسم كتبه المستخدم. المعروف في القاموس أو اللي أكده قبل بدون طلب Google، وغيره طلب واحد في منطقتك (ونتيجته تنحفظ لو أكد،
   * فالسواقة هناك ما تصرف)، ولو ما لقى فيها طلب ثاني في السعودية كلها.
   */
  async lookup(text: string, me: LatLon | null): Promise<BrandLookup> {
    const known = knownBrand(text);
    if (known) return { kind: 'brand', brandId: known.id, label: known.label };
    const core = brandCore(text);
    const before = this.asked.get(core);
    if (before) return before;
    for (const { target: t } of store.get().reminders) if (t?.kind === 'brand' && t.keys?.includes(core)) return t;
    const area = me ? areaOf(me.lat, me.lon) : undefined;
    const wide = { text, lat: (me ?? NO_POSITION).lat, lon: (me ?? NO_POSITION).lon };
    let got = await ask(area ? { text, area } : wide);
    if (!got) return 'offline';
    let guess = guessBrand(text, got.places.map((p) => p.name));
    const here = !!area && !!guess;
    if (!guess && area) {
      got = await ask(wide);
      if (!got) return 'offline';
      guess = guessBrand(text, got.places.map((p) => p.name));
    }
    if (!guess) {
      this.asked.set(core, 'none');
      return 'none';
    }
    const target: BrandTarget = { kind: 'brand', brandId: `name:${guess.label}`, label: guess.label, keys: guess.keys };
    if (here) this.keep(`${area}|${target.brandId}`, target, got);
    this.asked.set(core, target);
    return target;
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
    this.merged = [...byId.values()];
  }

  private async load() {
    try {
      const saved = JSON.parse((await AsyncStorage.getItem(STORE_KEY)) ?? '[]') as [string, Entry][];
      for (const [k, e] of saved) if (Date.now() - e.at <= TTL_MS && !this.entries.has(k)) this.entries.set(k, e);
      this.rebuild();
    } catch { /* تخزين تالف: نبدأ فاضي */ }
  }

  private save() {
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      AsyncStorage.setItem(STORE_KEY, JSON.stringify([...this.entries])).catch(() => undefined);
    }, 1000);
  }
}

export const brandPlaces = new BrandPlaces();
