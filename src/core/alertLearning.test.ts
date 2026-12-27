import { describe, expect, it } from 'vitest';
import {
  alertLimit, delayMin, isFar, learningFromSettings, learningText, noteReply, NO_LEARNING, OUTING_GAP_MS, planDelayMin,
  settle, settleIfOver, type AlertLearning, type Reply,
} from './alertLearning';
import { checkReminders, detourGate, markAlerted, onWrongPlace, preGate, releaseOnPass, turnGate } from './gate';
import { DEFAULT_SETTINGS, type CategoryId, type Place, type Reminder, type Trip } from './types';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const NOW = new Date(2026, 11, 24, 20, 28).getTime();

const rem = (id: string, target: Reminder['target'], over: Partial<Reminder> = {}): Reminder => ({
  id, title: id, trigger: 'pass', status: 'active', createdAt: NOW - 30 * DAY, target, ...over,
});
const cat = (...categories: CategoryId[]): Reminder['target'] => ({ kind: 'category', categories });
const shop = (id: string, ...categories: CategoryId[]): Place => ({ id, name: id, lat: 0, lon: 0, categories, brands: [] });
const newTrip = (): Trip => ({ id: 't', startedAt: 0, alerts: 0, notified: {}, askedPassed: [], distanceM: 0 });

const fuel = rem('fuel', cat('fuel'));
const milk = rem('milk', cat('grocery'));
const bread = rem('bread', cat('grocery'));
const shampoo = rem('shampoo', cat('pharmacy', 'grocery'));
const panadol = rem('panadol', cat('pharmacy'));
const jarir = rem('jarir', { kind: 'brand', brandId: 'jarir', label: 'جرير' });
const laundry = rem('laundry', cat('laundry'));
const station = shop('s1', 'fuel');
const grocery = shop('g1', 'grocery');
const pharmacy = shop('p1', 'pharmacy');

/** طلعة: كل عنصر محل نبهنا عنده وأغراضه والرد (بدونه = طنّش) وكم ثانية يأخره */
type Step = [Place, Reminder[], Exclude<Reply, 'alerted'> | null, number?];
function outing(l: AlertLearning, now: number, steps: Step[], reminders: Reminder[] = []): AlertLearning {
  let x = settleIfOver(l, reminders, now);
  for (const [place, rs, reply, sec = 40] of steps) {
    const d = { place, reminders: rs, far: isFar(x, sec), now };
    x = noteReply(x, 'alerted', d);
    if (reply) x = noteReply(x, reply, d);
  }
  return x;
}
/** نفس الطلعة كم يوم ورا بعض، محسوبة كلها */
function days(n: number, steps: Step[], from: AlertLearning = NO_LEARNING, start = NOW): AlertLearning {
  let l = from;
  for (let i = 0; i < n; i++) l = settle(outing(l, start + i * DAY, steps), []);
  return l;
}
const limit = (l: AlertLearning, all: Reminder[], trip = newTrip()) =>
  alertLimit(l, all, { now: NOW, trip, settings: DEFAULT_SETTINGS });

