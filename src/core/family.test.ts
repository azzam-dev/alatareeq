import { describe, expect, it } from 'vitest';
import { asksUrgent, familyActive, familyDone, familyErrands, familyNews, isLocked, isUrgent, NO_FAMILY, readFamily, savedFamily, settle, sharedTarget, urgentAlert, URGENT_MS, type Family, type FamilyOp } from './family';
import { toDoc } from './accountDoc';
import { isCategory } from './lexicon';
import { urgentFromText } from './priority';
import { DEFAULT_SETTINGS, type Place, type Target } from './types';

const T = new Date('2026-12-31T20:00:00+03:00').getTime();
const G: Target = { kind: 'category', categories: ['grocery'] };
const row = (id: string, x: object = {}) => ({ id, n: 1, title: `غرض ${id}`, target: G, mine: false, by: 'نورة', ...x });
const reply = (errands: object[], x: object = {}) => ({ state: 'in', name: 'فهد', owner: false, code: false, tag: 't', now: T, members: [{ id: 'm1', name: 'نورة', owner: true }, { id: 'm2', name: 'فهد', me: true }], asking: [], errands, ...x });
const read = (errands: object[], old: Family = NO_FAMILY, x: object = {}) => readFamily(reply(errands, x), old, isCategory, T)!;
const with_ = (f: Family, ...ops: FamilyOp[]): Family => ({ ...f, ops: [...f.ops, ...ops] });
const find = (f: Family, id: string) => familyErrands(f).find((r) => r.id === id);

describe('رد السيرفر', () => {
  it('ما تغيّر شي: نبقى على اللي عندنا', () => expect(readFamily({ tag: 't' }, NO_FAMILY, isCategory, T)).toBeNull());
  it('طلع أو انشال: تنمسح القائمة وعلاماتها، ويبقى اختياره للمستعجل', () => {
    const f = { ...read([row('aaaaaa')]), marks: { aaaaaa: { urgent: 'no' as const } }, urgentOn: false };
    expect(readFamily({ state: 'none', tag: 'x', now: T }, f, isCategory, T)).toEqual({ ...NO_FAMILY, urgentOn: false, tag: 'x' });
  });
  it('محل بإحداثيات ما يدخل حتى لو جا من السيرفر', () => {
    const [r] = read([row('aaaaaa', { target: { kind: 'place', place: { id: 'x', name: 'بيت نورة', lat: 24, lon: 46 } } })]).errands;
    expect(r.target).toBeNull();
    expect(JSON.stringify(r)).not.toContain('24');
  });
  it('غرض خربان ينشال لحاله', () => expect(read([row('aaaaaa'), { id: 'bbbbbb' }, null as never]).errands).toHaveLength(1));
  it('ساعة الجوال متأخرة: مستعجل ينحسب بساعة السيرفر', () => {
    const f = readFamily(reply([row('aaaaaa', { urgent: T + 3_600_000 })]), NO_FAMILY, isCategory, T - 7_200_000)!;
    expect(isUrgent(f.errands[0], T - 7_200_000 + 3_599_000)).toBe(true);
    expect(isUrgent(f.errands[0], T - 7_200_000 + 3_601_000)).toBe(false);
  });
});

