import { describe, expect, it } from 'vitest';
import { distanceM } from './geo';
import {
  categoriesOfTypes, combineGoogleCategories, GOOGLE_MAX_TYPES, GOOGLE_TYPES, extraCategory, googleToBrand, googleToTile, googleTypesFor, searchCircle,
  type GooglePlace,
} from './googlePlaces';
import { CATEGORIES } from './lexicon';
import { TILE_SEARCH_RADIUS_M, tileBounds, tileCenter, tileOf } from './placeTiles';

// طريق الملك عبدالعزيز، الرياض
const LAT = 24.7745;
const LON = 46.6935;
const TILE = tileOf(LAT, LON);

describe('أنواع Google لكل فئة', () => {
  it('كل فئة لها أنواع، أو `null` (وين تنبه بدالها في `placeSource.test.ts`)', () => {
    for (const c of CATEGORIES) {
      expect(c.id in GOOGLE_TYPES, c.id).toBe(true);
      for (const t of GOOGLE_TYPES[c.id] ?? []) expect(t).toMatch(/^[a-z_]+$/);
    }
    expect(CATEGORIES.filter((c) => !GOOGLE_TYPES[c.id]).map((c) => c.id)).toEqual([
      'perfume', 'optician', 'produce', 'spices', 'fish', 'carpets', 'curtains', 'lighting', 'paint', 'kitchens', 'bags', 'print', 'medicalSupplies',
    ]);
  });
  it('فئة المكان من أنواعه', () => {
    expect(categoriesOfTypes(['hypermarket', 'supermarket', 'grocery_store', 'food_store', 'store'])).toEqual(['grocery']);
    expect(categoriesOfTypes(['pharmacy', 'drugstore', 'health', 'store'])).toEqual(['pharmacy']);
    // المخفية عند TomTom
    expect(categoriesOfTypes(['candy_store', 'food_store', 'store'])).toEqual(['sweets']);
    expect(categoriesOfTypes(['home_goods_store', 'store'])).toEqual(['houseware']);
    // هايبر فيه صيدلية، ومقهى يقدّم أكل
    expect(categoriesOfTypes(['hypermarket', 'pharmacy', 'store'])).toEqual(['pharmacy', 'grocery']);
    expect(categoriesOfTypes(['cafe', 'coffee_shop', 'restaurant', 'food'])).toEqual(['cafe', 'restaurant']);
    // الأنواع العامة ما تطابق شي
    expect(categoriesOfTypes(['store', 'point_of_interest', 'establishment'])).toEqual([]);
  });
  it('الأنواع بدون تكرار، و٥٠ بالكثير لكل سؤال', () => {
    expect(googleTypesFor(['pharmacy', 'grocery', 'perfume'])).toEqual([
      'pharmacy', 'drugstore', 'grocery_store', 'supermarket', 'hypermarket', 'discount_supermarket', 'convenience_store', 'market',
      'shopping_mall',
    ]);
    // الطلب الثاني لمنطقة مزحومة: البقالات بس
    expect(googleTypesFor(['grocery'], true)).toEqual(GOOGLE_TYPES.grocery);
    expect(googleTypesFor(['pharmacy', 'fuel'])).not.toContain('shopping_mall');
    const all = CATEGORIES.map((c) => c.id);
    const groups = combineGoogleCategories(all);
    expect(groups.length).toBeGreaterThan(1);
    for (const g of groups) expect(googleTypesFor(g).length).toBeLessThanOrEqual(GOOGLE_MAX_TYPES);
    // كل فئة لها أنواع موجودة في مجموعة، والعطور والنظارات لا
    expect(groups.flat().sort()).toEqual(all.filter((c) => GOOGLE_TYPES[c]).sort());
    expect(combineGoogleCategories(['grocery', 'pharmacy', 'fuel'])).toEqual([['grocery', 'pharmacy', 'fuel']]);
  });
});

describe('طلب واحد لكل مربع', () => {
  it('دائرة وحدة حول الوسط تغطي زوايا المربع', () => {
    const c = searchCircle(TILE);
    expect(c).toEqual({ ...tileCenter(TILE), radiusM: TILE_SEARCH_RADIUS_M });
    const b = tileBounds(TILE);
    for (const lat of [b.south, b.north]) for (const lon of [b.west, b.east]) expect(distanceM(c, { lat, lon })).toBeLessThanOrEqual(c.radiusM);
  });
  it('الطلب الثاني لأكثر فئة تستخدمها بس، ولما يوصل الـ٢٠ بس', () => {
    // العليا: ٥٩ محل (بقالة ٤٣) ← طلبين، مو ٩
    expect(extraCategory(['grocery', 'pharmacy', 'fuel', 'bookstore'], 20)).toBe('grocery');
    // واحد أغلب تذاكيره صيدلية
    expect(extraCategory(['pharmacy', 'grocery'], 20)).toBe('pharmacy');
    // الزلفي: ٥ محلات ← طلب واحد
    expect(extraCategory(['grocery', 'fuel'], 5)).toBeNull();
    expect(extraCategory(['grocery'], 20)).toBeNull();
  });
});

describe('البراند بالاسم من Google', () => {
  it('الفروع الشغالة بس وبدون تكرار، وتبقى حتى لو نوعها ما نعرفه', () => {
    const loc = { latitude: LAT, longitude: LON };
    const got = googleToBrand([
      { id: '1', displayName: { text: 'دانكن' }, location: loc, types: ['donut_shop', 'coffee_shop'], businessStatus: 'OPERATIONAL' },
      { id: '1', displayName: { text: 'دانكن' }, location: loc, types: ['coffee_shop'], businessStatus: 'OPERATIONAL' },
      { id: '2', displayName: { text: 'دانكن سكّر' }, location: loc, types: ['coffee_shop'], businessStatus: 'CLOSED_PERMANENTLY' },
      { id: '3', displayName: { text: 'محل بدون نوع' }, location: loc, types: ['store'], businessStatus: 'OPERATIONAL' },
    ]);
    expect(got.map((p) => [p.id, p.categories])).toEqual([['gp:1', ['cafe']], ['gp:3', []]]);
  });
});