describe('كم تنبيه بالمشوار', () => {
  it('البداية: تنبيه لكل نوع محل، ٣ بالقليل و٦ بالكثير', () => {
    expect(limit(NO_LEARNING, [milk, bread])).toBe(3);
    expect(limit(NO_LEARNING, [fuel, milk, bread, shampoo, panadol, jarir, laundry])).toBe(5);
    const many = (['fuel', 'grocery', 'pharmacy', 'laundry', 'bakery', 'cafe', 'restaurant'] as CategoryId[]).map((c) => rem(c, cat(c)));
    expect(limit(NO_LEARNING, many)).toBe(6);
  });

  it('طلعة وحدة ما تغيّر شي، لا فوق ولا تحت', () => {
    expect(limit(days(1, [[grocery, [milk], 'go']]), [milk])).toBe(3);
    expect(limit(days(1, [[grocery, [milk], 'notHere']]), [milk])).toBe(3);
  });

  it('يروح: يزيد درجة كل طلعتين، لين ٦', () => {
    const go: Step[] = [[grocery, [milk], 'go']];
    expect([2, 4, 6, 20].map((n) => limit(days(n, go), [milk]))).toEqual([4, 5, 6, 6]);
  });

  it('يرفض: ينقص التكرار بس، وكل نوع يبقى له دور', () => {
    const l = days(10, [[station, [fuel], 'notHere']]);
    expect(limit(l, [milk])).toBe(1);
    expect(limit(l, [fuel, milk, panadol, jarir])).toBe(4);
  });

  it('الحد ما ينقص وسط المشوار لما يضغط «اذهب» ويطلع الغرض من الحساب', () => {
    const trip = newTrip();
    expect(limit(NO_LEARNING, [fuel, milk, panadol, jarir, laundry], trip)).toBe(5);
    trip.alerts = 1;
    markAlerted(trip, ['fuel'], station);
    expect(limit(NO_LEARNING, [milk, panadol, jarir, laundry], trip)).toBe(5);
  });
});

describe('وش ينحسب من الردود', () => {
  it('«لا» على محل ثم «اذهب» لثاني من نفس النوع = يبي النوع', () => {
    const l = settle(outing(NO_LEARNING, NOW, [[grocery, [milk], 'notHere'], [shop('g2', 'grocery'), [milk], 'go']]), []);
    expect(l.count).toBe(1);
  });

  it('طنّش بس علّم «تم» بعدها: التنبيه نفعه', () => {
    const steps: Step[] = [[grocery, [milk], null]];
    const done = { ...milk, status: 'done' as const, doneAt: NOW + HOUR };
    expect(settle(outing(NO_LEARNING, NOW, steps), [done]).count).toBe(1);
    // بعد يومين من مكان ثاني، أو فات موعده: ما له علاقة بالتنبيه
    expect(settle(outing(NO_LEARNING, NOW, steps), [{ ...done, doneAt: NOW + 2 * DAY }]).count).toBe(-0.25);
    expect(settle(outing(NO_LEARNING, NOW, steps), [{ ...done, expiredAt: NOW + HOUR }]).count).toBe(-0.25);
  });

  it('التطنيش لحاله: ٨ طلعات تنقص تنبيه، وما ينزل بعدها', () => {
    const ignore: Step[] = [[grocery, [milk], null]];
    expect(limit(days(7, ignore), [milk])).toBe(3);
    expect(limit(days(8, ignore), [milk])).toBe(2);
    const l = days(60, ignore);
    expect(limit(l, [milk])).toBe(2);
  });

  it('«جبته خلاص» و«المحل مقفل» ما يغيّرون شي', () => {
    for (const reply of ['done', 'closed'] as const) {
      const done = { ...milk, status: 'done' as const, doneAt: NOW };
      expect(settle(outing(NO_LEARNING, NOW, [[grocery, [milk], reply]]), [done])).toEqual(NO_LEARNING);
    }
  });

  it('وقفات نفس الطلعة درس واحد، وينحسب بعد ساعة من آخر تنبيه', () => {
    let l = NO_LEARNING;
    for (let i = 0; i < 4; i++) l = outing(l, NOW + i * 20 * 60_000, [[grocery, [milk], 'notHere']]);
    expect(l.count).toBe(0);
    const last = NOW + 60 * 60_000;
    expect(settleIfOver(l, [], last + OUTING_GAP_MS - 1)).toBe(l);
    const after = settleIfOver(l, [], last + OUTING_GAP_MS);
    expect(after.count).toBe(-1);
    expect(after.open).toBeNull();
  });

  it('يرجع أسرع مما نزل: ١٠ طلعات رفض، وطلعتين «اذهب» ترجّعه مثل أول', () => {
    const bad = days(10, [[station, [fuel], 'notHere']]);
    expect(limit(bad, [milk])).toBe(1);
    expect(limit(days(2, [[grocery, [milk], 'go']], bad), [milk])).toBe(3);
  });
});

