import { describe, expect, it } from 'vitest';
import { areaBounds, areaOf, isAreaId, pointsAhead, quarterOf } from './brandAreas';
import { brandFilter, guessBrand, isBrandName, knownBrand, knownBrandsOf, storeOptions } from './brandMatch';
import { BAHA_BROAST, GOOGLE_NAMES, LOCAL_STORES, TILE_NAMES } from './brandMatch.fixtures';
import { rankCategories } from './categoryUsage';
import type { CategoryId, Reminder } from './types';

describe('«تقصد كذا؟» من نتائج Google الحقيقية', () => {
  it('«دنكن» ← دانكن دونتس، بكل كتاباته والإنجليزي', () => {
    const g = guessBrand('دنكن', GOOGLE_NAMES['دنكن'])!;
    expect(g.label).toBe('دانكن دونتس');
    expect(g.keys).toContain('dunkin');
    // كل الـ٢٠ فرع له
    expect(GOOGLE_NAMES['دنكن'].filter((n) => !isBrandName(n, g.keys))).toEqual([]);
    expect(isBrandName("Dunkin'", g.keys)).toBe(true);
  });
  it('أي مقهى ثاني ومستودع البراند لا', () => {
    const g = guessBrand('دنكن', GOOGLE_NAMES['دنكن'])!;
    for (const n of ['ستاربكس', 'مستودع دنكن', 'كافيه دوز', 'Starbucks', 'مقهى']) expect(isBrandName(n, g.keys), n).toBe(false);
  });
  it('«ستاربكس» يمسك الفروع المكتوبة بالإنجليزي بس', () => {
    const g = guessBrand('ستاربكس', GOOGLE_NAMES['ستاربكس'])!;
    expect(g.label).toBe('ستاربكس');
    expect(GOOGLE_NAMES['ستاربكس'].every((n) => isBrandName(n, g.keys))).toBe(true);
  });
  it('«جرير» في الزلفي ما ينبه عند «مكتبة التيسير»', () => {
    const g = guessBrand('جرير', GOOGLE_NAMES['جرير'])!;
    expect(g.label).toBe('مكتبة جرير');
    for (const f of [(n: string) => isBrandName(n, g.keys), brandFilter('jarir', 'جرير')]) {
      expect(GOOGLE_NAMES['جرير'].filter((n) => !f(n))).toEqual(['مكتبة التيسير', 'مكتبة اي فور للقرطاسية']);
    }
  });
  it('كتابة ناقصة: الاسم المتكرر، والنتائج المتفرقة ما تعطي اقتراح', () => {
    expect(guessBrand('ماك', ['ماكدونالدز', 'ماكدونالدز', 'McDonald\'s - ماكدونالدز'])?.label).toBe('ماكدونالدز');
    expect(guessBrand('شي غريب', ['محل أ', 'محل ب', 'محل ج'])).toBeNull();
    expect(guessBrand('دنكن', [])).toBeNull();
    expect(guessBrand('مقهى', ['مقهى أ'])).toBeNull();
  });
  it('كل فرع باسم حيّه: ناخذ اسم البراند بس', () => {
    expect(guessBrand('دوز', ['كافيه دوز الملقا', 'كافيه دوز العليا'])?.label).toBe('كافيه دوز');
    // نتيجة فعلية: فرع واحد طابق باسم طويل
    expect(guessBrand('دنكن', ['دانكن افضل فرع فالقهوه'])?.label).toBe('دانكن');
  });
  it('حرف ساكن مختلف براند ثاني، والاسم القصير بالضبط', () => {
    expect(isBrandName('مطعم لوسين', ['لوزين'])).toBe(false);
    expect(isBrandName('مطعم البيك', ['بيك'])).toBe(true);
    expect(isBrandName('بوك', ['بيك'])).toBe(false);
  });
  it('المعروف من القاموس، وتذكير قديم بدون كتابات يطابق باسمه', () => {
    expect(knownBrand('الباندا')).toEqual({ id: 'panda', label: 'بنده' });
    expect(knownBrand('دنكن')).toBeNull();
    expect(brandFilter('name:دنكن', 'دنكن')('دانكن دونتس')).toBe(true);
  });
});

