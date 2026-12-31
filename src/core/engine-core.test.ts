import { describe, expect, it } from 'vitest';
import { formatDetour, formatDistance, reasonText } from './compose';
import { estimateDetour } from './detour';
import {
  checkReminders, countAlert, detourGate, IGNORE_GAP_MS, inQuietHours, markAlerted, moveSpot, onAnswered, onTurnedAway, onWrongPlace, placeMatches, preGate, rankCandidates,
  releaseOnPass, REPLY_GAP_MS, tripAt, turnGate, wantOther,
} from './gate';
import { offset, relativeTo } from './geo';
import { ModeTracker } from './motion';
import { DEFAULT_SETTINGS, type CategoryId, type Place, type Reminder, type Trip } from './types';

const me = { lat: 24.7, lon: 46.68 };
const trip = (over: Partial<Trip> = {}): Trip => ({ id: 't1', startedAt: 0, alerts: 0, notified: {}, askedPassed: [], distanceM: 0, ...over });
const rem = (over: Partial<Reminder> = {}): Reminder => ({
  id: 'r1', title: 'دواء', trigger: 'pass', status: 'active', createdAt: 0,
  target: { kind: 'category', categories: ['pharmacy'] }, ...over,
});
const pharmacy: Place = { id: 'p1', name: 'صيدلية', lat: 0, lon: 0, categories: ['pharmacy'], brands: [] };

describe('geo', () => {
  it('مكان قدامك مباشرة', () => {
    const p = offset(me, 0, 700);
    const r = relativeTo(me, 0, p);
    expect(r.distance).toBeCloseTo(700, 0);
    expect(r.angle).toBeLessThan(1);
    expect(r.along).toBeCloseTo(700, 0);
  });
  it('مكان وراك', () => {
    const r = relativeTo(me, 0, offset(me, 180, 500));
    expect(r.angle).toBeCloseTo(180, 0);
  });
});

describe('detour L0', () => {
  it('نفس الجهة: تحويلة شبه صفر', () => {
    const d = estimateDetour({ routeDistanceM: 720, alongM: 700, crossM: 20 });
    expect(d.seconds).toBeLessThan(15);
    expect(d.uturn).toBe(false);
  });
  it('مثال الخطة: ٣٠٠ م في الجهة الثانية ← حوالي ٨ دقائق', () => {
    const d = estimateDetour({ routeDistanceM: 2300, alongM: 300, crossM: 40 });
    expect(d.uturn).toBe(true);
    expect(d.seconds).toBeGreaterThan(420);
    expect(detourGate(d.seconds, DEFAULT_SETTINGS)).toBe('detour');
  });
});