describe('قبل ما يوصل السيرفر', () => {
  it('أضاف بدون نت: يبان باسمه', () => {
    const f = with_(read([row('aaaaaa')]), { k: 'save', at: T, id: 'bbbbbb', title: 'حليب', target: G, isNew: true });
    expect(familyActive(familyErrands(f), T).map((r) => r.id)).toEqual(['bbbbbb', 'aaaaaa']);
    expect(find(f, 'bbbbbb')!.family).toMatchObject({ by: 'فهد', mine: true });
  });
  it('مقفل على غيره: ما ينعدل ولا ينقفل ولا ينفك، بس ينجاب', () => {
    const f = read([row('aaaaaa', { held: 'other', holder: 'نورة' })]);
    expect(isLocked(find(with_(f, { k: 'hold', at: T, ids: ['aaaaaa'] }), 'aaaaaa')!)).toBe(true);
    expect(isLocked(find(with_(f, { k: 'release', at: T, ids: ['aaaaaa'] }), 'aaaaaa')!)).toBe(true);
    expect(find(with_(f, { k: 'save', at: T, id: 'aaaaaa', title: 'غيره', target: G }), 'aaaaaa')!.title).toBe('غرض aaaaaa');
    const got = find(with_(f, { k: 'done', at: T, ids: ['aaaaaa'] }), 'aaaaaa')!;
    expect(got).toMatchObject({ status: 'done', family: { doneBy: 'فهد', doneMe: true } });
    expect(got.family!.held).toBeUndefined();
  });
  it('غرض غيره ما ينحذف عنده، إلا لو هو صاحب العائلة', () => {
    const del: FamilyOp = { k: 'delete', at: T, ids: ['aaaaaa'] };
    expect(find(with_(read([row('aaaaaa')]), del), 'aaaaaa')).toBeDefined();
    expect(find(with_(read([row('aaaaaa')], NO_FAMILY, { owner: true }), del), 'aaaaaa')).toBeUndefined();
  });
  it('وصل السيرفر: ينضاف لنسختنا ويطلع من اللي ينتظر، وسبقه غيره ما يصير عليه', () => {
    const op: FamilyOp = { k: 'hold', at: T, ids: ['aaaaaa', 'bbbbbb'] };
    const f = settle(with_(read([row('aaaaaa'), row('bbbbbb')]), op), op, ['aaaaaa']);
    expect(f.ops).toHaveLength(0);
    expect(f.tag).toBe('');
    expect(familyErrands(f).map((r) => r.family!.held)).toEqual(['me', undefined]);
  });
  it('نفس المصفوفة لين يتغير شي', () => { const f = read([row('aaaaaa')]); expect(familyErrands(f)).toBe(familyErrands(f)); });
});

describe('الأخبار', () => {
  const going = ['aaaaaa', 'bbbbbb'];
  const news = (after: object[]) => familyNews(read([row('aaaaaa', { title: 'خبز' }), row('bbbbbb', { title: 'حليب' })]).errands, read(after).errands, going);
  it('جابه غيره', () => expect(news([row('aaaaaa', { title: 'خبز', doneOn: '2026-12-31', doneBy: 'نورة' }), row('bbbbbb')])).toBe('انجاب خبز: نورة'));
  it('انحذف', () => expect(news([row('aaaaaa')])).toBe('ما عاد يحتاجون حليب'));
  it('جبته أنا من جوال ثاني: ما فيه خبر', () => expect(news([row('aaaaaa', { doneOn: '2026-12-31', doneMe: true }), row('bbbbbb')])).toBeNull());
  it('غرض ما هو رايح له: ما فيه خبر', () => expect(familyNews(read([row('cccccc')]).errands, [], going)).toBeNull());
});

describe('مستعجل', () => {
  const hot = row('aaaaaa', { title: 'خبز', urgent: T + URGENT_MS });
  const asks = (f: Family, at = T) => asksUrgent(f, find(f, 'aaaaaa')!, at);
  it('مرة وحدة، ويصير عادي بعد ٣ ساعات، ويطفيه', () => {
    const f = read([hot]);
    expect(asks(f)).toBe(true);
    expect(asks(f, T + URGENT_MS + 1)).toBe(false);
    expect(asks({ ...f, urgentOn: false })).toBe(false);
    expect(asks({ ...f, marks: { aaaaaa: { urgent: 'seen' } } })).toBe(false);
  });
  it('انقفل وانفك: يرجع للي ما جاوب، مو للي قال «لا»', () => {
    const locked = read([{ ...hot, held: 'other', holder: 'نورة' }]);
    expect(asks(read([hot], { ...locked, marks: { aaaaaa: { urgent: 'seen' } } }))).toBe(true);
    expect(asks(read([hot], { ...locked, marks: { aaaaaa: { urgent: 'no' } } }))).toBe(false);
    expect(asks(read([hot], { ...read([hot]), marks: { aaaaaa: { urgent: 'seen' } } }))).toBe(false);
  });
  it('أول القائمة', () => expect(familyActive(read([row('bbbbbb'), hot]).errands, T).map((r) => r.id)).toEqual(['aaaaaa', 'bbbbbb']));
  it('من الكلام: مستعجل وعاجل، مو ضروري', () => {
    expect(['خبز مستعجل', 'خبز بسرعة', 'عاجل بنادول'].every(urgentFromText)).toBe(true);
    expect(['خبز ضروري', 'خبز', 'دفتر مهم'].some(urgentFromText)).toBe(false);
  });
  it('التنبيه: مين كتبه وش يبي، ثم المحل والتأخير', () => {
    const place: Place = { id: 'gp:1', name: '', lat: 0, lon: 0, categories: ['grocery'], brands: [] };
    const [r, own] = [read([hot]).errands[0], read([{ ...hot, mine: true, by: 'فهد' }]).errands[0]];
    expect(urgentAlert(place, 900, 300, [r], [])).toEqual({ title: 'مستعجل من نورة: خبز', sub: 'بقالة · +5 د', spoken: 'مستعجل من نورة: خبز. بقالة بعد 900 متر، تحويلة 5 دقائق' });
    expect(urgentAlert(place, 900, 10, [own], [read([row('bbbbbb', { title: 'حليب' })]).errands[0]])).toMatchObject({ title: 'مستعجل: خبز', sub: 'بقالة · ومعه حليب' });
  });
});