describe('أقصى تأخير', () => {
  it('محل قريب ما يقول شي عن التأخير، لا «اذهب» ولا «لا»', () => {
    expect(delayMin(days(10, [[grocery, [milk], 'go', 45]]))).toBe(3);
    expect(delayMin(days(10, [[grocery, [milk], 'notHere', 45]]))).toBe(3);
  });
  it('يروح للبعيد: دقيقة زيادة كل طلعتين، لين ٦', () => {
    expect(delayMin(days(1, [[grocery, [milk], 'go', 160]]))).toBe(3);
    expect(delayMin(days(2, [[grocery, [milk], 'go', 160]]))).toBe(4);
    // عند ٤ د: ١٦٠ ث هي الثلثين، وعند ٥ ما عاد هو بعيد
    expect(delayMin(days(30, [[grocery, [milk], 'go', 160]]))).toBe(5);
    expect(delayMin(days(30, [[grocery, [milk], 'go', 230]]))).toBe(6);
  });
  it('يرفض البعيد: لين دقيقتين، ويرجع', () => {
    const l = days(10, [[grocery, [milk], 'notHere', 170]]);
    expect(delayMin(l)).toBe(2);
    expect(detourGate(150, { ...DEFAULT_SETTINGS, maxDetourMin: delayMin(l) })).toBe('detour');
    expect(delayMin(days(1, [[grocery, [milk], 'go', 100]], l))).toBe(3);
  });
  it('«مو بهالمشوار» والتطنيش ما يقصّرون التأخير', () => {
    expect(delayMin(days(10, [[grocery, [milk], 'later', 170]]))).toBe(3);
    expect(delayMin(days(10, [[grocery, [milk], null, 170]]))).toBe(3);
  });
  it('«رايح لوجهة»: التعلم يزيد وما يخفي محل', () => {
    expect(planDelayMin(days(10, [[grocery, [milk], 'notHere', 170]]))).toBe(3);
    expect(planDelayMin(days(2, [[grocery, [milk], 'go', 160]]))).toBe(4);
  });
});

describe('نوع يرفضه كل مرة ما يسكت (قرار صاحب المشروع)', () => {
  it('بعد ٣٠ طلعة رفض: كل نوع في القائمة له دور', () => {
    const l = days(30, [[grocery, [milk], 'notHere'], [pharmacy, [panadol], 'later']]);
    const trip = newTrip();
    for (const [i, r] of [milk, panadol, fuel, jarir].entries()) {
      const ctx = { now: NOW, trip, settings: { ...DEFAULT_SETTINGS, maxAlertsPerTrip: limit(l, [milk, panadol, fuel, jarir], trip) } };
      expect(checkReminders([r], ctx).eligible).toEqual([r]);
      expect(trip.alerts < ctx.settings.maxAlertsPerTrip).toBe(true);
      trip.alerts += 1;
      markAlerted(trip, [r.id], shop(`x${i}`, 'grocery'));
    }
  });
});

describe('الترقية والعرض', () => {
  it('اللي غيّر الإعدادين يبدأ من اختياره', () => {
    expect(learningFromSettings(undefined)).toEqual(NO_LEARNING);
    expect(learningFromSettings({ maxDetourMin: 3, maxAlertsPerTrip: 3 })).toEqual(NO_LEARNING);
    const l = learningFromSettings({ maxDetourMin: 5, maxAlertsPerTrip: 6 });
    expect([delayMin(l), limit(l, [milk])]).toEqual([5, 6]);
    const out = learningFromSettings({ maxDetourMin: 10, maxAlertsPerTrip: 1 });
    expect([delayMin(out), limit(out, [milk])]).toEqual([6, 1]);
  });
  it('جملة وحدة، وبس لو تغيّر شي', () => {
    expect(learningText(NO_LEARNING)).toBeNull();
    expect(learningText(days(1, [[grocery, [milk], 'go', 160]]))).toBeNull();
    expect(learningText(days(3, [[grocery, [milk], 'notHere', 170]]))).toBe('من استخدامك: ننبهك أقل، وما نأخرك أكثر من دقيقتين.');
    expect(learningText(days(2, [[grocery, [milk], 'go', 40]]))).toBe('من استخدامك: ننبهك أكثر.');
    expect(learningText({ ...NO_LEARNING, delay: 2 })).toBe('من استخدامك: ما نأخرك أكثر من 4 دقائق.');
  });
});

