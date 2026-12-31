import { describe, expect, it } from 'vitest';
import { mergeTilePlaces } from './placeTiles';
import { placeMatches } from './gate';
import { readReminders } from './reminderInput';
import { isMislabeled, rightCategory, rightlyLabeled } from './mislabeled';

// أسماء حقيقية من Google حول العليا والزلفي، كلها نوعها «بقالة» عنده
const OUT = [
  'الارجوان الجميل، محل ورد وزهور', 'باقة مختصة للورود والهدايا - for flowers and Gifts', 'حياة الطيب للعود ودهن العود', 'رومنسيات للهديا والورد', 'سحر الورد',
  'لاما روز محل ورد وهدايا بلونات تنسيق الهدايا باقات الزهور - Lama Rose', 'محل ورد وزهور الفصول الاربعة جملة الورود فرع النخيل وتنسيق الحفلات 4Season Flowers',
  'مركز خالد للعود، أسواق طيبة', 'مفروشات بلاتينيوم', 'هدايا بانسيه، ورد طبيعي، تغليف هدايا، كوش افراح', 'ورد وهدايا أصاله الورد', 'ورد وهدايا ليتل روز💐🇸🇦',
  'وردة جيلان 2', 'وردة ريتال', 'فلوريو للورود و الهدايا', 'مايسن دي فلورز Maison Des Fleurs', 'دهليز الزهور', 'ميلاد الزهور', 'الخزف السعودي العليا | الرياض', 'Ryon perfueme',
  'قطع غيار السيارات تويوتا ـــ لكزس_ صيني', 'شركة مواد البناء الحديث', 'مبسط مواد بناءانس', 'مبسط موادبناءحطين', 'محل خيال شمس للعبايات',
];
const STAY = [
  'تموينات ورد التوفير للمواد الغذائيه العليا', 'تموينات سعود بن مطلق بن جديد العنزي', 'تموينات نورة سعود بن محمد المعشوق للمواد الغذائية', 'الورود فوود',
  'سلة الغذاء الورود البيضاء', 'Trolley Al Wurud', 'أسواق طيبة', 'عطارة العويس للعطارة', 'أسواق العويس', 'الصويا ماركت 3', 'تموينات زهرة الرمان small market',
  'عسل عرش الزهور', 'أسواق ورد الياسمين', 'مواقف السيارات أسواق العثيم', 'تموينات دار البناء', 'الزهور', 'بنده', 'تموينات', 'তাইয়াবা', '',
];

