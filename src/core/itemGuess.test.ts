import { describe, expect, it } from 'vitest';
import { guessPlace, guessWord, looksLikeStore } from './itemGuess';
import { placeChoices } from './oneItem';
import { learnedLike, type Learned } from './learned';
import { MORE_ITEMS } from './moreItems';
import { readReminders } from './reminderInput';
import type { CategoryId, Target } from './types';

const NOW = new Date(2026, 11, 30, 23, 30);
const read = (s: string, learned: Learned = {}) => readReminders(s, learned, NOW);
const cats = (s: string) => read(s).map((r) => (r.target?.kind === 'category' ? r.target.categories[0] : null));
const at = (...categories: CategoryId[]): Target => ({ kind: 'category', categories });

describe('كتابة قريبة من غرض نعرفه', () => {
  it('المد الناقص والزايد، وحروف تتبدل، والتكرار، ومقلوبة: نفس المحل بدون سؤال', () => {
    for (const [w, c] of [
      ['فصوليا', 'grocery'], ['معجوون', 'pharmacy'], ['صابوون', 'pharmacy'], ['شامبوهات', 'pharmacy'], ['مسطرتين', 'bookstore'], ['مناديييل', 'pharmacy'], ['طباشيير', 'bookstore'],
    ] as const) expect(cats(w), w).toEqual([c]);
  });
  it('كلمة نعرفها ومو غرض ما ندوّر لها شبيه', () => {
    for (const w of ['سمعت', 'الرياض', 'اشتري', 'بنده', 'دوز', 'سليمان', 'سالم']) expect(guessWord(w), w).toBeNull();
  });
  it('«غوري» مو «جوري»: ق وغ وج في كلمة قصيرة ما تكفي', () => {
    expect(guessWord('جوريي')?.cats).toEqual(['florist']);
    expect(cats('غوري')).not.toEqual(['florist']);
  });
  it('فرق حرف يصير اقتراح، مو حفظ بدون سؤال', () => {
    const g = guessPlace('مكنصةة');
    expect(g?.cats).toContain('grocery');
    expect(placeChoices('مكنصةة')[0]).toBe('grocery');
  });
});

describe('غرض ما نعرفه', () => {
  it('نسأل «من وين؟» مو «اسم محل؟»، والعنوان مثل ما كتبه', () => {
    for (const w of ['كيتو', 'زعبوط', 'مسدس حراري']) {
      expect(read(w), w).toMatchObject([{ title: w, askPlace: true, needsPlace: true }]);
      expect(read(w)[0].maybeStore, w).toBeUndefined();
    }
    expect(read('ابي اشتري زعبوط')).toMatchObject([{ title: 'زعبوط', askPlace: true }]);
  });
  it('كلمة ما نعرفها قبل غرض هي الغرض: «عداد» مو «ماء»', () => {
    expect(read('زعبوط ماء')).toMatchObject([{ title: 'زعبوط ماء', askPlace: true }]);
    expect(read('نسيت حليب')[0]).toMatchObject({ title: 'حليب', needsPlace: false });
    expect(cats('خلص الحليب')).toEqual(['grocery']);
  });
  it('المهمة والناس ما نسأل عنها بأزرار', () => {
    for (const s of ['أتصل على أبوي', 'ادفع الفاتورة']) expect(read(s)[0].askPlace, s).toBeUndefined();
  });
  it('أربع أماكن دايم، والمستخدم أكثر شي يروح له قبل الباقي', () => {
    expect(placeChoices('زعبوط')).toEqual(['grocery', 'pharmacy', 'houseware', 'hardware']);
    expect(placeChoices('زعبوط', ['bookstore'])).toEqual(['bookstore', 'grocery', 'pharmacy', 'houseware']);
  });
});

describe('علامة اسم المحل', () => {
  it('معرّف، أو أوله من أسماء المحلات، أو سلسلة، أو رايح له', () => {
    for (const w of ['الضيافة', 'ركن الشاي', 'هرفي', 'كودو']) expect(looksLikeStore(w, w), w).toBe(true);
    expect(looksLikeStore('زعبوط', 'رايح زعبوط')).toBe(true);
    expect(looksLikeStore('زعبوط', 'زعبوط')).toBe(false);
    expect(read('هرفي')[0].maybeStore).toBe('هرفي');
    expect(read('بروست الصفا')[0].maybeStore).toBe('بروست الصفا');
    // معه مدينة: محل، مو غرض
    expect(read('دايت ون بالزلفي')[0]).toMatchObject({ maybeStore: 'دايت ون', city: { name: 'الزلفي' } });
    expect(read('خبز بالرياض')[0].maybeStore).toBeUndefined();
  });
});

describe('الجواب ينحفظ', () => {
  const learned: Learned = { كيتو: { item: 'كيتو', target: at('pharmacy'), at: 1 } };
  it('ما نسأل مرة ثانية، ولو كتبه بشكل قريب أو زاد وصف أو مع أغراض', () => {
    for (const s of ['كيتو', 'كييتو', 'الكيتو', 'كيتو كبير', 'ابي كيتو']) {
      expect(read(s, learned)[0], s).toMatchObject({ target: at('pharmacy'), learned: true });
      expect(read(s, learned)[0].askPlace, s).toBeUndefined();
    }
    expect(read('خبز وكيتو', learned).map((r) => r.target)).toEqual([at('grocery'), at('pharmacy')]);
  });
  it('غرض يعرفه القاموس ما ياخذ محل غرض ثاني', () => {
    expect(learnedLike(learned, 'خبز')).toBeNull();
    expect(read('قهوة عربية', { قهوه: { item: 'قهوة', target: at('grocery'), at: 1 } })[0].learned).toBeUndefined();
  });
  it('اسم محل قال «نعم» عليه: نتأكد منه بدون «اسم محل؟»', () => {
    const target: Target = { kind: 'brand', brandId: 'name:مطعم دايت وان', label: 'مطعم دايت وان' };
    const [r] = read('دايت ون', { 'دايت ون': { item: 'دايت ون', target, at: 1, named: true } });
    expect(r).toMatchObject({ title: 'دايت ون', target, otherwise: null });
    expect(r.maybeStore ?? r.askPlace).toBeUndefined();
  });
});

describe('بقية القاموس', () => {
  it('كل كلمة عربية ٣ حروف وأكثر', () => {
    for (const w of MORE_ITEMS.flatMap(([words]) => words)) expect(w, w).toMatch(/^[ء-ي]{3,}$/);
  });
});