describe('رد Google ← أماكن المربع', () => {
  const c = tileCenter(TILE);
  const at = (dLat: number, dLon = 0) => ({ latitude: c.lat + dLat, longitude: c.lon + dLon });
  const results: GooglePlace[] = [
    {
      id: 'a', displayName: { text: 'بنده' }, location: at(0.001), types: ['hypermarket', 'pharmacy', 'store'], businessStatus: 'OPERATIONAL',
      addressComponents: [
        { longText: 'طريق الملك عبدالعزيز', types: ['route'] },
        { longText: 'المصيف', types: ['sublocality_level_1', 'sublocality', 'political'] },
      ],
    },
    { id: 'b', displayName: { text: 'صيدلية النهدي' }, location: at(-0.002), types: ['pharmacy', 'health'], businessStatus: 'OPERATIONAL' },
    // نفس المكان من الطلبين
    { id: 'b', displayName: { text: 'صيدلية النهدي' }, location: at(-0.002), types: ['pharmacy', 'health'], businessStatus: 'OPERATIONAL' },
    // أي شك ما يطلع: مغلق نهائيًا، مغلق مؤقتًا، بيفتح بعدين، وبدون حالة
    { id: 'x1', displayName: { text: 'صيدلية سكّرت' }, location: at(0), types: ['pharmacy'], businessStatus: 'CLOSED_PERMANENTLY' },
    { id: 'x2', displayName: { text: 'بقالة تحت الصيانة' }, location: at(0), types: ['grocery_store'], businessStatus: 'CLOSED_TEMPORARILY' },
    { id: 'x3', displayName: { text: 'محطة جديدة' }, location: at(0), types: ['gas_station'], businessStatus: 'FUTURE_OPENING' },
    { id: 'x4', displayName: { text: 'محطة بدون حالة' }, location: at(0), types: ['gas_station'] },
    // برّا المربع (الدائرة أكبر منه)
    { id: 'c', displayName: { text: 'بقالة بعيدة' }, location: at(0.009), types: ['grocery_store'], businessStatus: 'OPERATIONAL' },
    // بدون اسم أو موقع
    { id: 'd', location: at(0), types: ['grocery_store'] },
    { id: 'e', displayName: { text: 'بدون موقع' }, types: ['grocery_store'] },
    // مطعم ما انطلب
    { id: 'f', displayName: { text: 'مطعم' }, location: at(0), types: ['restaurant'], businessStatus: 'OPERATIONAL' },
  ];

  it('كل فئة مطلوبة لها أماكنها، والفاضية تنحفظ فاضية، واللي فيه شك ما يطلع', () => {
    const got = googleToTile(results, TILE, ['grocery', 'pharmacy', 'fuel']);
    expect(got.get('grocery')).toEqual([
      { id: 'gp:a', name: 'بنده', lat: c.lat + 0.001, lon: c.lon, branch: 'المصيف', category: 'grocery' },
    ]);
    expect(got.get('pharmacy')!.map((p) => [p.id, p.branch])).toEqual([['gp:a', 'المصيف'], ['gp:b', undefined]]);
    expect(got.get('fuel')).toEqual([]);
    expect(got.has('restaurant')).toBe(false);
  });
  it('بقالة نوعها «مول» تطلع من اسمها، والمول وأسواق الذهب والموزع لا', () => {
    const shop = (id: string, text: string, types: string[]): GooglePlace =>
      ({ id, displayName: { text }, location: at(0.001), types: [...types, 'point_of_interest'], businessStatus: 'OPERATIONAL' });
    const list = [
      shop('1', 'التعاونية للمواد الغذائية فرع السيح', ['shopping_mall']), shop('2', 'العليا مول', ['shopping_mall']), shop('3', 'أسواق الذهب', ['shopping_mall', 'jewelry_store']),
      shop('4', 'مستودع النخبة للمواد الغذائية', ['shopping_mall']), shop('5', 'تموينات العليا', ['supermarket']), shop('6', 'أسواق الجملة للمواد الغذائية', ['supermarket']),
    ];
    const got = googleToTile(list, TILE, ['grocery', 'mall']);
    // ٦: Google نفسه حاطها سوبرماركت، فتبقى
    expect(got.get('grocery')!.map((p) => p.id)).toEqual(['gp:1', 'gp:5', 'gp:6']);
    expect(got.get('mall')!.map((p) => p.id)).toEqual(['gp:1', 'gp:2', 'gp:3', 'gp:4']);
    // ما انطلبت بقالة: ما تنضاف
    expect([...googleToTile(list, TILE, ['jewelry']).keys()]).toEqual(['jewelry']);
  });
  it('الحي أول، والشارع لو ما فيه حي', () => {
    const street: GooglePlace = {
      id: 'g', displayName: { text: 'محطة' }, location: at(0), types: ['gas_station'], businessStatus: 'OPERATIONAL',
      addressComponents: [{ longText: 'طريق العليا', types: ['route'] }, { longText: 'الرياض', types: ['locality'] }],
    };
    expect(googleToTile([street], TILE, ['fuel']).get('fuel')![0].branch).toBe('طريق العليا');
  });
});
