import { describe, expect, it } from 'vitest';
import { areaOf } from './brandAreas';
import { distanceM, offset, type LatLon } from './geo';
import { tileOf } from './placeTiles';
import {
  aheadOnly, brandPoints, CHECK_PER_NEED, checkPoints, googleMapsUrl, guessDrive, judgeDrive, leftOut, makeLine, MAX_STOPS, maxOffM, nearOnLine,
  needsOf, optionsFor, pickPlace, PLAN_REQUESTS, pointAt, sampleLine, spread, stopsOf, tilesAlong, tilesToAsk, toCheck, toOption,
  viaTurnsBack, type Leg, type Picks,
} from './tripPlan';
import type { CategoryId, Place, Reminder, Target } from './types';

const NOW = 1_798_000_000_000;
const start: LatLon = { lat: 24.7, lon: 46.68 };
const cat = (...categories: CategoryId[]): Target => ({ kind: 'category', categories });
const rem = (id: string, target: Target | null, over: Partial<Reminder> = {}): Reminder => ({
  id, title: id, trigger: 'pass', status: 'active', createdAt: 0, target, ...over,
});
const place = (id: string, p: LatLon, ...categories: CategoryId[]): Place => ({ id, name: id, ...p, categories, brands: [] });

/** خط مستقيم شمالًا ١٠ كم */
const north = makeLine([start, offset(start, 0, 4000), offset(start, 0, 10_000)]);
/** محل على بعد `along` من البداية، و`off` متر يمين الخط */
const at = (along: number, off: number) => offset(offset(start, 0, along), 90, off);

describe('وش تحتاج', () => {
  it('يجمع الأغراض اللي من نفس المحل، ويترك المنتهي والمؤجل واللي بدون محل', () => {
    const needs = needsOf([
      rem('خبز', cat('grocery')), rem('بنادول', cat('pharmacy')), rem('حليب', cat('grocery')),
      rem('خلص', cat('fuel'), { status: 'done' }), rem('بعدين', cat('fuel'), { notBefore: NOW + 1000 }), rem('بدون', null),
    ], NOW);
    expect(needs.map((n) => n.reminders.map((r) => r.id))).toEqual([['خبز', 'حليب'], ['بنادول']]);
  });
  it('ترتيب الفئات ما يفرق، والبراند غير فئته', () => {
    const needs = needsOf([
      rem('a', cat('grocery', 'pharmacy')), rem('b', cat('pharmacy', 'grocery')), rem('c', { kind: 'brand', brandId: 'panda', label: 'بنده' }),
    ], NOW);
    expect(needs).toHaveLength(2);
  });
  it('فئة ما لها نوع عند Google ما نسأل عنها', () => {
    expect(needsOf([rem('a', cat('optician')), rem('b', cat('pharmacy'))], NOW).map((n) => n.searchable)).toEqual([false, true]);
  });
});

describe('خط المشوار', () => {
  it('البعد عن الخط ومكانه عليه', () => {
    const r = nearOnLine(north, at(6000, 300));
    expect(r.offM).toBeGreaterThan(290);
    expect(r.offM).toBeLessThan(310);
    expect(Math.abs(r.alongM - 6000)).toBeLessThan(30);
  });
  it('قبل البداية ينحسب من البداية', () => {
    const r = nearOnLine(north, offset(start, 180, 500));
    expect(r.alongM).toBe(0);
    expect(Math.round(r.offM / 10)).toBe(50);
  });
  it('النقاط متقاربة وفيها البداية والنهاية', () => {
    const s = sampleLine(north, 150);
    expect(s[0].alongM).toBe(0);
    expect(s[s.length - 1].alongM).toBeCloseTo(north.length, 3);
    for (let i = 1; i < s.length; i++) expect(s[i].alongM - s[i - 1].alongM).toBeLessThanOrEqual(300);
  });
  it('خط بنفس البداية والنهاية ما يعطي NaN', () => {
    const line = makeLine([start, start]);
    expect(nearOnLine(line, at(100, 0)).offM).toBeGreaterThan(90);
    expect(tilesAlong(line, 400).length).toBeGreaterThan(0);
  });
});