/** نفس ترتيب `checkPassBy` في محرك الجوال، بمشوار ٢٤ ديسمبر الحقيقي (المحلات والردود والثواني من سجله) */
describe('مشوار ٢٤ ديسمبر ٢٠٢٦ وبعده', () => {
  const all = [fuel, milk, bread, shampoo, panadol, jarir];
  type Meet = [Place, 'go' | 'notHere' | null, number];
  function drive(l0: AlertLearning, start: number, items: Reminder[], road: Meet[]): { l: AlertLearning; alerts: string[]; limit: number } {
    let l = settleIfOver(l0, items, start);
    let active = items;
    const trip = newTrip();
    const alerts: string[] = [];
    road.forEach(([place, reply, sec], i) => {
      const now = start + i * 60_000;
      const settings = { ...DEFAULT_SETTINGS, quietEnabled: false, maxDetourMin: delayMin(l) };
      const matched = active.filter((r) => (r.target?.kind === 'brand' ? place.brands.includes(r.target.brandId)
        : r.target?.kind === 'category' && r.target.categories.some((c) => place.categories.includes(c))));
      const base = { now, trip, settings };
      const ctx = { ...base, settings: { ...settings, maxAlertsPerTrip: alertLimit(l, active, base) } };
      trip.limit = ctx.settings.maxAlertsPerTrip;
      const { eligible } = checkReminders(matched, ctx);
      if (!eligible.length || preGate({ angle: 0, along: 800, speedMs: 15 }, ctx) || turnGate(eligible, active, ctx) || detourGate(sec, ctx.settings)) return;
      trip.alerts += 1;
      trip.nextAlertAt = now + 45_000;
      markAlerted(trip, eligible.map((r) => r.id), place);
      alerts.push(place.id);
      const d = { place, reminders: eligible, far: isFar(l, sec), now };
      l = noteReply(l, 'alerted', d);
      if (reply) l = noteReply(l, reply, d);
      if (reply === 'go') active = active.filter((r) => !eligible.includes(r));
      else if (reply === 'notHere') onWrongPlace(trip, eligible.map((r) => r.id), false);
      else releaseOnPass(trip, place.id);
    });
    return { l, alerts, limit: trip.limit! };
  }
  const road: Meet[] = [
    [station, 'go', 33], [grocery, 'notHere', 41], [shop('g2', 'grocery'), 'go', 45],
    [pharmacy, null, 40], [{ ...shop('j1', 'bookstore'), brands: ['jarir'] }, null, 70],
  ];

  it('الصيدلية وجرير ياخذون دورهم، وما تعلم شي سلبي من «لا» البقالة', () => {
    const r = drive(NO_LEARNING, NOW, all, road);
    expect(r.alerts).toEqual(['s1', 'g1', 'g2', 'p1', 'j1']);
    expect(r.limit).toBe(4);
    const l = settle(r.l, all);
    expect(l).toEqual({ count: 1, delay: 0, open: null });
  });

  it('مثال على كم مشوار: يرفض البقالة ٧ أيام ورا بعض، وتبقى تنبه مع المحطة والبنادول', () => {
    const items = [fuel, milk, panadol];
    const day: Meet[] = [[station, 'go', 33], [grocery, 'notHere', 41], [pharmacy, 'go', 40]];
    let l = NO_LEARNING;
    const seen: string[][] = [];
    for (let i = 0; i < 7; i++) {
      const r = drive(l, NOW + i * DAY, items, day);
      l = r.l;
      seen.push(r.alerts);
    }
    expect(seen).toEqual(Array(7).fill(['s1', 'g1', 'p1']));
  });
});