describe('مناطق البراند', () => {
  it('المنطقة وربعها يحتوون النقطة', () => {
    for (const [lat, lon] of [[24.7, 46.68], [26.3, 44.8], [21.5, 39.2]]) {
      for (const id of [areaOf(lat, lon), quarterOf(lat, lon)]) {
        expect(isAreaId(id)).toBe(true);
        const b = areaBounds(id);
        expect(lat >= b.south && lat <= b.north && lon >= b.west && lon <= b.east, id).toBe(true);
      }
      const a = areaBounds(areaOf(lat, lon));
      const q = areaBounds(quarterOf(lat, lon));
      expect((a.north - a.south) / (q.north - q.south)).toBeCloseTo(2);
      expect(q.south).toBeGreaterThanOrEqual(a.south);
      expect(q.north).toBeLessThanOrEqual(a.north + 1e-9);
    }
    expect(isAreaId('1:2:4')).toBe(false);
    expect(isAreaId('a:b')).toBe(false);
  });
  it('قدامك ٢٫٢ كم مع اتجاهك، وبدون اتجاه مكانك بس', () => {
    expect(pointsAhead(24.7, 46.68, null)).toHaveLength(1);
    const pts = pointsAhead(24.7, 46.68, 0);
    expect(pts).toHaveLength(4);
    expect(pts[1].lat - 24.7).toBeCloseTo(0.0198, 3);
    expect(pts.every((p) => p.lat >= 24.7)).toBe(true);
  });
});

describe('الفئات بالأكثر استخدامًا', () => {
  const r = (...categories: CategoryId[]) => ({ target: { kind: 'category', categories } }) as Reminder;
  it('أغلب تذاكيره بقالة ← البقالة أول', () => {
    const list = [r('fuel'), r('grocery'), r('grocery'), r('pharmacy', 'grocery'), r('pharmacy')];
    expect(rankCategories(['pharmacy', 'fuel', 'grocery'], list)).toEqual(['grocery', 'pharmacy', 'fuel']);
  });
  it('البراند ما ينحسب، والتعادل يبقى على ترتيبه', () => {
    const jarir = { target: { kind: 'brand', brandId: 'jarir', label: 'جرير' } } as Reminder;
    expect(rankCategories(['fuel', 'laundry'], [jarir])).toEqual(['fuel', 'laundry']);
  });
});

describe('البراند المعروف: اسمه بالضبط، مو أي محل فيه كلمته', () => {
  it('أسماء حقيقية من الأماكن المحفوظة', () => {
    for (const [name, brand] of TILE_NAMES) expect(knownBrandsOf([name]), name).toEqual(brand ? [brand] : []);
  });
  it('«جرير» ما يطابق محلات ثانية باسمه', () => {
    const jarir = brandFilter('jarir', 'جرير');
    for (const n of ['حلويات جرير', 'مطعم جرير', 'محطة جرير', 'تموينات جرير', 'جرير للعطور', 'كافيه دوز - جرير']) expect(jarir(n), n).toBe(false);
    for (const n of ['جرير', 'مكتبة جرير مخرج ١٠', 'الملقا | مكتبة جرير', 'Jarir Bookstore', 'مكتبة جرير للقرطاسية']) expect(jarir(n), n).toBe(true);
  });
  it('باقي البراندات', () => {
    for (const n of ['لولو للورود', 'لولو كافيه', 'العثيم مول', 'Danube Home', 'التميمي للمقاولات', 'نهدي كير', 'مطعم بنده']) expect(knownBrandsOf([n]), n).toEqual([]);
    for (const [n, id] of [['HyperPanda', 'panda'], ['Al Nahdi', 'nahdi'], ['بنده مول النخيل', 'panda'], ['IKEA ايكيا', 'ikea'], ['Starbucks Coffee', 'starbucks'], ['Lulu Hypermarket', 'lulu']]) {
      expect(knownBrandsOf([n]), n).toEqual([id]);
    }
  });
  it('كلام المستخدم: «حلويات جرير» مو جرير، والإنجليزي معروف', () => {
    expect(knownBrand('حلويات جرير')).toBeNull();
    expect(knownBrand('مكتبة جرير')?.id).toBe('jarir');
    expect(knownBrand('Panda')?.id).toBe('panda');
  });
});