describe('gate', () => {
  const ctx = { now: 10 * 60_000, trip: trip(), settings: { ...DEFAULT_SETTINGS, quietEnabled: false } };
  it('يرفض المكان اللي وراك', () => {
    expect(preGate({ angle: 75, along: 500, speedMs: 15 }, ctx)).toBe('behind');
  });
  it('يرفض لو قريب مرّة', () => {
    expect(preGate({ angle: 5, along: 90, speedMs: 15 }, ctx)).toBe('late');
  });
  it('الميزانية والتهدئة', () => {
    expect(preGate({ angle: 5, along: 800, speedMs: 15 }, { ...ctx, trip: trip({ alerts: 3 }) })).toBe('budget');
    expect(preGate({ angle: 5, along: 800, speedMs: 15 }, { ...ctx, trip: trip({ alerts: 1, lastAlertAt: ctx.now - 60_000 }) })).toBe('cooldown');
    expect(preGate({ angle: 5, along: 800, speedMs: 15 }, { ...ctx, trip: trip({ alerts: 1, lastAlertAt: ctx.now - 5 * 60_000 }) })).toBeNull();
  });
  it('الجوال: وقت التنبيه الجاي يسبق مدة الإعدادات', () => {
    const at = (over: Partial<Trip>) => preGate({ angle: 5, along: 800, speedMs: 15 }, { ...ctx, trip: trip({ alerts: 1, lastAlertAt: ctx.now - 30_000, ...over }) });
    // رد على التنبيه قبل ٣٠ ثانية: ٢٠ ثانية تكفي، حتى لو الإعدادات ٤ دقايق
    expect(at({ nextAlertAt: ctx.now - 30_000 + REPLY_GAP_MS })).toBeNull();
    // ما رد: ننتظر ٤٥ ثانية، مو ٣ دقايق (برا المدن تفوّت كيلوات)
    expect(IGNORE_GAP_MS).toBe(45_000);
    expect(at({ nextAlertAt: ctx.now - 30_000 + IGNORE_GAP_MS })).toBe('cooldown');
    expect(at({ nextAlertAt: ctx.now - 50_000 + IGNORE_GAP_MS })).toBeNull();
  });
  it('لاحقًا وسبق التنبيه', () => {
    const res = checkReminders([
      rem({ id: 'a', snoozedTripId: 't1' }),
      rem({ id: 'b' }),
      rem({ id: 'c', status: 'done' }),
      rem({ id: 'd', notBefore: ctx.now + 1 }),
    ], { ...ctx, trip: trip({ notified: { b: 'p1' } }) });
    expect(res.eligible).toHaveLength(0);
    expect(res.excluded.map((e) => e.reason)).toEqual(['snoozed', 'notified', 'notBefore']);
  });
  it('ساعات الهدوء تلف بعد منتصف الليل', () => {
    const s = DEFAULT_SETTINGS;
    expect(inQuietHours(s, new Date(2026, 0, 1, 23, 30))).toBe(true);
    expect(inQuietHours(s, new Date(2026, 0, 1, 5, 59))).toBe(true);
    expect(inQuietHours(s, new Date(2026, 0, 1, 12, 0))).toBe(false);
  });
  it('مطابقة الفئة والبراند', () => {
    expect(placeMatches(rem(), pharmacy)).toBe(true);
    expect(placeMatches(rem({ target: { kind: 'brand', brandId: 'jarir', label: 'جرير' } }), pharmacy)).toBe(false);
  });
  it('الترتيب: الموعد النهائي أولًا ثم التحويلة', () => {
    const a = { place: pharmacy, reminders: [rem()], detourSeconds: 30, distance: 500 };
    const b = { place: pharmacy, reminders: [rem({ deadline: 5 })], detourSeconds: 120, distance: 900 };
    const c = { place: pharmacy, reminders: [rem()], detourSeconds: 10, distance: 900 };
    expect(rankCandidates([a, b, c])).toEqual([b, c, a]);
  });
});

describe('التنبيه عن الغرض مربوط بالمحل', () => {
  const ctx = { now: 10 * 60_000, settings: { ...DEFAULT_SETTINGS, quietEnabled: false } };
  const milk = rem({ id: 'milk', title: 'حليب', target: { kind: 'category', categories: ['grocery'] } });
  const bread = rem({ id: 'bread', title: 'خبز', target: { kind: 'category', categories: ['grocery'] } });

  it('قبل ما تتجاوز المحل: الأغراض ما تنبه عند غيره، والسبب فيه اسم المحل', () => {
    const t = trip();
    markAlerted(t, ['milk', 'bread'], { id: 'g1', name: 'الصويا ماركت' });
    const res = checkReminders([milk, bread], { ...ctx, trip: t });
    expect(res.eligible).toHaveLength(0);
    expect(res.excluded[0]).toMatchObject({ reason: 'notified', at: 'الصويا ماركت' });
    expect(reasonText('notified', { settings: ctx.settings, at: 'الصويا ماركت' })).toBe('نبهناك عن نفس الأغراض عند الصويا ماركت، ننتظر تتجاوزه');
  });

  it('تجاوزت المحل بدون ما توقف: الأغراض ترجع تنبه عند اللي بعده', () => {
    const t = trip();
    markAlerted(t, ['milk', 'bread'], { id: 'g1', name: 'الصويا ماركت' });
    expect(releaseOnPass(t, 'g1')).toEqual(['milk', 'bread']);
    expect(checkReminders([milk, bread], { ...ctx, trip: t }).eligible).toHaveLength(2);
  });

  it('تجاوز محل ما نبهنا عنه ما يغيّر شي', () => {
    const t = trip();
    markAlerted(t, ['milk'], { id: 'g1', name: 'الصويا ماركت' });
    expect(releaseOnPass(t, 'g2')).toEqual([]);
    expect(t.notified).toEqual({ milk: 'g1' });
  });

  it('تجاوزت محلين لنفس الغرض: نسكت عنه لين ينتهي المشوار', () => {
    const t = trip();
    markAlerted(t, ['milk'], { id: 'g1', name: 'الصويا ماركت' });
    releaseOnPass(t, 'g1');
    markAlerted(t, ['milk', 'bread'], { id: 'g2', name: 'أسواق طيبة' });
    // الخبز أول مرة ينبه، فيرجع؛ الحليب ثاني مرة
    expect(releaseOnPass(t, 'g2')).toEqual(['bread']);
    const res = checkReminders([milk, bread], { ...ctx, trip: t });
    expect(res.eligible.map((r) => r.id)).toEqual(['bread']);
    expect(res.excluded[0].reason).toBe('passedTwice');
    // مشوار جديد: يرجع
    expect(checkReminders([milk], { ...ctx, trip: trip() }).eligible).toHaveLength(1);
  });
});

