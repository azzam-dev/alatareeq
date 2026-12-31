import { describe, expect, it } from 'vitest';
import { rankCategories } from './categoryUsage';
import { placeMatches, turnGate } from './gate';
import { GOOGLE_TYPES, googleTypesFor } from './googlePlaces';
import { CATEGORIES } from './lexicon';
import { alertNote, alertsAt, hasPlaceSource, isSilent, sourceOf, sourcesOf } from './placeSource';
import { askable, needsOf } from './tripPlan';
import { DEFAULT_SETTINGS, type CategoryId, type Place, type Reminder, type Trip } from './types';

const rem = (id: string, ...categories: CategoryId[]) => ({
  id, title: id, target: { kind: 'category', categories }, trigger: 'pass', status: 'active', createdAt: 0,
}) as Reminder;
const place = (name: string, ...categories: CategoryId[]): Place => ({ id: name, name, lat: 0, lon: 0, categories, brands: [] });

describe('كل فئة: تنبه، أو مربوطة بغيرها، أو مخفية', () => {
  it('المربوطة والمخفية', () => {
    const none = CATEGORIES.map((c) => c.id).filter((c) => !GOOGLE_TYPES[c]);
    expect(Object.fromEntries(none.map((c) => [c, sourceOf(c)]))).toEqual({
      produce: 'grocery', spices: 'grocery', fish: 'grocery', lighting: 'hardware', paint: 'hardware', kitchens: 'hardware', print: 'bookstore', medicalSupplies: 'pharmacy',
      perfume: null, optician: null, carpets: null, curtains: null, bags: null,
    });
  });
  it('ما فيه فئة ظاهرة وما تنبه أبد، والمربوطة مكتوب وين', () => {
    for (const { id } of CATEGORIES.filter((c) => hasPlaceSource(c.id))) {
      expect(googleTypesFor(sourcesOf([id])).length, id).toBeGreaterThan(0);
      // «أي عطارة» تقوله لحالها
      expect(!!alertsAt(id), id).toBe(!GOOGLE_TYPES[id] && id !== 'spices');
    }
    expect(hasPlaceSource('sweets')).toBe(true);
  });
});

describe('التنبيه: التذكير المحفوظ بفئته القديمة يشتغل', () => {
  it('خضار عند البقالة، وعدد للإنارة والدهان، ومكتبة للطباعة', () => {
    expect(placeMatches(rem('خضار', 'produce'), place('العميم للخضار والفواكه', 'grocery'))).toBe(true);
    expect(placeMatches(rem('بوية', 'paint'), place('عدد وأدوات', 'hardware'))).toBe(true);
    expect(placeMatches(rem('طباعة', 'print'), place('مكتبة سول العربية لخدمات الطالب', 'bookstore'))).toBe(true);
    expect(placeMatches(rem('عكاز', 'medicalSupplies'), place('النهدي', 'pharmacy'))).toBe(true);
    // العكس لا: البقالة ما صارت أي محل
    expect(placeMatches(rem('خبز', 'grocery'), place('عدد', 'hardware'))).toBe(false);
  });
  it('السمك عند السوبرماركت ومحلات السمك، مو التموينات الصغيرة', () => {
    for (const n of ['سوق الاسماك والدجاج', 'أسواق التميمي', 'هايبر بنده', 'كارفور', 'سوبر ماركت الصفا']) expect(placeMatches(rem('سمك', 'fish'), place(n, 'grocery')), n).toBe(true);
    for (const n of ['تموينات الفلاح', 'بقالة النور', 'مؤسسة العارف للمياه']) expect(placeMatches(rem('سمك', 'fish'), place(n, 'grocery')), n).toBe(false);
  });
  it('المخفية ما تنبه، ونطلب من المستخدم يختار', () => {
    expect(isSilent(rem('نظارات', 'optician').target)).toBe(true);
    expect(isSilent(rem('قماش', 'curtains', 'tailor').target)).toBe(false);
    expect(isSilent(null)).toBe(false);
    expect(alertNote(rem('خضار', 'produce').target)).toBe('البقالات ومحلات الخضار');
    expect(alertNote(rem('طماطم', 'grocery', 'produce').target)).toBeUndefined();
  });
});

describe('بدون طلبات Google زيادة', () => {
  it('السيرفر ما ينسأل إلا عن فئات لها أنواع، والمكررة مرة وحدة', () => {
    expect(sourcesOf(['produce', 'grocery', 'fish', 'optician', 'paint'])).toEqual(['grocery', 'hardware']);
    expect(askable(['produce', 'grocery'])).toEqual(['grocery']);
    expect(rankCategories(['pharmacy', 'grocery'], [rem('1', 'produce'), rem('2', 'fish'), rem('3', 'pharmacy')])).toEqual(['grocery', 'pharmacy']);
  });
  it('«رايح لوجهة»: خضار وخبز من نفس المحل، والسمك لحاله', () => {
    const needs = needsOf([rem('طماطم', 'grocery', 'produce'), rem('خبز', 'grocery'), rem('خضار', 'produce'), rem('سمك', 'fish'), rem('نظارات', 'optician')], 0);
    expect(needs.map((n) => [n.reminders.map((r) => r.id), n.searchable])).toEqual([[['طماطم', 'خبز', 'خضار'], true], [['سمك'], true], [['نظارات'], false]]);
    expect(needs[0].target).toEqual({ kind: 'category', categories: ['grocery'] });
  });
  it('دور واحد من حد المشوار للخضار والبقالة', () => {
    const trip = { id: 't', startedAt: 0, alerts: 1, notified: {}, itemAlerts: { fuel: 1 }, askedPassed: [], distanceM: 0 } as Trip;
    const ctx = { now: 0, trip, settings: { ...DEFAULT_SETTINGS, maxAlertsPerTrip: 3 } };
    const fuel = rem('fuel', 'fuel');
    // باقي تنبيهين، ونوع واحد ينتظر: المحطة تقدر تنعاد
    expect(turnGate([fuel], [fuel, rem('خضار', 'produce'), rem('خبز', 'grocery')], ctx)).toBeNull();
    expect(turnGate([fuel], [fuel, rem('خضار', 'produce'), rem('بنادول', 'pharmacy')], ctx)).toBe('turn');
  });
});