describe('المحلات على الطريق', () => {
  const [need] = needsOf([rem('بنادول', cat('pharmacy'))], NOW);
  const MAX = 180;

  it('القريب من الخط بس، الأقل تأخير أول ثم الأقرب من البداية', () => {
    const got = optionsFor(need, [
      place('بعيد', at(3000, 2000), 'pharmacy'), place('ثاني', at(7000, 20), 'pharmacy'), place('أول', at(2000, 30), 'pharmacy'),
      place('جنب', at(1000, 350), 'pharmacy'), place('بقالة', at(1000, 0), 'grocery'),
    ], north, MAX);
    expect(got.map((o) => o.place.id)).toEqual(['أول', 'ثاني', 'جنب']);
  });
  it('حد المسافة يطابق حد الدقائق', () => {
    const off = maxOffM(MAX);
    expect(optionsFor(need, [place('a', at(3000, off - 15), 'pharmacy')], north, MAX)).toHaveLength(1);
    expect(optionsFor(need, [place('a', at(3000, off + 15), 'pharmacy')], north, MAX)).toHaveLength(0);
  });
  it('محل محدد باسمه يطلع حتى لو بعيد', () => {
    const [n] = needsOf([rem('أبوي', { kind: 'place', place: { id: 'x', name: 'بيت أبوي', ...at(1000, 9000) } })], NOW);
    expect(optionsFor(n, [], north, MAX).map((o) => o.place.name)).toEqual(['بيت أبوي']);
  });
});

