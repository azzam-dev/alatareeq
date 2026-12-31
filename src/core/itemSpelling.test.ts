import { describe, expect, it } from 'vitest';
import { itemSpelling, namedProduct } from './itemSpelling';
import { isItemWord } from './itemPlace';
import { splitItems } from './items';
import { readReminders } from './reminderInput';

const NOW = new Date(2026, 11, 30, 23, 30);
const read = (s: string) => readReminders(s, {}, NOW);
const cats = (s: string) => read(s).map((r) => (r.target?.kind === 'category' ? r.target.categories : r.target));

describe('الغرض بأي كتابة', () => {
  it('«شوكولاطه تويكس» غرض للبقالة، وما نسأل عن اسم محل، والعنوان مثل ما انكتب', () => {
    const [r, ...rest] = read('شوكولاطه تويكس');
    expect(rest).toEqual([]);
    expect(r).toMatchObject({ title: 'شوكولاطه تويكس', target: { kind: 'category', categories: ['grocery'] }, needsPlace: false });
    expect(r.maybeStore).toBeUndefined();
  });
  it('كتابات الشوكولاته كلها', () => {
    for (const w of ['شوكولاطه', 'شكولاته', 'شوكلاته', 'شكلاطه', 'شيكولاته', 'شوكليت', 'شوكلت', 'تشوكلت']) {
      expect(itemSpelling(w), w).toBe('شوكولاته');
      expect(cats(w), w).toEqual([['grocery']]);
    }
  });
  it('أغراض ثانية تنكتب بطرق كثيرة', () => {
    for (const w of ['ببسي', 'مكرونا', 'نوتلا', 'كتشب', 'ميونيز', 'صمولي', 'علكه', 'برتقان', 'بيدنجان', 'منديل']) expect(isItemWord(w), w).toBe(true);
    expect(cats('برقر')).toEqual([['restaurant']]);
    expect(cats('كبتشينو')).toEqual([['cafe']]);
    expect(cats('شرابات')).toEqual([['clothes']]);
  });
  it('كلمة قريبة بالحروف ومو غرض تبقى مثل ما هي', () => {
    for (const w of ['بارنز', 'غدا', 'مارس', 'سمعت', 'كملت', 'وقودي']) expect(itemSpelling(w), w).toBe(w);
    expect(cats('خبز غدا')).toEqual([['grocery']]);
  });
});

describe('منتج معروف باسمه', () => {
  it('لحاله غرض ومحله من نوعه', () => {
    for (const w of ['تويكس', 'جالكسي', 'سنيكرز', 'كيت كات', 'كتكات', 'ليز', 'ريد بل', 'سفن اب', 'المراعي']) {
      expect(cats(w), w).toEqual([['grocery']]);
      expect(read(w)[0].maybeStore, w).toBeUndefined();
    }
    expect(cats('سيتافيل')).toEqual([['pharmacy']]);
    expect(cats('جالكسي اس 24')).toEqual([['mobile', 'electronics']]);
  });
  it('مع غرض نعرفه يبقى وصف له ومحله محل الغرض', () => {
    expect(splitItems('شوكلاته جالكسي كبير')).toEqual(['شوكلاته جالكسي كبير']);
    expect(cats('جوال جالكسي')).toEqual([['mobile', 'electronics']]);
    expect(splitItems('تويكس وسنيكرز وحليب')).toEqual(['تويكس', 'سنيكرز', 'حليب']);
  });
  it('اسم محل كمان: نسأل', () => {
    for (const w of ['دوز', 'لوتس', 'نستله تول هاوس', 'كيندر جاردن', 'بوظة شامية']) {
      expect(namedProduct(w.replace(/ة/g, 'ه').split(' ')), w).toBeNull();
      expect(read(w)[0].askPlace || read(w)[0].maybeStore === w, w).toBe(true);
    }
  });
});

describe('أسماء المحلات اللي فيها اسم غرض', () => {
  it('النوع أو «من» يغلب', () => {
    expect(read('مطعم جالكسي')[0].target).toMatchObject({ kind: 'brand', label: 'مطعم جالكسي' });
    expect(read('طلبي من دوف')[0].target).toMatchObject({ kind: 'brand', label: 'دوف' });
    expect(read('طلبي من بارنز')[0].title).toBe('طلبي');
    expect(read('سنيكرز من بنده')[0]).toMatchObject({ title: 'سنيكرز', target: { kind: 'brand', brandId: 'panda' } });
  });
  it('كلمة ما نعرفها قبل «شوكلاته» ما تضيع، ونسأل من وين', () => {
    expect(read('جوديفا شوكلاته')).toMatchObject([{ title: 'جوديفا شوكلاته', askPlace: true }]);
    expect(read('ابي جوديفا شوكلاته')[0].maybeStore).toBeUndefined();
  });
});

describe('كلمتين غرض واحد', () => {
  it('ما تنقسم', () => {
    for (const [s, c] of [
      ['مكعبات ماجي', 'grocery'], ['كلوركس الوان', 'grocery'], ['رول مطبخ', 'grocery'], ['اكياس زباله', 'grocery'], ['كاسات ورق', 'grocery'],
      ['حجر ريموت', 'grocery'], ['كريم وجه', 'pharmacy'], ['ابر انسولين', 'pharmacy'], ['فلات وايت', 'cafe'], ['بطاريات سيارة', 'carParts'],
    ]) expect(read(s).map((r) => [r.title, cats(s)[0]]), s).toEqual([[s, [c]]]);
  });
  it('«غاز» غرض والمستخدم يختار محله', () => {
    expect(read('انبوبة غاز')).toMatchObject([{ title: 'انبوبة غاز', needsPlace: true }]);
    expect(read('انبوبة غاز')[0].maybeStore).toBeUndefined();
  });
});