describe('نوع غلط عند Google', () => {
  it('محلات الورد والعود والمفروشات وأشباهها مو بقالات', () => {
    for (const n of OUT) expect(isMislabeled(n, 'grocery'), n).toBe(true);
  });
  it('البقالات تبقى حتى لو اسمها فيه حروف مشابهة أو حي الورود', () => {
    for (const n of STAY) expect(isMislabeled(n, 'grocery'), n).toBe(false);
  });
  it('مغسلة السيارات ومحل السجاد مو مغسلة ملابس', () => {
    for (const n of ['شركة ستار الماس للتجارة سجاد وموكيت', 'غسيل وصيانة السجاد الفاخر', 'مغسلة سجاد']) expect(isMislabeled(n, 'laundry'), n).toBe(true);
    expect(isMislabeled('مغسلة سيارات النظرة الساطعة', 'laundry')).toBe(true);
    for (const n of ['مغسلة الرهدن', 'Klean laundry', 'مغسلة النخبة للملابس والسجاد', 'مغاسل زهور الاقبال', 'مغسلة ملابس']) expect(isMislabeled(n, 'laundry'), n).toBe(false);
  });
  it('بنشر وزينة سيارات مو محطة وقود، وبيطرية مو صيدلية، ومحل ورد مو حلويات', () => {
    const out: [string, 'fuel' | 'pharmacy' | 'bookstore' | 'sweets'][] = [
      ['زينة سيارات', 'fuel'], ['بنشر', 'fuel'], ['بنشر وغيار زيت', 'fuel'], ['تغيير بطاريات سيارات خدمه متنقله', 'fuel'], ['oils, batteries and tires shop', 'fuel'],
      ['كفرات وبطاريات شركة عالم النفط', 'fuel'], ['سطحة حطين الرياض', 'fuel'], ['النفط المتجدد العقيق لغيار الزيت والبنشر', 'fuel'], ['توزيع ديزل الرياض', 'fuel'], ['صيانة الوعلان', 'fuel'],
      ['صيدلية بيطرية', 'pharmacy'], ['صيدلية تداوي الأنعام البيطرية', 'pharmacy'], ['ام مشعل للطب الشعبي', 'pharmacy'],
      ['وثير ستائر المنزل العويس', 'bookstore'], ['شيخة عبايه', 'bookstore'], ['محامص المذاق', 'bookstore'], ['مايسن دي فلورز Maison Des Fleurs', 'sweets'],
    ];
    for (const [n, c] of out) expect(isMislabeled(n, c), n).toBe(true);
    const stay: [string, 'fuel' | 'pharmacy' | 'bookstore' | 'sweets'][] = [
      ['محطة الدريس وبنشر', 'fuel'], ['جي اويل ge oil', 'fuel'], ['JOil', 'fuel'], ['ساسكو', 'fuel'], ['نهل', 'fuel'], ['محطه نفط', 'fuel'], ['Petromin gas station ⛽️', 'fuel'],
      ['صيدلية النهدي', 'pharmacy'], ['صيدلية زهرة الروضة', 'pharmacy'], ['مكتبة جرير', 'bookstore'], ['واحة الألوان للقرطاسية', 'bookstore'], ['حلويات الورد', 'sweets'], ['بستاني شوكولا', 'sweets'],
    ];
    for (const [n, c] of stay) expect(isMislabeled(n, c), n).toBe(false);
  });
  it('الحلويات والقهوة والعطارة كل واحد بنوعه، واللي اسمه بقالة يبقى بقالة', () => {
    const kinds = (names: string[]) => names.map((n) => rightCategory(n, 'grocery'));
    expect(kinds(['حلويات الحمود (فرع العويس)', 'عبدالرحمن السلمي للحلويات والمكسرات', 'محل ايناس لشوكولاته', 'حلويات وسكاكر'])).toEqual(Array(4).fill('sweets'));
    expect(kinds(['عطارة العويس للعطارة', 'عطاره فواز', 'مؤسسة ايام العيد للعطارة', 'عطارة ومحامص شمس الوجوه'])).toEqual(Array(4).fill('spices'));
    expect(kinds(['قهوة ايمان الدرويش'])).toEqual(['cafe']);
    expect(kinds(['DayIn Market & Cafe', 'تموينات ريحة وبن للمواد الغذائية', 'اسواق ومحامص عال الكيف', 'محمصة العسعوس', 'شاهي البيرق', 'تموينات حلويات الشام', 'العويس']))
      .toEqual(Array(7).fill('grocery'));
    expect(rightCategory('حلويات الحمود', 'sweets')).toBe('sweets');
  });
  it('كل محل يطلع للي يبيعه', () => {
    const shop = (name: string) => mergeTilePlaces(rightlyLabeled([{ id: name, name, lat: 24.7, lon: 46.7, category: 'grocery' as const }]), () => [])[0];
    const wants = (text: string, name: string) => {
      const [input] = readReminders(text);
      return placeMatches({ ...input, id: 'r', status: 'active', createdAt: 0 } as never, shop(name));
    };
    expect(['خبز', 'حليب', 'هيل', 'كيك', 'قهوة'].map((x) => wants(`اشتري ${x}`, 'حلويات الحمود'))).toEqual([false, false, false, true, false]);
    expect(['خبز', 'هيل', 'زعفران', 'بهارات'].map((x) => wants(`اشتري ${x}`, 'عطارة العويس'))).toEqual([false, true, true, true]);
    expect(['خبز', 'قهوة'].map((x) => wants(`اشتري ${x}`, 'قهوة ايمان الدرويش'))).toEqual([false, true]);
    expect(['خبز', 'هيل'].map((x) => wants(`اشتري ${x}`, 'تموينات سعود'))).toEqual([true, true]);
  });
  it('نوعه الصحيح يبقى: محل الورد يطلع لـ«ورد»', () => {
    const p = { name: 'سحر الورد' };
    expect(rightlyLabeled([{ ...p, category: 'grocery' as const }, { ...p, category: 'florist' as const }]).map((x) => x.category)).toEqual(['florist']);
  });
  it('«عدد وأدوات»: Google يحط فيها محلات الأثاث والمفارش، فما يبقى إلا اللي اسمه يقول', () => {
    const kinds = (names: string[]) => names.map((n) => rightCategory(n, 'hardware'));
    expect(kinds(['ساكو', 'العليان للسباكة والكهرباء', 'مواد بناء الفهد', 'Hardware Store'])).toEqual(Array(4).fill('hardware'));
    expect(kinds(['النور للإنارة'])).toEqual(['lighting']);
    for (const n of ['مفروشات العمر', 'هوم سنتر', 'أثاث الراقي', 'مطابخ الخليج']) expect(isMislabeled(n, 'hardware'), n).toBe(true);
  });
});