describe('كله قدامك على نفس الطريق', () => {
  const [need] = needsOf([rem('قهوة', cat('cafe'))], NOW);
  const cafe = (id: string, p: LatLon) => place(id, p, 'cafe');
  /** جزء مسار يمر بهالنقاط، بسرعة ١٠ م/ث */
  const leg = (points: LatLon[], uturn = false): Leg => {
    const l = makeLine(points);
    return { distance: l.length, duration: l.length / 10, uturn, coords: points, times: l.at.map((d) => d / 10) };
  };
  const timed = makeLine(north.coords, north.at.map((d) => d / 10));
  it('ديورة في طريقك أصلًا (طلعة مول) ما تنحسب على المحل، والثانية تنحسب', () => {
    const own = makeLine(north.coords, timed.times, [1]);
    own.uturns = [300];
    const p = at(1500, 30);
    const o = toOption(cafe('x', p), own);
    const [a, , b] = checkPoints(own, o);
    const one = [leg([a, p], true), leg([p, b])] as [Leg, Leg];
    const two = [leg([a, p], true), leg([p, b], true)] as [Leg, Leg];
    expect(judgeDrive(own, o, one).turnsBack).toBe(false);
    expect(judgeDrive(own, o, two).turnsBack).toBe(true);
    expect(judgeDrive(timed, toOption(cafe('x', p), timed), one).turnsBack).toBe(true);
    expect(viaTurnsBack(own, [leg(own.coords, true)], one)).toBe(false);
  });
  const judge = (p: LatLon, before: LatLon[], after: LatLon[], uturn = false) => {
    const o = toOption(cafe('x', p), timed);
    const [a, , b] = checkPoints(timed, o);
    return judgeDrive(timed, o, [leg([a, ...before, p]), leg([p, ...after, b], uturn)]);
  };

  it('جهتك من الطريق يمين، والجهة الثانية يسار', () => {
    expect(toOption(cafe('يمين', at(3000, 40)), north).right).toBe(true);
    expect(toOption(cafe('يسار', at(3000, -40)), north).right).toBe(false);
  });
  it('اللي وراك من البداية واللي بعد الوجهة ما يطلع أبد', () => {
    const got = optionsFor(need, [
      cafe('وراك', at(-150, 30)), cafe('بعد الوجهة', at(10_200, 30)), cafe('لاصق بالبداية', at(60, 30)), cafe('أول الطريق', at(300, 30)),
      cafe('عند الوجهة', at(9_990, 30)),
    ], north, 180);
    expect(got.map((o) => o.place.id)).toEqual(['لاصق بالبداية', 'أول الطريق', 'عند الوجهة']);
  });
  it('عند لفّة في الطريق يطلع، بس بعد اللي مثله بدون زاوية', () => {
    const turn = makeLine([start, at(3000, 0), at(3000, 3000)]);
    const got = optionsFor(need, [
      cafe('قبل اللفة', at(2700, 30)), cafe('الزاوية', at(2960, 30)), cafe('بعد اللفة على طول', at(2970, 80)), cafe('بعدها', at(2970, 400)),
    ], turn, 180);
    expect(got.map((o) => o.place.id)).toHaveLength(4);
    const same = new Map(got.map((o) => [o.place.id, { extraSec: 10, extraM: 40, turnsBack: false }]));
    expect(aheadOnly(got, same, 180).map((o) => o.place.id)).toEqual(['قبل اللفة', 'بعدها', 'الزاوية', 'بعد اللفة على طول']);
  });
  it('جهتك أول حتى لو الجهة الثانية أقرب من البداية', () => {
    const got = optionsFor(need, [cafe('يسار', at(1000, -30)), cafe('يمين', at(5000, 30))], north, 180);
    expect(got.map((o) => o.place.id)).toEqual(['يمين', 'يسار']);
  });
  it('محل على جهتك ومدخله من الطريق: مقبول وبدون وقت زيادة تقريبًا', () => {
    const d = judge(at(5000, 30), [at(5000, 0)], [at(5010, 0)]);
    expect(d.turnsBack).toBe(false);
    expect(d.extraSec).toBeLessThan(15);
  });
  it('الجهة الثانية وبينكم جزيرة: تعدّيه وترجع له، مرفوض حتى لو قالت الخدمة ما فيه ديورة', () => {
    expect(judge(at(5000, -30), [at(5700, 0), at(5700, -25)], [at(4300, -25), at(4300, 0)]).turnsBack).toBe(true);
  });
  it('الجهة الثانية والشارع بدون جزيرة: مقبول', () => {
    expect(judge(at(5000, -20), [at(5000, 0)], [at(5010, 0)]).turnsBack).toBe(false);
  });
  it('ديورة وحدة تكفي للرفض', () => {
    expect(judge(at(5000, 30), [at(5000, 0)], [at(5010, 0)], true).turnsBack).toBe(true);
  });
  it('الحكم بالوقت مو بالمسافة: دخلة طويلة سريعة تنعرض، واللي فوق حدك يروح لـ«ليش»', () => {
    const near = judge(at(5000, 350), [at(5000, 0)], [at(5000, 0)]);
    expect(near.extraM).toBeGreaterThan(600);
    expect(near.turnsBack).toBe(false);
    const list = optionsFor(need, [cafe('قريب', at(5000, 350)), cafe('بعيد', at(6000, 300)), cafe('ديورة', at(7000, 30))], north, 180);
    const drives = new Map([['قريب', near], ['بعيد', { ...near, extraSec: 260 }], ['ديورة', { extraSec: 20, extraM: 50, turnsBack: true }]]);
    expect(aheadOnly(list, drives, 180).map((o) => o.place.id)).toEqual(['قريب']);
    expect(leftOut(list, drives, 180).map((o) => o.place.id)).toEqual(['ديورة', 'بعيد']);
  });
  it('الجولة الثانية تفحص اللي ما انفحص بس', () => {
    const list = optionsFor(need, Array.from({ length: 20 }, (_, i) => cafe(`م${i}`, at(300 + i * 400, 30))), north, 180);
    const done = new Map(toCheck(list).map((o) => [o.place.id, { extraSec: 0, extraM: 0, turnsBack: true }]));
    expect(toCheck(list, done)).toHaveLength(20 - CHECK_PER_NEED);
    expect(toCheck(list, done).some((o) => done.has(o.place.id))).toBe(false);
  });
  it('شارع جانبي قريب مقبول، ولفّة ترجّعك على طريقك مرفوضة', () => {
    expect(judge(at(5000, 150), [at(5000, 0)], [at(5150, 150), at(5150, 0)]).turnsBack).toBe(false);
    expect(judge(at(5000, 150), [at(5350, 0), at(5350, 150)], [at(4800, 150), at(4800, 0)]).turnsBack).toBe(true);
  });
  it('خدمة المسار واقفة: جهتك والملاصق للطريق بس', () => {
    const turns = (p: LatLon) => guessDrive(toOption(cafe('x', p), north)).turnsBack;
    expect([turns(at(5000, 40)), turns(at(5000, -40)), turns(at(5000, 300))]).toEqual([false, true, true]);
  });
  it('اللي ما انحكم عليه أو يرجّعك ما ينعرض، والأقل لفّة أول', () => {
    const list = optionsFor(need, [cafe('لفة', at(1000, 30)), cafe('سيدا', at(4000, 30)), cafe('يرجع', at(2000, 30)), cafe('مجهول', at(3000, 30))], north, 180);
    const drives = new Map([
      ['لفة', { extraSec: 80, extraM: 450, turnsBack: false }], ['سيدا', { extraSec: 5, extraM: 40, turnsBack: false }],
      ['يرجع', { extraSec: 5, extraM: 40, turnsBack: true }],
    ]);
    expect(aheadOnly(list, drives, 180).map((o) => o.place.id)).toEqual(['سيدا', 'لفة']);
  });
  it('نتأكد من عدد محدود موزع على الطريق، وأغلبه على جهتك', () => {
    const many = Array.from({ length: 40 }, (_, i) => [cafe(`ي${i}`, at(200 + i * 240, 30)), cafe(`س${i}`, at(200 + i * 240, -30))]).flat();
    const got = toCheck(optionsFor(need, many, north, 180));
    expect(got).toHaveLength(CHECK_PER_NEED);
    expect(got.filter((o) => o.right).length).toBeGreaterThanOrEqual(9);
    expect(Math.max(...got.map((o) => o.alongM))).toBeGreaterThan(8000);
  });
  it('المسار النهائي: ديورة كانت في طريقك أصلًا ما تنحسب على المحلات', () => {
    const straight = leg(north.coords);
    const turned = leg(north.coords, true);
    expect(viaTurnsBack(north, [straight], [straight])).toBe(false);
    expect(viaTurnsBack(north, [straight], [turned])).toBe(true);
    expect(viaTurnsBack(north, [turned], [turned])).toBe(false);
    expect(viaTurnsBack(north, [straight], [leg([at(0, 0), at(5000, 0), at(4000, 20), at(10_000, 0)])])).toBe(true);
  });
  it('نقطة على الخط: مكانها واتجاهها ووقتها', () => {
    const p = pointAt(timed, 2500);
    expect(distanceM(p, at(2500, 0))).toBeLessThan(5);
    expect(Math.round(p.sec)).toBe(250);
    expect(Math.min(p.bearing, 360 - p.bearing)).toBeLessThan(1);
  });
});

