import AsyncStorage from '@react-native-async-storage/async-storage';
import { knownBrandsOf } from '../../../src/core/brandMatch';
import { distanceM, type LatLon } from '../../../src/core/geo';
import { GOOGLE_TTL_DAYS } from '../../../src/core/googlePlaces';
import { withHood } from '../../../src/core/readableName';
import { rightlyLabeled } from '../../../src/core/mislabeled';
import { savedEntries } from '../../../src/core/savedState';
import { mergeTilePlaces, tileOf, tilesAhead, type TilePlace } from '../../../src/core/placeTiles';
import type { CategoryId, Place, SpecificPlace } from '../../../src/core/types';
import { brandPlaces } from './brandPlaces';
import { googlePaused, pauseGoogle } from './googleQuota';
import { fetchWithin } from './net';
import { tripLog } from '../testing/tools';

/**
 * مصدر الأماكن: مربعات Google Places من السيرفر (`nearby-places-google`)، وأنت تسوق وفي المشوار التجريبي. قرار صاحب المشروع
 * (٨ ديسمبر ٢٠٢٦) بدل TomTom (`nearby-places` باقية على السيرفر). نفس الطلب والرد، فالرجوع لـ TomTom: الرابط ومدة الحفظ.
 */
export interface PlacesSource {
  near(me: LatLon, radiusM: number): Place[];
}


// ——— مربعات الأماكن ———

const URL = process.env.EXPO_PUBLIC_SUPABASE_URL;
const KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
/**
 * v2 (٢٧ ديسمبر ٢٠٢٦): البقالات صارت تنعرف من اسمها على السيرفر (`src/core/groceryName.ts`)، والمحفوظ في الجوال قبلها ناقصها.
 * الجوال يرجّع مناطقه من جدول السيرفر بدون طلبات Google.
 */
const STORE_KEY = 'alatareeq:places:google:v2';
const OLD_STORE_KEY = 'alatareeq:places:google:v1';
/** شروط Google: ٣٠ يوم بالكثير */
const TTL_MS = GOOGLE_TTL_DAYS * 86_400_000;
const FUNCTION = 'nearby-places-google';
/** أقصى مربعات×أنواع محفوظة في الجوال (الأقدم ينشال) */
const MAX_ENTRIES = 800;
/** ما نطلب مرتين ورا بعض لنفس المربعات والأنواع */
const ASK_GAP_MS = 20_000;

interface Entry {
  at: number;
  places: TilePlace[];
}

class TilePlaces implements PlacesSource {
  /** «1835:3112|pharmacy» ← أماكنه */
  private entries = new Map<string, Entry>();
  private merged: Place[] = [];
  private busy = false;
  private lastAsk = { key: '', at: 0 };
  private saveTimer: ReturnType<typeof setTimeout> | undefined;
  private loaded: Promise<void>;

  constructor() {
    this.loaded = this.load();
  }

  near(me: LatLon, radiusM: number): Place[] {
    return this.merged.filter((p) => distanceM(me, p) <= radiusM);
  }

  byId(id: string): Place | undefined {
    return this.merged.find((p) => p.id === id);
  }

  /**
   * يطلب من السيرفر المربعات اللي قدامك الناقصة لأنواع تذاكيرك. ما يوقف المحرك: الأماكن توصل بعدين
   * وتدخل من الموقع الجاي. بدون نت أو السيرفر ما رد: نكمل بالمحفوظ. `categories` مرتبة بالأكثر استخدامًا.
   */
  want(me: LatLon, heading: number | null, categories: CategoryId[]) {
    if (!URL || !KEY || !categories.length || this.busy) return;
    const now = Date.now();
    const tiles = tilesAhead(me.lat, me.lon, heading);
    const keys = tiles.flatMap((t) => categories.map((c) => `${t}|${c}`));
    const missing = keys.filter((k) => { const e = this.entries.get(k); return !e || now - e.at > TTL_MS; });
    tripLog.tiles(keys, missing);
    if (!missing.length) return;
    const key = missing.join(',');
    if (key === this.lastAsk.key && now - this.lastAsk.at < ASK_GAP_MS) return;
    this.lastAsk = { key, at: now };
    void (googlePaused() ? this.readSaved(missing) : this.fetch(missing, categories));
  }

