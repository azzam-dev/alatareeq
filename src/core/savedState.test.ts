import { describe, expect, it } from 'vitest';
import { savedAsk, savedEntries, savedLearned, savedLearning, savedReminders, savedSettings, savedTarget } from './savedState';
import { DEFAULT_SETTINGS } from './types';

const NOW = new Date(2026, 11, 28, 10).getTime();
const known = (c: string) => ['grocery', 'pharmacy'].includes(c);
let n = 0;
const id = () => `new${++n}`;
const read = (v: unknown) => savedReminders(v, known, id, NOW);
const bread = { id: 'a', title: 'خبز', target: { kind: 'category', categories: ['grocery'] }, trigger: 'pass', status: 'active', createdAt: 1 };

describe('المحفوظ الخربان ما يضيّع الباقي', () => {
  it('عنصر خربان ينشال لحاله', () => {
    expect(read([null, 5, 'خبز', { id: 'x' }, bread]).map((r) => r.title)).toEqual(['خبز']);
    expect(read('مو قائمة')).toEqual([]);
  });
  it('التذكير السليم يرجع مثل ما هو', () => {
    const r = read([{ ...bread, deadline: 9, priority: 'high', lastNotifiedAt: 3, raw: 'ابي خبز' }])[0];
    expect(r).toMatchObject({ ...bread, deadline: 9, priority: 'high', lastNotifiedAt: 3, raw: 'ابي خبز' });
  });
  it('محل خربان: يبقى الغرض بدون محل', () => {
    for (const target of [{ kind: 'brand' }, { kind: 'xyz' }, { kind: 'category' }, { kind: 'place', place: { id: 'p', lat: 'x' } }, 7]) {
      expect(read([{ ...bread, target }])).toMatchObject([{ title: 'خبز', target: null }]);
    }
    expect(savedTarget({ kind: 'category', categories: ['grocery', 'انشالت'] }, known)).toEqual({ kind: 'category', categories: ['grocery'] });
  });
  it('أرقام وحقول غلط ترجع للافتراضي، والرقم المكرر يتغيّر', () => {
    const [a, b] = read([{ ...bread, deadline: 'بكرة', status: 'شي', priority: 1 }, bread]);
    expect(a).toMatchObject({ deadline: undefined, status: 'active', priority: undefined });
    expect(b.id).not.toBe(a.id);
  });
  it('المحلات المحفوظة: المربع الخربان ينشال لحاله', () => {
    const good = ['1:1|grocery', { at: 5, places: [{ id: 'gp:1', name: 'بقالة', lat: 24, lon: 46 }] }];
    expect(savedEntries([good, null, ['2:2|x', { at: 5, places: null }], ['3:3|x', { at: 5, places: [null] }]])).toEqual([good]);
    expect(savedEntries({})).toEqual([]);
  });
  it('الإعدادات', () => {
    expect(savedSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(savedSettings({ quietStart: null, quietEnd: '25:00', speak: false })).toEqual({ ...DEFAULT_SETTINGS, speak: false });
    expect(savedSettings({ quietStart: '22:30' }).quietStart).toBe('22:30');
  });
  it('التعلم والتفضيلات والسؤال المعلق', () => {
    expect(savedLearning({}, null)).toEqual({ count: 0, delay: 0, open: null });
    expect(savedLearning(undefined, { maxDetourMin: 5 }).delay).toBe(4);
    expect(savedLearning({ count: 2, delay: 1, open: { at: 1, types: { x: 5 } } }, null)).toEqual({ count: 2, delay: 1, open: null });
    expect(Object.keys(savedLearned({ a: null, b: { item: 'خبز', target: { kind: 'category', categories: ['grocery'] }, at: 1 } }, known))).toEqual(['b']);
    expect(savedAsk({ reminderIds: ['a'] }, NOW)).toBeNull();
    expect(savedAsk({ alertId: 'z', reminderIds: ['a', 4], place: { id: 'p', name: 'بنده', lat: 24, lon: 46 }, at: 2 }, NOW))
      .toMatchObject({ alertId: 'z', reminderIds: ['a'], at: 2 });
  });
  it('«انتهى موعدها» ما ياخذ وقت إنجاز، فـ«رجّعها» ترجعه عادي', () => {
    const [r] = savedReminders([{ id: 'a', title: 'خبز', status: 'done', createdAt: 5, expiredAt: 9, target: { kind: 'category', categories: ['grocery'] } }], known, () => 'n', NOW);
    expect([r.doneAt, r.expiredAt]).toEqual([undefined, 9]);
  });
});
