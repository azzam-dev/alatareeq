import { targetLabel } from '../../../src/core/compose';
import { isAllDay, type DeadlineAlert } from '../../../src/core/deadline';
import { joinItems } from '../../../src/core/items';
import { alertNote, isSilent } from '../../../src/core/placeSource';
import type { EngineMode, Priority, Reminder, RemindBefore, SpecificPlace } from '../../../src/core/types';
import { dots, hoodName, savedName } from '../../../src/core/readableName';
import type { DeadlineNotification } from '../services/device';
import { branchOf } from '../services/places';

const LOCALE = 'ar-SA-u-nu-latn-ca-gregory';

/**
 * تجهيز صيغة التاريخ أثقل من كتابته، و`toLocale…` يجهزها من جديد مع كل سطر في القائمة. نجهزها مرة لكل صيغة، ومن جديد لو تغير توقيت الجوال
 */
const formats = new Map<string, Intl.DateTimeFormat>();
function write(ts: number, opts: Intl.DateTimeFormatOptions): string {
  const d = new Date(ts);
  // وقت خربان: `format` يرمي خطأ و`toLocale…` ما يرمي
  if (Number.isNaN(d.getTime())) return d.toLocaleString();
  const key = `${new Date().getTimezoneOffset()}${JSON.stringify(opts)}`;
  let f = formats.get(key);
  if (!f) formats.set(key, f = new Intl.DateTimeFormat(LOCALE, opts));
  return f.format(d);
}

/** حالة المحرك بكلمتين («مذكرة» والخريطة الحية) */
export const MODE_TEXT: Record<EngineMode, string> = {
  driving: 'نراقب طريقك',
  approaching: 'نقيّم مكان قدامك',
  cooldown: 'بعد تنبيه',
  stationary: 'ننتظر تتحرك',
  idle: 'ما فيه تذاكير مكانية',
};

export const PRIORITY_LABEL: Record<Priority, string> = { high: 'عالية', normal: 'عادية', low: 'منخفضة' };

function dayDiff(ts: number, now = new Date()): number {
  const a = new Date(ts); a.setHours(0, 0, 0, 0);
  const b = new Date(now); b.setHours(0, 0, 0, 0);
  return Math.round((a.getTime() - b.getTime()) / 86_400_000);
}

export function formatClock(ts: number): string {
  return write(ts, { hour: 'numeric', minute: '2-digit' });
}

export function formatWhen(ts: number, withClock = true): string {
  const d = dayDiff(ts);
  const day = d === 0 ? 'اليوم' : d === 1 ? 'بكرة' : d === -1 ? 'أمس'
    // سنة ثانية تنكتب: «1/1/2030» كان يبان كأنه هالسنة
    : write(ts, Math.abs(d) > 300 ? { day: 'numeric', month: 'short', year: 'numeric' } : { weekday: 'long', day: 'numeric', month: 'short' });
  return withClock ? `${day} ${formatClock(ts)}` : day;
}

/** آخر موعد: «الثلاثاء» لو اليوم كله (ينحفظ نهاية اليوم)، و«الثلاثاء ٥:٠٠ م» لو فيه ساعة */
export function formatDeadline(ts: number): string {
  return formatWhen(ts, !isAllDay(ts));
}

/** «ذكرني» بكلام المستخدم */
export const REMIND_LABEL: Record<RemindBefore, string> = {
  hour: 'قبل ساعة', hours3: 'قبل 3 ساعات', day: 'قبل يوم', morning: 'الصبح 9', eve: 'الليلة اللي قبل 9 م', none: 'لا تذكرني',
};

const HEADS: Record<Exclude<RemindBefore, 'none'>, string> = {
  hour: 'باقي ساعة', hours3: 'باقي 3 ساعات', day: 'باقي يوم', morning: 'آخر يوم اليوم', eve: 'آخر يوم بكرة',
};

/** «⏰ باقي ساعة: خبز، حليب» أو «⏰ آخر يوم اليوم: هدية» */
export function deadlineNotification(a: DeadlineAlert): DeadlineNotification {
  const items = joinItems(a.reminders.map((r) => r.title || 'تذكير'));
  const head = a.remind === 'none' ? '' : HEADS[a.remind];
  return {
    at: a.at,
    key: `${a.deadline}:${a.remind}`,
    title: `⏰ ${head}: ${items}`,
    body: a.allDay ? 'مرّ عليها قبل نهاية اليوم' : `آخر موعد ${formatWhen(a.deadline)}`,
  };
}

export function isOverdue(r: Reminder, now = Date.now()): boolean {
  return r.status === 'active' && !!r.deadline && r.deadline < now;
}

export function reminderMeta(r: Reminder): string[] {
  const at = alertNote(r.target);
  const out = [r.status === 'active' && isSilent(r.target) ? 'ما ينبهك: اضغط واختر محله' : targetLabel(r.target) + (at ? ` (${at})` : '')];
  if (r.notBefore && r.notBefore > Date.now()) out.push(`من ${formatWhen(r.notBefore, new Date(r.notBefore).getHours() !== 0)}`);
  if (r.deadline) out.push(isOverdue(r) ? `فات موعده (${formatDeadline(r.deadline)})` : `آخر موعد ${formatDeadline(r.deadline)}`);
  return out;
}

export function placeBranch(p: SpecificPlace): string | undefined {
  return hoodName(p.branch) ?? branchOf(p.id);
}

/** اسم المكان مع فرعه: «هايبر بنده · حي الملك فهد» */
export function placeWithBranch(p: SpecificPlace): string {
  return dots(savedName(p.name), placeBranch(p));
}
