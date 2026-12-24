import { describe, expect, it } from 'vitest';
import { areaBounds, areaOf, isAreaId, pointsAhead, quarterOf } from './brandAreas';
import { brandFilter, guessBrand, isBrandName, knownBrand } from './brandMatch';
import { GOOGLE_NAMES } from './brandMatch.fixtures';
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