describe('الاختيار ونقاط التوقف', () => {
  const needs = needsOf([rem('خبز', cat('grocery')), rem('بنادول', cat('pharmacy')), rem('بنزين', cat('fuel'))], NOW);
  const [g, p, f] = needs;

  it('الترتيب بالطريق مو بترتيب الاختيار', () => {
    const picks: Picks = {
      [g.key]: place('بقالة', at(8000, 50), 'grocery'), [p.key]: place('صيدلية', at(1000, 50), 'pharmacy'),
      [f.key]: place('محطة', at(4000, 50), 'fuel'),
    };
    expect(stopsOf(picks, needs, north).map((s) => s.place.id)).toEqual(['صيدلية', 'محطة', 'بقالة']);
  });
  it('هايبر فيه صيدلية: نقطة وحدة للغرضين، وما يبدّل اللي اخترته قبل', () => {
    const hyper = place('هايبر', at(3000, 50), 'grocery', 'pharmacy');
    const picks = pickPlace({}, needs, g.key, hyper)!;
    const stops = stopsOf(picks, needs, north);
    expect(stops).toHaveLength(1);
    expect(stops[0].reminders.map((r) => r.id)).toEqual(['خبز', 'بنادول']);
    const mine = place('صيدليتي', at(1000, 0), 'pharmacy');
    expect(pickPlace({ [p.key]: mine }, needs, g.key, hyper)![p.key]).toBe(mine);
  });
  it('أكثر من حد نقاط التوقف ما ينختار، والاختيار لغرض خلص ما ينحسب', () => {
    const many = needsOf(Array.from({ length: MAX_STOPS + 1 }, (_, i) =>
      rem(`r${i}`, { kind: 'brand', brandId: `name:${i}`, label: `${i}` })), NOW);
    let picks: Picks | null = {};
    for (let i = 0; i < MAX_STOPS; i++) picks = pickPlace(picks!, many, many[i].key, place(`p${i}`, at(i * 1000, 0)));
    expect(stopsOf(picks!, many, north)).toHaveLength(MAX_STOPS);
    expect(pickPlace(picks!, many, many[MAX_STOPS].key, place('زايد', at(100, 0)))).toBeNull();
    expect(pickPlace(picks!, many.slice(1), many[MAX_STOPS].key, place('بدل اللي خلص', at(100, 0)))).not.toBeNull();
  });
});

