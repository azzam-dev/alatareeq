import { describe, expect, it } from 'vitest';
import { fromDoc, mergeDocs, readDoc, sameDoc, toDoc, type AccountDoc } from './accountDoc';
import { DEFAULT_SETTINGS, type Reminder } from './types';

const NOW = new Date('2026-12-31T18:00:00+03:00').getTime();
const place = { id: 'gp:1', name: 'بقالة النور', lat: 24.7, lon: 46.6 };
const rem = (id: string, x: Partial<Reminder> = {}): Reminder => ({
  id, title: 'خبز', target: { kind: 'category', categories: ['grocery'] }, trigger: 'pass', status: 'active', createdAt: NOW, ...x,
});
const doc = (...reminders: Reminder[]): AccountDoc => toDoc({ reminders, learned: {}, settings: DEFAULT_SETTINGS });
const ids = (d: AccountDoc) => d.reminders.map((r) => r.id);
const known = () => true;
let n = 0;
const newId = () => `n${++n}`;

describe('اللي ينحفظ في الحساب', () => {
  it('وين راح والكلام اللي كتبه يبقون في الجوال', () => {
    const full = rem('a', { raw: 'أبي خبز', donePlace: place, notFoundAt: { place, at: NOW }, snoozedTripId: 't', lastNotifiedAt: NOW });
    const d = doc(full);
    expect(JSON.stringify(d)).not.toMatch(/بقالة|أبي|24\.7/);
    const back = fromDoc(d, { reminders: [full], learned: {}, settings: DEFAULT_SETTINGS });
    expect(back.reminders[0]).toEqual(full);
  });

  it('ترتيب الحقول والفاضي منها ما يحسب تغيير', () => {
    const d = doc(rem('a', { deadline: undefined }));
    const shuffled = JSON.parse(JSON.stringify(d), (_k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).reverse()) : v)) as AccountDoc;
    expect(sameDoc(d, shuffled)).toBe(true);
  });

  it('حساب خربان أو فاضي ينقرا بدون أخطاء', () => {
    expect(readDoc(null, known, newId, NOW).reminders).toEqual([]);
    expect(readDoc({ reminders: [{ id: 'x' }, rem('ok')], learned: 5, settings: 'x' }, known, newId, NOW).reminders).toHaveLength(1);
  });
});

describe('الدمج', () => {
  it('أول دخول: ينجمعون، ونفس الغرض مرة وحدة، وما ينحذف شي', () => {
    const here = doc(rem('a'), rem('b', { title: 'حليب' }), rem('old', { status: 'done', doneAt: NOW }));
    const there = doc(rem('z'), rem('y', { title: 'بنادول' }));
    expect(ids(mergeDocs(null, here, there)).sort()).toEqual(['b', 'old', 'y', 'z']);
  });

  it('أول دخول والجوال فاضي: ما يمسح الحساب', () => {
    expect(ids(mergeDocs(null, doc(), doc(rem('z'))))).toEqual(['z']);
  });

  it('إضافة من كل جوال: الثنتين تبقى', () => {
    const base = doc(rem('a'));
    expect(ids(mergeDocs(base, doc(rem('b'), rem('a')), doc(rem('c'), rem('a')))).sort()).toEqual(['a', 'b', 'c']);
  });

  it('حذف من جهة وما تغيّر في الثانية: ينحذف', () => {
    const base = doc(rem('a'), rem('b'));
    expect(ids(mergeDocs(base, doc(rem('a')), base))).toEqual(['a']);
    expect(ids(mergeDocs(base, base, doc(rem('b'))))).toEqual(['b']);
  });

  it('حذفه هنا وعدّله هناك: يبقى', () => {
    const base = doc(rem('a'));
    const edited = doc(rem('a', { title: 'خبز بر' }));
    expect(mergeDocs(base, doc(), edited).reminders[0].title).toBe('خبز بر');
    expect(mergeDocs(base, edited, doc()).reminders[0].title).toBe('خبز بر');
  });

  it('جابه من جوال وعدّله من الثاني: جابه', () => {
    const base = doc(rem('a'));
    const done = doc(rem('a', { status: 'done', doneAt: NOW }));
    const edited = doc(rem('a', { priority: 'high' }));
    expect(mergeDocs(base, edited, done).reminders[0].status).toBe('done');
    expect(mergeDocs(base, done, edited).reminders[0].status).toBe('done');
  });

  it('الإعدادات: أول دخول من الحساب، وبعدها اللي غيّر', () => {
    const quiet = (quietStart: string) => toDoc({ reminders: [], learned: {}, settings: { ...DEFAULT_SETTINGS, quietStart } });
    expect(mergeDocs(null, quiet('23:00'), quiet('21:00')).settings.quietStart).toBe('21:00');
    expect(mergeDocs(quiet('21:00'), quiet('22:00'), quiet('21:00')).settings.quietStart).toBe('22:00');
    expect(mergeDocs(quiet('21:00'), quiet('21:00'), quiet('20:00')).settings.quietStart).toBe('20:00');
  });

  it('اختيارات المحلات: الأحدث لو تغيّرت في الجهتين', () => {
    const l = (at: number, id: string) => toDoc({ reminders: [], learned: { خبز: { item: 'خبز', target: { kind: 'brand', brandId: id, label: id }, at } }, settings: DEFAULT_SETTINGS });
    expect(mergeDocs(l(1, 'x'), l(5, 'here'), l(9, 'there')).learned['خبز'].at).toBe(9);
    expect(mergeDocs(l(1, 'x'), toDoc({ reminders: [], learned: {}, settings: DEFAULT_SETTINGS }), l(1, 'x')).learned).toEqual({});
  });

  it('بعد الدمج مرتين ما يتغير شي', () => {
    const m = mergeDocs(doc(rem('a')), doc(rem('b'), rem('a')), doc(rem('a'), rem('c', { createdAt: NOW - 5 })));
    expect(sameDoc(mergeDocs(m, m, m), m)).toBe(true);
  });
});