  /** حد Google خلص: المربعات اللي عند السيرفر من قبل تنقرا من جدوله، فما توقف التنبيهات في منطقة معروفة */
  private async readSaved(missing: string[]) {
    this.busy = true;
    try {
      await this.loaded;
      const pairs = missing.map((k) => k.split('|') as [string, CategoryId]);
      let got = false;
      await this.readTable([...new Set(pairs.map(([t]) => t))], [...new Set(pairs.map(([, c]) => c))], (key, places, at) => {
        this.entries.set(key, { at, places });
        got = true;
      });
      if (got) { this.rebuild(); this.save(); }
    } finally {
      this.busy = false;
    }
  }

  // ——— «رايح لوجهة»: مربعات طريق كامل ———

  /** أماكن انقرت من جدول السيرفر لهالجلسة (محفوظة عنده، بدون طلبات Google). ما تنحفظ في الجوال عشان مشوار طويل ما يطرد مناطقك */
  private remote = new Map<string, TilePlace[]>();

  private placesOf(key: string): TilePlace[] | undefined {
    const e = this.entries.get(key);
    return e && Date.now() - e.at <= TTL_MS ? e.places : this.remote.get(key);
  }

  /** المحفوظ من هالمربعات، والمربعات اللي ناقصها نوع أو أكثر */
  known(tiles: string[], categories: CategoryId[]): { places: Place[]; missing: Set<string> } {
    const found: TilePlace[] = [];
    const missing = new Set<string>();
    for (const t of tiles) {
      for (const c of categories) {
        const list = this.placesOf(`${t}|${c}`);
        if (list) found.push(...list);
        else missing.add(t);
      }
    }
    return { places: withHood(mergeTilePlaces(rightlyLabeled(found), knownBrandsOf)), missing };
  }

  /** يقرأ الناقص من جدول `google_tiles` مباشرة: ما يصرف من طلبات Google أبد. `false` = بدون نت */
  async loadSaved(tiles: string[], categories: CategoryId[]): Promise<boolean> {
    await this.loaded;
    const need = [...this.known(tiles, categories).missing];
    if (!URL || !KEY || !need.length) return true;
    return this.readTable(need, categories, (key, places) => this.remote.set(key, places));
  }

  private async readTable(need: string[], categories: CategoryId[], row: (key: string, places: TilePlace[], at: number) => void): Promise<boolean> {
    // Supabase يرجّع ١٠٠٠ صف بالكثير لكل طلب
    const size = Math.min(80, Math.floor(900 / categories.length));
    const since = new Date(Date.now() - TTL_MS).toISOString();
    try {
      for (let i = 0; i < need.length; i += size) {
        const list = encodeURIComponent(need.slice(i, i + size).map((t) => `"${t}"`).join(','));
        const r = await fetchWithin(
          `${URL}/rest/v1/google_tiles?select=tile,category,places,fetched_at&tile=in.(${list})&category=in.(${categories.join(',')})&fetched_at=gte.${since}`,
          { headers: { apikey: KEY!, Authorization: `Bearer ${KEY}` } },
        );
        if (!r.ok) return false;
        for (const x of (await r.json()) as { tile: string; category: string; places: TilePlace[]; fetched_at: string }[]) {
          row(`${x.tile}|${x.category}`, (Array.isArray(x.places) ? x.places : []).filter((p) => p?.name && p.lat), Date.parse(x.fetched_at) || Date.now());
        }
      }
      return true;
    } catch {
      return false;
    }
  }

  /** يسأل Google عن مربعات (عن طريق السيرفر، ٨ طلبات بالكثير)، وتنحفظ مثل مربعات السواقة. `false` = ما وصل رد */
  async askFor(tiles: string[], categories: CategoryId[]): Promise<boolean> {
    if (!URL || !KEY || !tiles.length || !categories.length || googlePaused()) return false;
    // طلب السواقة شغال: ننتظره بدل ما نطلب معه
    for (let i = 0; this.busy && i < 40; i++) await new Promise((r) => setTimeout(r, 250));
    if (this.busy) return false;
    return this.fetch(tiles.flatMap((t) => categories.map((c) => `${t}|${c}`)), categories);
  }

