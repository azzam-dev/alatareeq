import { formatMinutes } from './compose';
import { checkReminders, pendingTurns, turnsNeeded, type GateContext } from './gate';
import { sameShops, sellsCategory } from './placeSource';
import type { Place, Reminder, Settings } from './types';

/**
 * التنبيهات تضبط نفسها من ردود المستخدم (طلب صاحب المشروع ٢٧ ديسمبر ٢٠٢٦)، بدل إعدادي «أقصى تأخير» و«تنبيهات كل مشوار».
 * شيئين يتعلمون، وكل واحد من دليله هو بس:
 *   - `count`: نكرر التنبيه أكثر ولا أقل. ما يشيل دور أي نوع محل يحتاجه (`alertLimit`).
 *   - `delay`: كم دقيقة يرضى يتأخر، من المحلات اللي تأخره صدق بس (`isFar`): «لا» على محل بنصف دقيقة ما تقول شي عن التأخير.
 * وما نسكّت نوع محل لأنه يرفضه (صاحب المشروع ما عجبته): اللي في قائمته يبقى ينبه عنه كل مشوار.
 *
 * الدرس من الطلعة كلها، مو من الضغطة: «لا» على بقالة ثم «اذهب» للي بعدها يعني يبي البقالة (مشوار ٢٤ ديسمبر).
 * والتطنيش دليل ضعيف (`IGNORED`): أغلب الوقت السواق ما يقدر يضغط.
 */
export interface AlertLearning {
  count: number;
  delay: number;
  /** الطلعة الحالية: ردودها تتجمع هنا، وتنحسب مع بداية الطلعة الجاية (`settle`). محفوظة، فما تضيع لو انقفل التطبيق */
  open: Outing | null;
}

export interface Outing {
  /** آخر تنبيه أو رد فيها */
  at: number;
  types: Record<string, TypeReplies>;
}

interface TypeReplies {
  /** التذاكير اللي نبهنا عنها، ومن متى */
  ids: string[];
  since: number;
  went?: boolean;
  refused?: boolean;
  /** «جبته خلاص» أو «المحل مقفل»: ما يقول شي عن رغبته بالتنبيه */
  moot?: boolean;
  farWent?: boolean;
  farRefused?: boolean;
}

export type Reply = 'alerted' | 'go' | 'notHere' | 'later' | 'done' | 'closed';

export const NO_LEARNING: AlertLearning = { count: 0, delay: 0, open: null };

/** البداية، وأقل وأكثر شي يوصل له التعلم */
export const BASE_ALERTS = 3;
export const MAX_ALERTS = 6;
export const BASE_DELAY_MIN = 3;
/** درسين بنفس الاتجاه = درجة وحدة، فضغطة غلط لحالها ما تغيّر شي */
const PER_LEVEL = 2;
const COUNT = { min: -4, max: 6 };
const DELAY = { min: -2, max: 6 };
/** طلعة كاملة بدون ولا رد = ربع رفض، وما ينزّل لحاله أكثر من درجة وحدة */
const IGNORED = 0.25;
/** وقفة أقل من كذا (دخل محل وطلع) نفس الطلعة: المشوار نفسه ينتهي بعد ٣ د وقوف */
export const OUTING_GAP_MS = 60 * 60_000;
/** علّم على الغرض «تم» خلال هالمدة من التنبيه: التنبيه نفعه حتى لو ما ضغط «اذهب» */
const BOUGHT_WITHIN_MS = 6 * 60 * 60_000;

const level = (score: number) => Math.trunc(score / PER_LEVEL);

/** يرجع أسرع مما ينزل: من تحت الصفر الدرس الزين بدرسين */
function bump(score: number, by: number, { min, max }: { min: number; max: number }): number {
  if (by > 0 && score < 0) return Math.min(0, score + 2 * by);
  return Math.min(max, Math.max(min, score + by));
}

// ——— اللي ينطبق الحين ———

/** أقصى تأخير للتنبيه وهو يسوق، بالدقايق (من ٢ إلى ٦) */
export function delayMin(l: AlertLearning): number {
  return BASE_DELAY_MIN + level(l.delay);
}

/** «رايح لوجهة»: المستخدم يختار محلاته بنفسه، فالتعلم يزيد له اختيارات وما يخفي عنه محل */
export function planDelayMin(l: AlertLearning): number {
  return Math.max(BASE_DELAY_MIN, delayMin(l));
}

/** المحل يأخره صدق (ثلثين الحد أو أكثر): ردّه عليه يقول شي عن التأخير */
export function isFar(l: AlertLearning, detourSeconds: number): boolean {
  return detourSeconds >= delayMin(l) * 40;
}

/**
 * كم تنبيه بهالمشوار: واحد لكل نوع محل يحتاجه (٣ بالقليل)، وفوقها أو تحتها اللي تعلمناه، و٦ بالكثير. اللي تعلمناه ينقص التكرار
 * بس: كل نوع ما جاه دور له مكان. `all`: التذاكير اللي ممكن يطلع لها محل. يحفظ عدد الأنواع في `trip.types`، عشان ما ينقص
 * الحد لما يضغط «اذهب» ويطلع الغرض من الحساب.
 */