describe('الدور لكل نوع محل في حد المشوار', () => {
  const settings = { ...DEFAULT_SETTINGS, quietEnabled: false };
  const cat = (id: string, ...categories: CategoryId[]) => rem({ id, title: id, target: { kind: 'category', categories } });
  const fuel = cat('fuel', 'fuel');
  const milk = cat('milk', 'grocery');
  const bread = cat('bread', 'grocery');
  const shampoo = cat('shampoo', 'pharmacy', 'grocery');
  const panadol = cat('panadol', 'pharmacy');
  const jarir = rem({ id: 'jarir', target: { kind: 'brand', brandId: 'jarir', label: 'جرير' } });
  const all = [fuel, milk, bread, shampoo, panadol, jarir];

  /** محل قدامك على ٨٠٠ م، مثل `checkPassBy` في محرك الجوال: ينبه ولا السبب */
  const meet = (t: Trip, id: string, rems: Reminder[], active: Reminder[], now: number) => {
    const ctx = { now, trip: t, settings };
    const chk = checkReminders(rems, ctx);
    if (!chk.eligible.length) return chk.excluded[0].reason;
    const why = preGate({ angle: 5, along: 800, speedMs: 15 }, ctx) ?? turnGate(chk.eligible, active, ctx);
    if (why) return why;
    t.alerts += 1;
    t.lastAlertAt = now;
    t.nextAlertAt = now + REPLY_GAP_MS;
    markAlerted(t, chk.eligible.map((r) => r.id), { id, name: id });
    return 'alert';
  };
  const groceries = [milk, bread, shampoo];
  const pharmacies = [shampoo, panadol];

  it('مشوار ٢٤ ديسمبر بردوده: المحطة، بقالة «مو هذا المحل»، بقالة ثانية، والبنادول ياخذ دوره', () => {
    const t = trip();
    expect(meet(t, 'station', [fuel], all, 100_000)).toBe('alert');
    // «اذهب»: اللي تنتظر «رحت له؟» تطلع من التذاكير
    let active = all.filter((r) => r !== fuel);
    expect(meet(t, 'g1', groceries, active, 130_000)).toBe('alert');
    onWrongPlace(t, ['milk', 'bread', 'shampoo'], false, 140_000);
    expect(t.alerts).toBe(1);
    expect(meet(t, 'g2', groceries, active, 160_000)).toBe('alert');
    active = active.filter((r) => !groceries.includes(r));
    expect(meet(t, 'p1', [panadol], active, 190_000)).toBe('alert');
    expect(t.alerts).toBe(3);
    expect(meet(t, 'j1', [jarir], [jarir], 220_000)).toBe('budget');
  });

  it('ما رديت: البقالة الثانية تنتظر، والصيدلية والمحطة ياخذون دورهم', () => {
    const t = trip();
    const active = [fuel, milk, bread, shampoo, panadol];
    expect(meet(t, 'g1', groceries, active, 100_000)).toBe('alert');
    releaseOnPass(t, 'g1');
    expect(meet(t, 'g2', groceries, active, 200_000)).toBe('turn');
    expect(meet(t, 'p1', pharmacies, active, 200_000)).toBe('alert');
    expect(meet(t, 's1', [fuel], active, 300_000)).toBe('alert');
  });

  it('ما فيه نوع ينتظر دوره: التكرار زي قبل، مرتين بالكثير', () => {
    const t = trip();
    expect(meet(t, 'g1', [milk], [milk], 100_000)).toBe('alert');
    releaseOnPass(t, 'g1');
    expect(meet(t, 'g2', [milk], [milk], 200_000)).toBe('alert');
    releaseOnPass(t, 'g2');
    expect(meet(t, 'g3', [milk], [milk], 300_000)).toBe('passedTwice');
  });

  it('بقى تنبيه زيادة عن الأنواع اللي تنتظر: نكرر', () => {
    const t = trip();
    expect(meet(t, 'g1', [milk], [milk, panadol], 100_000)).toBe('alert');
    releaseOnPass(t, 'g1');
    expect(meet(t, 'g2', [milk], [milk, panadol], 200_000)).toBe('alert');
    expect(meet(t, 'p1', [panadol], [milk, panadol], 300_000)).toBe('alert');
  });

  it('الغرض اللي ينفع لفئتين ما يحجز دور ثاني، والمؤجل ما يحجز', () => {
    const t = trip();
    markAlerted(t, ['milk'], { id: 'g1', name: 'g1' });
    releaseOnPass(t, 'g1');
    t.alerts = 1;
    // شامبو وبنادول تكفيهم صيدلية وحدة: دور واحد من اثنين باقية
    expect(turnGate([milk], [milk, shampoo, panadol], { now: 0, trip: t, settings })).toBeNull();
    t.alerts = 2;
    expect(turnGate([milk], [milk, shampoo, panadol], { now: 0, trip: t, settings })).toBe('turn');
    expect(turnGate([milk], [milk, { ...panadol, snoozedTripId: 't1' }], { now: 0, trip: t, settings })).toBeNull();
  });

  it('محل فيه غرض جديد مع غرض نبهنا عنه: مو تكرار', () => {
    const t = trip({ alerts: 2 });
    markAlerted(t, ['milk'], { id: 'g1', name: 'g1' });
    releaseOnPass(t, 'g1');
    expect(turnGate([milk, bread], [milk, bread, panadol, fuel], { now: 0, trip: t, settings })).toBeNull();
  });

  it('«مو هذا المحل» كل مرة: ينبه للي بعده دايم، ومن الرفض الثاني نريّحه ثم نرجع', () => {
    const t = trip();
    expect(meet(t, 'g1', [milk], [milk], 100_000)).toBe('alert');
    onWrongPlace(t, ['milk'], false, 100_000);
    expect(meet(t, 'g2', [milk], [milk], 125_000)).toBe('alert');
    onWrongPlace(t, ['milk'], false, 130_000);
    expect(t.alerts).toBe(0);
    expect(meet(t, 'g3', [milk], [milk], 200_000)).toBe('refused');
    expect(meet(t, 'g3', [milk], [milk], 251_000)).toBe('alert');
    onWrongPlace(t, ['milk'], false, 255_000);
    expect(meet(t, 'g4', [milk], [milk], 400_000)).toBe('refused');
    expect(meet(t, 'g4', [milk], [milk], 500_000)).toBe('alert');
  });

  it('رفض محل ثم ما رد على اللي بعده: الرفض ما ياكل من المرتين', () => {
    const t = trip();
    meet(t, 'g1', [milk], [milk], 100_000);
    onWrongPlace(t, ['milk'], false, 100_000);
    meet(t, 'g2', [milk], [milk], 200_000);
    releaseOnPass(t, 'g2');
    expect(meet(t, 'g3', [milk], [milk], 300_000)).toBe('alert');
    releaseOnPass(t, 'g3');
    expect(meet(t, 'g4', [milk], [milk], 400_000)).toBe('passedTwice');
  });

  it('سواقة ٣١ ديسمبر: اللي راح لها ما تاكل الحد، فالفرع الثاني من توأم القهوة ينبه حتى لو ما رد على الأول', () => {
    const cafe = rem({ id: 'cafe', target: { kind: 'brand', brandId: 'name:توأم القهوة', label: 'توأم القهوة' } });
    const t = trip();
    const list = [milk, panadol, cafe];
    meet(t, 'g1', [milk], list, 100_000);
    onAnswered(t, []);
    meet(t, 'p1', [panadol], [panadol, cafe], 200_000);
    onAnswered(t, []);
    // وقف عنده وقال «ما حصلته»
    wantOther(t, ['panadol']);
    expect(meet(t, 'p2', [panadol], [panadol, cafe], 300_000)).toBe('alert');
    onAnswered(t, []);
    expect(meet(t, 'c1', [cafe], [cafe], 400_000)).toBe('alert');
    releaseOnPass(t, 'c1');
    expect(meet(t, 'c2', [cafe], [cafe], 500_000)).toBe('alert');
    expect(t.alerts).toBe(2);
  });

  it('«المحل مقفل» مرتين: الغرض يبقى ينبه عند غيره', () => {
    const t = trip();
    meet(t, 'g1', [milk], [milk], 100_000);
    onWrongPlace(t, ['milk'], true, 0);
    meet(t, 'g2', [milk], [milk], 200_000);
    onWrongPlace(t, ['milk'], true, 0);
    expect(meet(t, 'g3', [milk], [milk], 300_000)).toBe('alert');
  });
});