describe('أي محل باسمه: اختيارات من نتائج Google', () => {
  const BAHA = { lat: 20.0129, lon: 41.4677 };
  const at = (names: string[]) => names.map((name, i) => ({ name, lat: 20 + i / 50, lon: 41.4 }));
  const labels = (q: string, names: string[], item: CategoryId[] = []) => storeOptions(q, at(names), BAHA, item).map((o) => o.label);

  it('«بروست الصفا» في الباحة: اختيار واحد بفروعه، والأقرب أول', () => {
    const [o, ...more] = storeOptions('بروست الصفا', BAHA_BROAST, BAHA);
    expect(more).toEqual([]);
    expect([o.label, o.exact, o.places.length]).toEqual(['بروست الصفا', true, 7]);
    expect(o.places[0]).toBe(BAHA_BROAST[0]);
    // وأنت تسوق ينبه عند فروعه بكل كتاباتها، حتى الإنجليزي والعربي بدون فاصل
    const mine = brandFilter(`name:${o.label}`, o.label, o.keys);
    expect(BAHA_BROAST.filter((p) => !mine(p.name)).map((p) => p.name)).toEqual(['بروست طازج الصفا']);
    expect(mine('بروست المروة')).toBe(false);
  });
  it('كتابة ثانية أو ترتيب ثاني يلقاه كمان', () => {
    for (const q of ['بروست الصفاء', 'برست الصفا', 'مطعم بروست الصفا', 'الصفا بروست', 'بروستد الصفا', 'Broast Al Safa']) {
      expect(storeOptions(q, BAHA_BROAST, BAHA)[0]?.label, q).toBe('بروست الصفا');
    }
    for (const n of ['الصفا بروست', 'مطعم الصفا بروست', 'بروستد الصفا', 'Broast Al Safa', 'مطاعم بروست الصفا']) expect(labels('بروست الصفا', [n]), n).toEqual([n]);
    expect(labels('انوفا', ['Innova Pharmacy', 'صيدلية بسمة'])).toEqual(['Innova Pharmacy']);
  });
  it('أسماء محلية من ثلاث مدن، كل واحد وسط الباقي', () => {
    const all = at(LOCAL_STORES.map(([n]) => n));
    for (const [name, typed] of LOCAL_STORES) {
      const found = storeOptions(typed, all, BAHA);
      const hit = found.find((o) => o.places.some((p) => p.name === name));
      expect(hit, `${typed} ← ${name}`).toBeDefined();
      expect(brandFilter(`name:${hit!.label}`, hit!.label, hit!.keys)(name), name).toBe(true);
    }
  });
  it('محلات مختلفة بنفس الاسم: يختار، ومحل الغرض أول', () => {
    const names = ['صيدلية الصفا', 'مطعم الصفا', 'مطعم الصفا الذهبي', 'بقالة الصفا'];
    expect(labels('الصفا', names)).toEqual(['صيدلية الصفا', 'مطعم الصفا', 'بقالة الصفا']);
    expect(labels('الصفا', names, ['restaurant'])[0]).toBe('مطعم الصفا');
    expect(labels('صيدلية الصفا', names)).toEqual(['صيدلية الصفا']);
    // اختار الصيدلية: المطعم بنفس الاسم ما ينبه
    const [o] = storeOptions('صيدلية الصفا', at(names), BAHA);
    expect(names.filter(brandFilter(`name:${o.label}`, o.label, o.keys))).toEqual(['صيدلية الصفا']);
  });
  it('محل ثاني يشبهه بكلمة ما ينعرض، واسم ثاني لنفس المحل ينعرض', () => {
    expect(labels('بروست المروة', ['بروست الصفا', 'بروست الصفا'])).toEqual([]);
    expect(labels('جرير', ['مكتبة التيسير', 'مكتبة اي فور'])).toEqual([]);
    expect(labels('كنتاكي', ['KFC', 'KFC'])).toEqual(['KFC']);
  });
});