export function alertLimit(l: AlertLearning, all: Reminder[], ctx: GateContext): number {
  const { trip } = ctx;
  trip.types = Math.max(trip.types ?? 0, turnsNeeded(checkReminders(all, ctx).eligible));
  const learned = Math.max(BASE_ALERTS, trip.types) + level(l.count);
  return Math.min(MAX_ALERTS, Math.max(learned, trip.alerts + pendingTurns(all, ctx)));
}

// ——— التعلم ———

/** أنواع المحل للتذكير. مع `place`: النوع اللي ينطبق على هالمحل بس */
function shopsOf(r: Reminder, place?: Place): string[] {
  const t = r.target;
  if (!t) return [];
  if (t.kind === 'brand') return [`b:${t.brandId}`];
  if (t.kind === 'place') return [`p:${t.place.id}`];
  const all = sameShops(t.categories);
  const here = place ? all.filter((c) => sellsCategory(place, c)).slice(0, 1) : [];
  return (here.length ? here : all).map((c) => `c:${c}`);
}

/** ينبهه أو يرد: ينحفظ في الطلعة الحالية وما يغيّر شي للحين. `far`: من `isFar` */
export function noteReply(
  l: AlertLearning, reply: Reply, d: { place?: Place; reminders: Reminder[]; far: boolean; now: number },
): AlertLearning {
  const types = { ...l.open?.types };
  for (const r of d.reminders) {
    for (const key of shopsOf(r, d.place)) {
      const had = types[key] ?? { ids: [], since: d.now };
      const x: TypeReplies = { ...had, ids: had.ids.includes(r.id) ? had.ids : [...had.ids, r.id] };
      if (reply === 'go') { x.went = true; x.farWent ||= d.far; }
      if (reply === 'notHere' || reply === 'later') x.refused = true;
      // «مو بهالمشوار» عن الغرض نفسه، مو عن بعد المحل
      if (reply === 'notHere') x.farRefused ||= d.far;
      if (reply === 'done' || reply === 'closed') x.moot = true;
      types[key] = x;
    }
  }
  return { ...l, open: { at: d.now, types } };
}

type Verdict = 'wanted' | 'refused' | 'ignored' | 'none';

function verdictOf(x: TypeReplies, reminders: Reminder[]): Verdict {
  if (x.went) return 'wanted';
  if (x.moot) return 'none';
  const bought = reminders.some((r) => x.ids.includes(r.id) && r.status === 'done' && !r.expiredAt
    && r.doneAt !== undefined && r.doneAt >= x.since && r.doneAt <= x.since + BOUGHT_WITHIN_MS);
  if (bought) return 'wanted';
  return x.refused ? 'refused' : 'ignored';
}

/** يحسب الطلعة اللي خلصت، مرة وحدة. `reminders`: عشان نعرف اللي جابه فعلًا */
export function settle(l: AlertLearning, reminders: Reminder[]): AlertLearning {
  if (!l.open) return l;
  const list = Object.values(l.open.types).map((x) => ({ x, verdict: verdictOf(x, reminders) }));
  const of = (v: Verdict) => list.filter((i) => i.verdict === v).length;

  let { count, delay } = l;
  const net = Math.sign(of('wanted') - of('refused'));
  if (net) count = bump(count, net, COUNT);
  else if (!of('wanted') && of('ignored') && count > -PER_LEVEL) count = Math.max(-PER_LEVEL, count - IGNORED);

  if (list.some((i) => i.x.farWent)) delay = bump(delay, 1, DELAY);
  else if (list.some((i) => i.x.farRefused)) delay = bump(delay, -1, DELAY);

  return { count, delay, open: null };
}

/** الطلعة خلصت من ساعة أو أكثر: نحسبها. ينادى مع بداية كل مشوار حقيقي، وقبل العرض */
export function settleIfOver(l: AlertLearning, reminders: Reminder[], now: number): AlertLearning {
  return l.open && now - l.open.at >= OUTING_GAP_MS ? settle(l, reminders) : l;
}

/** اللي غيّر الإعدادين بنفسه قبل ما ينشالون: يبدأ من اللي اختاره (أقرب شي نقدر عليه)، ويتعلم من عنده */
export function learningFromSettings(s: Partial<Settings> | undefined): AlertLearning {
  const from = (v: number | undefined, base: number, { min, max }: { min: number; max: number }) =>
    (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, (v - base) * PER_LEVEL)) : 0);
  return { ...NO_LEARNING, count: from(s?.maxAlertsPerTrip, BASE_ALERTS, COUNT), delay: from(s?.maxDetourMin, BASE_DELAY_MIN, DELAY) };
}

// ——— العرض ———

/** وش تغيّر من استخدامه، بجملة وحدة. `null` = ما تغيّر شي */
export function learningText(l: AlertLearning): string | null {
  const n = level(l.count);
  const parts = [
    ...(n ? [n > 0 ? 'ننبهك أكثر' : 'ننبهك أقل'] : []),
    ...(level(l.delay) ? [`${n ? 'وما' : 'ما'} نأخرك أكثر من ${formatMinutes(delayMin(l) * 60)}`] : []),
  ];
  return parts.length ? `من استخدامك: ${parts.join('، ')}.` : null;
}