describe('محلات جنب بعض وما رد عليها: تنبيه واحد', () => {
  const settings = { ...DEFAULT_SETTINGS, quietEnabled: false };
  const cat = (id: string, c: CategoryId) => rem({ id, title: id, target: { kind: 'category', categories: [c] } });
  const [milk, panadol, fuel, dress] = [cat('milk', 'grocery'), cat('panadol', 'pharmacy'), cat('fuel', 'fuel'), cat('dress', 'laundry')];
  const all = [milk, panadol, fuel, dress];
  /** السائق عند `at` م شمال، والمحل عند `shop` م شمال */
  const meet = (t: Trip, r: Reminder, at: number, shop: number, now: number, active = all) => {
    const [here, there] = [offset(me, 0, at), offset(me, 0, shop)];
    moveSpot(t, here, now);
    const ctx = { now, trip: tripAt(t, there), settings };
    const chk = checkReminders([r], ctx);
    if (!chk.eligible.length) return chk.excluded[0].reason;
    const why = preGate({ angle: 5, along: 800, speedMs: 5 }, ctx) ?? turnGate(chk.eligible, active, ctx);
    if (why) return why;
    const spot = countAlert(t, here, there, now);
    markAlerted(t, [r.id], { id: `${r.id}${shop}`, name: r.id });
    t.nextAlertAt = now + IGNORE_GAP_MS;
    return spot;
  };

  it('زحمة: ثلاث محلات جنب بعض أخذت الحد، ولما يطلع تنحسب واحد', () => {
    const t = trip();
    expect(meet(t, milk, 0, 300, 0)).toBeTypeOf('object');
    expect(meet(t, panadol, 100, 400, 60_000)).toBeTypeOf('object');
    expect(meet(t, fuel, 200, 600, 120_000)).toBeTypeOf('object');
    expect(t.alerts).toBe(3);
    // وهو بالزحمة: الحد مثل ما هو، فما تزيد
    expect(meet(t, dress, 300, 700, 180_000)).toBe('budget');
    // طلع منها
    expect(meet(t, dress, 900, 2000, 240_000)).toBeTypeOf('object');
    expect(t.alerts).toBe(2);
  });

  it('زحمة طويلة: يمشي ٦٠٠ م بـ٤ دقايق وباقي بنفس الزحمة', () => {
    const t = trip();
    meet(t, milk, 0, 300, 0);
    meet(t, panadol, 100, 400, 60_000);
    meet(t, fuel, 200, 600, 120_000);
    expect(meet(t, dress, 800, 1500, 360_000)).toBe('budget');
    expect(meet(t, dress, 1400, 2500, 420_000)).toBeTypeOf('object');
  });

  it('محل بعيد وهو واقف بنفس الزحمة: ينحسب معها', () => {
    const t = trip();
    meet(t, milk, 0, 300, 0);
    meet(t, panadol, 50, 1500, 60_000);
    expect(t.spot?.alerts).toBe(2);
  });

  it('السير العادي: كل تنبيه لحاله', () => {
    const t = trip();
    meet(t, milk, 0, 300, 0);
    meet(t, panadol, 700, 1500, 50_000);
    meet(t, fuel, 1400, 2500, 100_000);
    expect([t.alerts, t.spot?.alerts]).toEqual([3, 1]);
    expect(meet(t, dress, 2100, 3500, 150_000)).toBe('budget');
  });

  it('نفس الغرض مرتين بالزحمة: يسكت فيها، ومرة ثالثة بس لما يطلع', () => {
    const t = trip();
    const go = (at: number, shop: number, now: number) => meet(t, milk, at, shop, now, [milk]);
    expect(go(0, 300, 0)).toBeTypeOf('object');
    releaseOnPass(t, 'milk300');
    expect(go(310, 500, 60_000)).toBeTypeOf('object');
    releaseOnPass(t, 'milk500');
    expect(go(400, 700, 120_000)).toBe('passedTwice');
    expect(go(900, 1500, 170_000)).toBeTypeOf('object');
    releaseOnPass(t, 'milk1500');
    expect(go(1600, 2500, 220_000)).toBe('passedTwice');
    expect(go(3000, 4000, 300_000)).toBe('passedTwice');
  });

  it('رد على واحد من الزحمة: يطلع منها، والباقي ينحسب واحد', () => {
    const t = trip();
    meet(t, milk, 0, 300, 0);
    const spot = meet(t, panadol, 100, 400, 60_000);
    if (typeof spot === 'string') throw new Error(spot);
    onAnswered(t, ['panadol'], spot);
    expect([t.alerts, t.spot?.alerts]).toEqual([1, 1]);
    meet(t, fuel, 200, 600, 120_000);
    moveSpot(t, offset(me, 0, 800), 180_000);
    expect(tripAt(t, offset(me, 0, 3000)).alerts).toBe(1);
  });

  it('لفّ قبل محل من زحمة طلع منها: ما ينقص الحد مرتين', () => {
    const t = trip();
    meet(t, milk, 0, 300, 0);
    const spot = meet(t, panadol, 100, 400, 60_000);
    if (typeof spot === 'string') throw new Error(spot);
    meet(t, fuel, 900, 2000, 120_000);
    expect(t.alerts).toBe(2);
    onTurnedAway(t, ['panadol'], spot);
    expect(t.alerts).toBe(2);
    onTurnedAway(t, ['milk'], spot);
    expect(t.alerts).toBe(1);
  });
});

describe('mode', () => {
  it('يبدأ المشوار بعد سرعة مستمرة وينتهي بعد ٣ دقائق وقوف', () => {
    const m = new ModeTracker();
    const base = { hasPlaceReminders: true, approaching: false };
    expect(m.step({ ...base, t: 0, speed: 0 }).mode).toBe('stationary');
    m.step({ ...base, t: 1000, speed: 12 });
    const started = m.step({ ...base, t: 6000, speed: 12 });
    expect(started.tripStarted).toBe(true);
    expect(started.mode).toBe('driving');
    m.step({ ...base, t: 10_000, speed: 0 });
    expect(m.step({ ...base, t: 100_000, speed: 0 }).mode).toBe('driving');
    const ended = m.step({ ...base, t: 191_000, speed: 0 });
    expect(ended.tripEnded).toBe(true);
    expect(ended.mode).toBe('stationary');
  });
});

describe('compose', () => {
  it('تنسيق المسافة والتحويلة', () => {
    expect(formatDistance(712)).toBe('700 م');
    expect(formatDistance(1540)).toBe('1.5 كم');
    expect(formatDetour(20)).toBe('+أقل من دقيقة');
    expect(formatDetour(130)).toBe('+2 د');
  });
});