describe('وش نسأل Google عنه', () => {
  const tiles = tilesAlong(north, 400);

  it('مربعات الطريق بالترتيب، وفيها البداية والنهاية', () => {
    const ids = tiles.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain(tileOf(start.lat, start.lon));
    expect(ids).toContain(tileOf(offset(start, 0, 10_000).lat, start.lon));
    expect(tiles.filter((t) => t.insideM > 0).length).toBeLessThanOrEqual(8);
  });
  it('كل محل ضمن الحد يكون مربعه من مربعات الطريق', () => {
    const ids = new Set(tiles.map((t) => t.id));
    for (let along = 0; along <= 10_000; along += 370) {
      for (const off of [-390, -200, 0, 200, 390]) {
        const p = at(along, off);
        expect(ids.has(tileOf(p.lat, p.lon))).toBe(true);
      }
    }
  });
  it('ما يتجاوز الميزانية، حتى مع طلب ثاني لكل مربع', () => {
    const long = tilesAlong(makeLine([start, offset(start, 0, 300_000)]), 400);
    expect(tilesToAsk(long, 3, PLAN_REQUESTS)).toHaveLength(8);
    expect(tilesToAsk(long, 3, 5)).toHaveLength(2);
    expect(tilesToAsk(long, 1, 5)).toHaveLength(5);
    expect(tilesToAsk(long, 3, 0)).toEqual([]);
    expect(tilesToAsk(long, 0, 8)).toEqual([]);
    expect(tilesToAsk([], 2, 8)).toEqual([]);
  });
  it('موزعة على الطريق كله، والأولى منها كمان', () => {
    expect(spread([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], 4)).toEqual([1, 7, 4, 10]);
    expect(spread([1, 2], 5)).toEqual([1, 2]);
  });
  it('مناطق البراند: منطقة لكل ١٢ كم قبل أرباعها', () => {
    const pts = brandPoints(makeLine([start, offset(start, 0, 30_000)]));
    const areas = new Set(pts.map((p) => areaOf(p.lat, p.lon)));
    expect(areas.size).toBeGreaterThanOrEqual(3);
    expect(pts.length).toBeGreaterThan(areas.size);
    expect(new Set(pts.slice(0, areas.size).map((p) => areaOf(p.lat, p.lon))).size).toBe(areas.size);
  });
});

describe('رابط خرائط Google', () => {
  const [need] = needsOf([rem('خبز', cat('grocery'))], NOW);
  const stop = (id: string, along: number) => ({ place: place(id, at(along, 0), 'grocery'), reminders: need.reminders });
  const parse = (u: string) => new URL(u).searchParams;

  it('الوجهة ونقاط التوقف بترتيبها وأرقامها، والبداية من موقع الجوال', () => {
    const q = parse(googleMapsUrl({ lat: 24.8, lon: 46.7 }, [stop('gp:AAA', 1000), stop('gp:BBB', 2000)]));
    expect(q.get('api')).toBe('1');
    expect(q.has('origin')).toBe(false);
    expect(q.get('destination')).toBe('24.800000,46.700000');
    expect(q.get('waypoints')!.split('|')).toHaveLength(2);
    expect(q.get('waypoint_place_ids')).toBe('AAA|BBB');
    expect(q.get('travelmode')).toBe('driving');
  });
  it('محل بدون رقم عند Google: الإحداثيات بس، عشان الأرقام ما تنزاح', () => {
    const q = parse(googleMapsUrl({ lat: 24.8, lon: 46.7, id: 'gp:D' }, [stop('gp:AAA', 1000), stop('sp:x', 2000)], start));
    expect(q.has('waypoint_place_ids')).toBe(false);
    expect(q.get('waypoints')!.split('|')).toHaveLength(2);
    expect(q.get('destination_place_id')).toBe('D');
    expect(q.get('origin')).toBe('24.700000,46.680000');
  });
  it('بدون محلات، وتسع محلات تحت حد طول الرابط', () => {
    expect(parse(googleMapsUrl({ lat: 24.8, lon: 46.7 }, [])).has('waypoints')).toBe(false);
    const nine = Array.from({ length: 12 }, (_, i) => stop(`gp:ChIJ${'x'.repeat(23)}${i}`, i * 500));
    const url = googleMapsUrl({ lat: 24.8, lon: 46.7 }, nine, start);
    expect(parse(url).get('waypoints')!.split('|')).toHaveLength(MAX_STOPS);
    expect(url.length).toBeLessThan(2048);
  });
});