describe('الخصوصية', () => {
  it('محل محدد يروح لأهله باسمه، بدون مكانه', () => {
    const t = sharedTarget({ kind: 'place', place: { id: 'gp:9', name: 'تموينات الحي', lat: 24.7, lon: 46.6, branch: 'حي حطين' } });
    expect(t).toEqual({ kind: 'brand', brandId: 'name:تموينات الحي', label: 'تموينات الحي' });
  });
  it('علامة هالجوال (وين ما حصّله) ما تدخل أي شي يرتفع', () => {
    const f = { ...read([row('aaaaaa')]), marks: { aaaaaa: { notFoundAt: { place: { id: 'p', name: 'بنده', lat: 1, lon: 2 }, at: T } } } };
    expect(find(f, 'aaaaaa')!.notFoundAt).toBeDefined();
    expect(JSON.stringify([f.errands, f.ops])).not.toContain('بنده');
  });
  it('أغراض العائلة ما تدخل حساب صاحب الجوال', () => expect(Object.keys(toDoc({ reminders: [], learned: {}, settings: DEFAULT_SETTINGS })).sort()).toEqual(['learned', 'reminders', 'settings']));
});

describe('المحفوظ في الجوال', () => {
  it('يرجع مثل ما كان، ومعه اللي ما وصل', () => {
    const f = with_({ ...read([row('aaaaaa', { held: 'me', holder: 'فهد' })]), marks: { aaaaaa: { urgent: 'no' } }, code: null },
      { k: 'save', at: T, id: 'bbbbbb', title: 'حليب', target: G, isNew: true, urgent: true }, { k: 'done', at: T, ids: ['aaaaaa'] });
    const back = savedFamily(JSON.parse(JSON.stringify(f)), isCategory, T);
    expect(familyErrands(back).map((r) => [r.id, r.status])).toEqual([['bbbbbb', 'active'], ['aaaaaa', 'done']]);
    expect(back.marks).toEqual(f.marks);
  });
  it('خربان: بدون عائلة، والتطبيق يفتح', () => {
    for (const v of [null, 3, 'x', { state: 'in', errands: 'x', ops: [null, { k: 'boom', ids: ['a'] }, { k: 'save' }], members: [1], marks: [] }]) expect(() => familyErrands(savedFamily(v, isCategory, T))).not.toThrow();
  });
  it('رمز انتهى ما ينعرض', () => expect(savedFamily({ state: 'in', code: { text: '123456', until: T - 1 } }, isCategory, T).code).toBeNull());
});

it('«تمت» بالأيام، الأحدث أول', () => {
  const f = read([row('aaaaaa', { doneOn: '2026-12-30' }), row('bbbbbb', { doneOn: '2026-12-31' }), row('cccccc', { doneOn: '2026-12-31' }), row('dddddd')]);
  expect(familyDone(f.errands).map((d) => [d.day, d.errands.length])).toEqual([['2026-12-31', 2], ['2026-12-30', 1]]);
});
