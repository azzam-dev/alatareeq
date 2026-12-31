import { describe, expect, it } from 'vitest';
import { driveAlert, formatDistance, itemsText, placeTitle } from './compose';
import { groupDoneBy } from './doneGroups';
import { placeKind } from './placeKind';
import { DOT, dots, hoodName, readableName, savedName, tellApart } from './readableName';
import type { Place, Reminder } from './types';

const place = (name: string, over: Partial<Place> = {}): Place => ({ id: 'gp:1', name, lat: 24.7, lon: 46.7, categories: ['grocery'], brands: [], ...over });

// أسماء حقيقية من Google حول العليا
describe('الاسم المقروء', () => {
  it('لغة ما تنقرا: ما له اسم', () => {
    for (const n of ['তাইয়াবা', 'রাজিব দাদো বাকালা', '中国超市', 'Магазин', 'കേരള', 'ร้านค้า', '슈퍼마켓', 'தமிழ்', 'नेपाली पसल', 'ኢትዮጵያ']) expect(readableName(n), n).toBeUndefined();
    expect(readableName('দোকান Store')).toBeUndefined();
    expect(readableName('')).toBeUndefined();
    expect(readableName('💐')).toBeUndefined();
  });
  it('لغتين: المقروء منه، والعربي أول', () => {
    expect(readableName('利雅得中国超市6号桥店-丝路中国超市 Chinese market - Berry Garden Market أسواق حدائق التوت')).toBe('أسواق حدائق التوت');
    expect(readableName('নিউ মদিনা Al Madina Grocery')).toBe('Al Madina Grocery');
    expect(readableName('বাকালা - بقالة النور')).toBe('بقالة النور');
  });
  it('العربي واللاتيني مثل ما هم، وحروف أردو وفارسي تنقرا', () => {
    for (const n of ['Alyquth', 'KFC', "Dunkin' - دانكن", 'LAVANDA || لاڤاندا', 'اڤينيوز الرياض', 'ورشہ جعفر القحطانی ڈیزل', 'أسواق التميمي', '7-Eleven', 'Café Élan', '24', 'صيدلية ١٢']) {
      expect(readableName(n), n).toBe(n);
    }
  });
  it('الرموز التعبيرية تنشال', () => {
    expect(readableName('ورد وهدايا ليتل روز💐🇸🇦')).toBe('ورد وهدايا ليتل روز');
    expect(readableName('Petromin gas station ⛽️')).toBe('Petromin gas station');
  });
  it('المحفوظ من قبل: «بقالة · তাইয়াবা» ← «بقالة»', () => {
    expect(savedName('بقالة · তাইয়াবা')).toBe('بقالة');
    expect(savedName('তাইয়াবা')).toBe('محل');
    expect(savedName('بقالة · Alyquth')).toBe('بقالة · Alyquth');
  });
});

describe('عنوان المحل في كل مكان', () => {
  it('نوعه بدل اسمه اللي ما ينقرا، والاسم الأصلي ما يتغير', () => {
    const p = place('তাইয়াবা');
    expect(placeTitle(p)).toBe('بقالة');
    expect(p.name).toBe('তাইয়াবা');
    expect(placeTitle(place('ร้านยา', { categories: ['pharmacy'] }))).toBe('صيدلية');
    expect(placeTitle(place('তাইয়াবা', { categories: [] }))).toBe('مكان');
    expect(placeTitle(place('Alyquth'))).toBe('بقالة · Alyquth');
  });
  it('التنبيه وصوته', () => {
    const r = { id: 'r', title: 'خبز', target: { kind: 'category', categories: ['grocery'] }, trigger: 'pass', status: 'active', createdAt: 0 } as Reminder;
    const a = driveAlert(place('তাইয়াবা'), 400, 0, [r]);
    expect([a.title, a.spoken]).toEqual(['بقالة', 'بقالة بعد 400 متر. خبز']);
  });
  it('محل اختاره المستخدم بنفسه يبقى باسمه', () => {
    expect(placeTitle(place('তাইয়াবা', { id: 'sp:9', categories: [] }))).toBe('তাইয়াবা');
    expect(placeTitle(place('তাইয়াবা', { categories: [], brands: ['name:بقالة الطيبة'] }))).toBe('بقالة الطيبة');
  });
  it('محل له كذا نوع: النوع اللي في اسمه', () => {
    expect(placeTitle(place('مكتبة جرير', { categories: ['electronics', 'bookstore'] }))).toBe('مكتبة جرير');
    expect(placeKind(place('مغاسل لونيكس', { categories: ['laundry'] }))?.named).toBe(true);
  });
  it('«تمت» بالمكان', () => {
    const r = { id: 'r', title: 'خبز', target: null, trigger: 'pass', status: 'done', createdAt: 0, doneAt: 5, donePlace: { id: 'gp:1', name: 'بقالة · তাইয়াবা', lat: 1, lon: 1 } } as Reminder;
    expect(groupDoneBy([r], 'place')[0].title).toBe('بقالة');
  });
});

describe('الأسماء مع الأرقام', () => {
  it('علامة الاتجاه بعد الاسم، والفاضي ينشال', () => {
    expect(dots('Remann', '300 م')).toBe('Remann \u200F· 300 م');
    expect(dots('بقالة', undefined, '')).toBe('بقالة');
    expect(dots('أ', 'ب').split(DOT)).toEqual(['أ', 'ب']);
  });
  it('اختيارين بنفس الكلام', () => {
    expect(tellApart(['بقالة', 'صيدلية', 'بقالة'])).toEqual(['بقالة (1)', 'صيدلية', 'بقالة (2)']);
    expect(tellApart(['بقالة', 'صيدلية'])).toEqual(['بقالة', 'صيدلية']);
  });
  it('المسافة ما تطلع «1000 م»', () => {
    expect([974, 975, 999, 1000, 1240].map(formatDistance)).toEqual(['950 م', '1 كم', '1 كم', '1 كم', '1.2 كم']);
  });
});

// كل القيم من مربعات Google المحفوظة (٢٧ ديسمبر ٢٠٢٦)
describe('اسم الحي جنب المحل', () => {
  it('مو اسم حي: ما ينعرض', () => {
    for (const b of ['Dis', '15', '7912', '0', 'and', 'street', 'Branch', 'olia', 'ghonim', 'الفرعي،', 'الفرعي', 'جنب', 'العام', 'سابقاً', 'عريض', 'عمارة 58', '3126،', '_طريق', 'عطارہ فواز', '', undefined]) {
      expect(hoodName(b), b).toBeUndefined();
    }
  });
  it('اسم الحي يبقى، بدون زوايد', () => {
    for (const b of ['العليا', 'حي العليا', 'أم الحمام الشرقي', 'طريق الملك فهد', 'المستشفى', 'العنقري', 'Al Malqa', 'King Fahd', 'Hetteen District', 'Worood']) expect(hoodName(b)).toBe(b);
    expect(hoodName('حي الورود،')).toBe('حي الورود');
    expect(hoodName('حي الفاروق5616')).toBe('حي الفاروق');
    expect(hoodName('حى السلمانية (الرحاب')).toBe('حى السلمانية');
  });
});

describe('الباقي بعد أول الأغراض', () => {
  it('واحد بالكلام، وأكثر بالرقم', () => {
    const rs = (n: number) => Array.from({ length: n }, (_, i) => ({ title: `غرض${i}` }) as Reminder);
    expect(itemsText(rs(4))).toBe('غرض0، غرض1، غرض2 وواحد غيرها');
    expect(itemsText(rs(6))).toBe('غرض0، غرض1، غرض2 و3 غيرها');
  });
});