  private async fetch(missing: string[], order: CategoryId[]): Promise<boolean> {
    this.busy = true;
    const started = Date.now();
    try {
      await this.loaded;
      const tiles = [...new Set(missing.map((k) => k.split('|')[0]))];
      const needed = new Set(missing.map((k) => k.split('|')[1]));
      const categories = order.filter((c) => needed.has(c));
      const r = await fetchWithin(`${URL}/functions/v1/${FUNCTION}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${KEY}`, apikey: KEY!, 'Content-Type': 'application/json' },
        body: JSON.stringify({ tiles, categories }),
      }, 30_000); // السيرفر يسأل Google لين ٨ مرات ورا بعض
      if (r.status === 429) pauseGoogle();
      if (!r.ok) {
        tripLog.request({ t: started, asked: missing, done: [], pending: missing.length, ok: false, ms: Date.now() - started });
        return false;
      }
      const j = (await r.json()) as { places?: TilePlace[]; done?: string[]; pending?: number; refused?: boolean };
      if (j.refused) pauseGoogle();
      tripLog.request({ t: started, asked: missing, done: j.done ?? [], pending: j.pending ?? 0, ok: true, ms: Date.now() - started });
      const now = Date.now();
      const byKey = new Map<string, TilePlace[]>((j.done ?? []).map((k) => [k, []]));
      for (const p of j.places ?? []) {
        // المكان داخل مربع واحد بس (السيرفر يفلتر)، فنرجّعه لمربعه ونوعه
        byKey.get(`${tileOf(p.lat, p.lon)}|${p.category}`)?.push(p);
      }
      for (const [k, places] of byKey) this.entries.set(k, { at: now, places });
      this.rebuild();
      this.save();
      return true;
    } catch {
      tripLog.request({ t: started, asked: missing, done: [], pending: missing.length, ok: false, ms: Date.now() - started });
      // بدون نت: نكمل بالمحفوظ ونحاول مع الموقع الجاي
      return false;
    } finally {
      this.busy = false;
    }
  }

  private rebuild() {
    if (this.entries.size > MAX_ENTRIES) {
      const oldest = [...this.entries.entries()].sort((a, b) => a[1].at - b[1].at).slice(0, this.entries.size - MAX_ENTRIES);
      for (const [k] of oldest) this.entries.delete(k);
    }
    this.merged = withHood(mergeTilePlaces(rightlyLabeled([...this.entries.values()].flatMap((e) => e.places)), knownBrandsOf));
  }

  private async load() {
    AsyncStorage.removeItem(OLD_STORE_KEY).catch(() => undefined);
    try {
      const raw = await AsyncStorage.getItem(STORE_KEY);
      if (!raw) return;
      const saved = savedEntries<Entry>(JSON.parse(raw));
      const now = Date.now();
      for (const [k, e] of saved) if (now - e.at <= TTL_MS && !this.entries.has(k)) this.entries.set(k, e);
      this.rebuild();
    } catch { /* تخزين تالف: نبدأ فاضي */ }
  }

  /** «احذف كل بياناتي»: المناطق اللي مريت فيها. جدول السيرفر يرجّعها بدون طلب Google */
  forget() {
    clearTimeout(this.saveTimer);
    this.entries.clear();
    this.remote.clear();
    this.rebuild();
    AsyncStorage.removeItem(STORE_KEY).catch(() => undefined);
  }

  private save() {
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      AsyncStorage.setItem(STORE_KEY, JSON.stringify([...this.entries.entries()])).catch(() => undefined);
    }, 2000);
  }
}

export const tilePlaces = new TilePlaces();

/** فرع مكان محفوظ قبل ما نحفظ الفرع مع التذكير */
export function branchOf(id: string): string | undefined {
  return (tilePlaces.byId(id) ?? brandPlaces.byId(id))?.branch;
}

/** فئات مكان محفوظ (وين خلّصت الغرض)، لفرز «تمت» بالفئة */
export function placeCategories(p: SpecificPlace): CategoryId[] | undefined {
  return (tilePlaces.byId(p.id) ?? brandPlaces.byId(p.id))?.categories;
}
