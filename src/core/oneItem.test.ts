import { describe, expect, it } from 'vitest';
import { describes, onePlace, placeChoices } from './oneItem';
import { readReminders } from './reminderInput';

const NOW = new Date(2026, 11, 31, 1, 0);
const read = (s: string) => readReminders(s, {}, NOW);
const one = (s: string) => {
  const r = read(s);
  return r.length === 1 ? (r[0].askPlace ? 'سؤال' : r[0].target?.kind === 'category' ? r[0].target.categories[0] : null) : `${r.length} أغراض`;
};

describe('الغرض أول كلمة، واللي بعدها وصفها', () => {
  it('غرض واحد بمحل الغرض، مو محل الوصف', () => {
    for (const [w, c] of [
      ['دولاب ملابس', 'furniture'], ['غسالة ملابس', 'electronics'], ['طاولة قهوة', 'furniture'], ['سلة غسيل', 'houseware'], ['ملاعق خشب', 'houseware'], ['مضخة ماء', 'hardware'],
      ['روبيان مقشر', 'fish'], ['جبن كاسات', 'grocery'], ['بهارات لحم', 'grocery'], ['كسارة ثوم', 'houseware'],
    ] as const) expect(one(w), w).toBe(c);
  });
  it('غرضين ورا بعض بدون «و» يبقون غرضين', () => {
    for (const s of ['خبز بنادول', 'خبز بيض', 'صحون مناديل', 'سكر لوز']) expect(read(s), s).toHaveLength(2);
    expect(read('خبز دولاب ملابس').map((r) => r.title)).toEqual(['خبز', 'دولاب ملابس']);
    expect(describes('طاوله', 'كرسي')).toBe(false);
  });
  it('اسم نوع محل ممكن يكون وصف: «حوض مغسلة» مو للمغسلة', () => {
    expect(one('حوض مغسلة')).toBe('kitchens');
    expect(one('ثوب مغسلة')).toBe('laundry');
    // مع أغراض ثانية كمان: كان كل اللي في الجملة يروح للمغسلة
    expect(read('خبز وحوض مغسلة').map((r) => r.target)).toMatchObject([{ categories: ['grocery'] }, { categories: ['kitchens', 'hardware'] }]);
    expect(one('ابي حوض مغسلة')).toBe('kitchens');
    expect(read('خبز وأمر المغسلة').map((r) => r.target)).toMatchObject([{ categories: ['grocery'] }, { categories: ['laundry'] }]);
  });
});

describe('كلمة لها أكثر من معنى', () => {
  it('المحل من وصفها', () => {
    for (const [w, c] of [
      ['شريط طبي', 'pharmacy'], ['شريط هدايا', 'gifts'], ['ميزان ماء', 'hardware'], ['حوض زرع', 'garden'], ['ماكينة لحام', 'hardware'], ['ماكينة حلاقة', 'pharmacy'], ['ماكينة قهوة', 'electronics'],
      ['شريحة لحم', 'butcher'], ['شريحة جوال', 'mobile'], ['حبوب إفطار', 'grocery'], ['حبوب صداع', 'pharmacy'], ['زيت شعر', 'pharmacy'], ['زيت زيتون', 'grocery'], ['فلتر زيت', 'carParts'], ['حافظة طعام', 'houseware'],
      ['قطاعة جبن', 'houseware'], ['قطاعة بلاط', 'hardware'], ['شامبو قطط', 'pets'], ['مكنسة كهربائية', 'electronics'], ['ساندويتش ميكر', 'electronics'], ['شرحة لحم', 'butcher'],
    ] as const) expect(one(w), w).toBe(c);
  });
  it('لحالها أو بوصف ما نعرفه: نسأل، والأزرار من معانيها', () => {
    for (const w of ['شريط', 'ميزان', 'حوض', 'ماكينة', 'شرايح', 'بطانية', 'لاصق', 'شريط زعبوط', 'حبوب زعبوط', 'إضاءة سيارة']) expect(one(w), w).toBe('سؤال');
    expect(placeChoices('شريط')).toEqual(['pharmacy', 'gifts', 'hardware', 'bookstore']);
  });
  it('الكلام اليومي ما نسأل عنه', () => {
    for (const w of ['خبز', 'حليب المراعي', 'زيت عافية', 'زيت', 'مناديل', 'شامبو أطفال', 'حبوب', 'بخاخ', 'كريم', 'ورق', 'مفتاح', 'شاحن سيارة', 'كفر جوال', 'صابون', 'ماء ٥ لتر', 'قهوة عربية', 'جبن كبير']) {
      expect(read(w).every((r) => !r.needsPlace && !r.askPlace), w).toBe(true);
    }
  });
});

describe('الشبه الضعيف', () => {
  it('مع وصف ما يكفي، ولا كلمة بثلاث حروف ومد زايد', () => {
    for (const w of ['ستيكي نوت', 'هراسة بطاطس', 'بطانة ماسورة', 'صفارة', 'بوصلة']) expect(one(w), w).toBe('سؤال');
    expect(onePlace('سوداني')?.sure).toBe(false);
  });
  it('غرض ما نعرفه مع أغراض نعرفها ما ياخذ محلها', () => {
    expect(read('خبز وزعبوط')).toMatchObject([{ title: 'خبز', needsPlace: false }, { title: 'زعبوط', askPlace: true }]);
    expect(read('خبز وكذا').map((r) => r.title)).toEqual(['خبز']);
  });
});

describe('الملابس', () => {
  it('الموصوفة بدون «ال» يبي يشتريها، وحقته للمغسلة', () => {
    for (const w of ['ملابس داخلية', 'طقم ملابس', 'ثوب شتوي', 'ملابس عمل']) expect(one(w), w).toBe('clothes');
    for (const w of ['ثوب', 'ثوبي', 'ملابس العيال', 'اغسل ملابس شتوية']) expect(one(w), w).toBe('laundry');
  });
});
