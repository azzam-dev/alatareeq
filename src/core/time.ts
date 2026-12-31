import { stems, type Tok } from './normalize';

export interface TimeMatch {
  date: Date;
  /** المستخدم حدد ساعة، مو بس يوم */
  hasClock: boolean;
  /** سُبقت بـ «قبل» */
  deadline: boolean;
  consumed: number[];
}

const NUM_WORDS: Record<string, number> = {
  واحده: 1, وحده: 1, واحد: 1, ثنتين: 2, اثنين: 2, ثنين: 2, ثلاث: 3, ثلاثه: 3, اربع: 4, اربعه: 4,
  خمس: 5, خمسه: 5, ست: 6, سته: 6, سبع: 7, سبعه: 7, ثمان: 8, ثمانيه: 8, ثمنيه: 8, تسع: 9, تسعه: 9,
  عشر: 10, عشره: 10, احدعش: 11, حدعش: 11, احدعشر: 11, اثنعش: 12, اطناش: 12, ثنعش: 12, اثنعشر: 12,
};

type Period = 'am' | 'noon' | 'pm' | 'night';
const PERIODS: Record<string, [Period, number]> = {
  // الكلمة: [الفترة، الساعة الافتراضية لو ما فيه ساعة]
  صبح: ['am', 8], صباحا: ['am', 8], صباح: ['am', 8], فجر: ['am', 5], ضحي: ['am', 10], ص: ['am', 8],
  ظهر: ['noon', 12], ظهرا: ['noon', 12],
  عصر: ['pm', 16], عصرا: ['pm', 16], مغرب: ['pm', 18], مسا: ['pm', 19], مساء: ['pm', 19], مساءا: ['pm', 19],
  عشا: ['pm', 20], عشاء: ['pm', 20], م: ['pm', 19], am: ['am', 8], pm: ['pm', 19],
  ليل: ['night', 21], بالليل: ['night', 21], ليله: ['night', 21],
};

const WEEKDAYS: Record<string, number> = {
  احد: 0, اثنين: 1, اتنين: 1, ثنين: 1, ثلاثاء: 2, ثلاثا: 2, ثلوث: 2, اربعاء: 3, اربعا: 3, ربوع: 3,
  خميس: 4, جمعه: 5, سبت: 6,
};

/** صلوات وفترات بعدها «بعد»: «بعد المغرب» وقت مفتوح، مو الساعة ٦ بالضبط */
const AFTER = new Set(['الفجر', 'الظهر', 'العصر', 'المغرب', 'العشا', 'العشاء']);
/** «الخميس الجاي» */
const NEXT = new Set(['الجاي', 'الجايه', 'القادم', 'القادمه', 'المقبل', 'المقبله']);
const MONTHS: Record<string, number> = {
  يناير: 0, فبراير: 1, مارس: 2, ابريل: 3, مايو: 4, يونيو: 5, يوليو: 6, اغسطس: 7, سبتمبر: 8, اكتوبر: 9, نوفمبر: 10, ديسمبر: 11,
};
/** «1/2 كيلو» كمية مو تاريخ */
const UNITS = new Set(['كيلو', 'لتر', 'كيس', 'كرتون', 'حبه', 'علبه', 'درزن', 'متر']);
const HALVES: Record<string, number> = { ونص: 30, وربع: 15, وثلث: 20 };

const REL_UNITS: Record<string, { min: number; needsNum: boolean }> = {
  ساعه: { min: 60, needsNum: false }, ساعات: { min: 60, needsNum: true }, ساعتين: { min: 120, needsNum: false },
  دقيقه: { min: 1, needsNum: true }, دقايق: { min: 1, needsNum: true }, دقائق: { min: 1, needsNum: true },
  دقيقتين: { min: 2, needsNum: false }, يوم: { min: 1440, needsNum: false }, يومين: { min: 2880, needsNum: false },
  ايام: { min: 1440, needsNum: true }, اسبوع: { min: 10080, needsNum: false },
};

function lookup<T>(table: Record<string, T>, norm: string): T | undefined {
  for (const s of stems(norm)) if (Object.hasOwn(table, s)) return table[s];
  return undefined;
}

function parseNum(norm: string): number | undefined {
  if (/^\d{1,3}$/.test(norm)) return Number(norm);
  return Object.hasOwn(NUM_WORDS, norm) ? NUM_WORDS[norm] : undefined;
}

export function parseTime(toks: Tok[], now: Date): TimeMatch | null {
  const consumed = new Set<number>();
  let dayOffset: number | null = null;
  let weekday: number | null = null;
  let hour: number | null = null;
  let minute = 0;
  let period: Period | null = null;
  let periodDefault: number | null = null;
  let relMin: number | null = null;
  /** يوم في الشهر: «يوم 5»، «5/1»، «١٥ يناير» */
  let dated: { d: number; m?: number; y?: number } | null = null;
  let open = false;
  let deadline = false;
  let firstIdx = -1;

  const mark = (...idx: number[]) => {
    for (const i of idx) {
      consumed.add(i);
      if (firstIdx < 0 || i < firstIdx) firstIdx = i;
    }
  };
  const n = (i: number) => toks[i]?.norm ?? '';

  for (let i = 0; i < toks.length; i++) {
    if (consumed.has(i)) continue;
    const t = n(i);

    // أيام نسبية
    if (['بكره', 'بكرا', 'غدا', 'باكر', 'بكرى'].includes(t)) {
      if (n(i - 1) === 'بعد') { dayOffset = 2; mark(i - 1, i); } else { dayOffset = 1; mark(i); }
      continue;
    }
    if (t === 'اليوم') { dayOffset = 0; mark(i); continue; }
    if (t === 'الليله') { dayOffset = dayOffset ?? 0; period = 'night'; periodDefault = 21; mark(i); continue; }

    // «يوم 5»، «5/1»، «١٥ يناير»
    const dm = t.match(/^(\d{1,2})\/(\d{1,2})$/);
    if (dm && !UNITS.has(n(i + 1)) && Number(dm[2]) >= 1 && Number(dm[2]) <= 12 && dayOk(Number(dm[1]), Number(dm[2]) - 1)) {
      dated = { d: Number(dm[1]), m: Number(dm[2]) - 1 };
      mark(i);
      if (n(i - 1) === 'يوم') mark(i - 1);
      continue;
    }
    // «1/1/2030»، «2030-01-01»، «١ يناير ٢٠٣٠». تاريخ فات ما ينحسب موعد
    const named = /^20\d\d$/.test(n(i + 2)) && /^\d{1,2}$/.test(t) && Object.hasOwn(MONTHS, n(i + 1)) ? `${t}/${MONTHS[n(i + 1)] + 1}/${n(i + 2)}` : t;
    const full = named.replace(/^(\d{4})-(\d{1,2})-(\d{1,2})$/, '$3-$2-$1').match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
    if (full && Number(full[2]) >= 1 && Number(full[2]) <= 12 && dayOk(Number(full[1]), Number(full[2]) - 1)) {
      const day = new Date(Number(full[3]), Number(full[2]) - 1, Number(full[1]));
      if (day.getTime() >= new Date(now).setHours(0, 0, 0, 0)) {
        dated = { d: day.getDate(), m: day.getMonth(), y: day.getFullYear() };
        mark(...range(i, named === t ? i : i + 2));
        if (n(i - 1) === 'يوم') mark(i - 1);
        continue;
      }
    }
    if (/^\d{1,2}$/.test(t) && dayOk(Number(t), MONTHS[n(i + 1)]) && (Object.hasOwn(MONTHS, n(i + 1)) || n(i - 1) === 'يوم')) {
      dated = { d: Number(t), m: MONTHS[n(i + 1)] };
      mark(i, ...(Object.hasOwn(MONTHS, n(i + 1)) ? [i + 1] : []), ...(n(i - 1) === 'يوم' ? [i - 1] : []));
      continue;
    }
    if (t === 'الشهر' && NEXT.has(n(i + 1))) { const last = new Date(now.getFullYear(), now.getMonth() + 2, 0); dated = { d: last.getDate(), m: last.getMonth() }; mark(i, i + 1); continue; }
    if (['الويكند', 'هالاسبوع'].includes(t) || (t === 'الاسبوع' && ['نهايه', 'اخر', 'خلال', 'هذا'].includes(n(i - 1)))) {
      // نهاية الأسبوع الجمعة، وفيها اليوم نفسه
      if (now.getDay() >= 5) dayOffset = 0; else weekday = 5;
      mark(i, ...(t === 'الاسبوع' ? [i - 1] : []));
      continue;
    }
    if (t === 'الشهر' && ['اول', 'بدايه', 'نص', 'منتصف'].includes(n(i - 1))) { dated = { d: ['اول', 'بدايه'].includes(n(i - 1)) ? 1 : 15 }; mark(i - 1, i); continue; }
    if (t === 'الشهر' && ['نهايه', 'اخر'].includes(n(i - 1))) { dated = { d: new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate() }; mark(i - 1, i); continue; }
    if (t === 'الاسبوع' && NEXT.has(n(i + 1))) { dayOffset = 7; mark(i, i + 1); continue; }
    if (NEXT.has(t) && consumed.has(i - 1)) { mark(i); continue; }

    // «بعد المغرب»، «بعد صلاة العشاء»
    if (t === 'بعد') {
      const k = n(i + 1) === 'صلاه' ? i + 2 : i + 1;
      if (AFTER.has(n(k))) { open = true; mark(...range(i, k)); continue; }
    }
    if (t === 'صلاه' && AFTER.has(n(i + 1))) { mark(i); continue; }

    // أيام الأسبوع
    const wd = lookup(WEEKDAYS, t);
    if (wd !== undefined && (t.startsWith('ال') || n(i - 1) === 'يوم')) {
      weekday = wd;
      mark(i);
      if (n(i - 1) === 'يوم') mark(i - 1);
      continue;
    }

    // «نص الليل»، «منتصف الليل»
    if (['نص', 'نصف', 'منتصف'].includes(t) && n(i + 1) === 'الليل') {
      hour = 12; minute = 0; period = 'night';
      mark(i, i + 1);
      if (n(i - 1) === 'بعد') mark(i - 1);
      continue;
    }

    // بعد + (رقم)? + وحدة، و«خلال ساعة»
    if (t === 'بعد' || t === 'خلال') {
      let j = i + 1;
      let num: number | undefined;
      let frac = 1;
      if (n(j) === 'نص' || n(j) === 'نصف') { frac = 0.5; j++; }
      else if (n(j) === 'ربع') { frac = 0.25; j++; }
      else if (parseNum(n(j)) !== undefined) { num = parseNum(n(j)); j++; }
      const unit = Object.hasOwn(REL_UNITS, n(j)) ? REL_UNITS[n(j)] : undefined;
      if (unit && (!unit.needsNum || num !== undefined)) {
        relMin = (num ?? 1) * unit.min * frac;
        // «بعد ساعة ونص»
        if (unit.min === 60 && num === undefined && frac === 1 && Object.hasOwn(HALVES, n(j + 1))) relMin += HALVES[n(++j)];
        mark(...range(i, j));
        i = j;
        continue;
      }
    }

    // الساعة ٥ / ٥:٣٠ / ٥م
    let h: number | undefined;
    let m = 0;
    let span = [i];
    const clock = t.match(CLOCK);
    if (t === 'الساعه' || t === 'ساعه') {
      const nx = n(i + 1);
      const c2 = nx.match(CLOCK);
      if (c2) {
        h = Number(c2[1]); m = Number(c2[2] ?? 0); span = [i, i + 1];
        if (c2[3]) { period = half(c2[3]); }
      } else if (Object.hasOwn(NUM_WORDS, nx)) {
        h = NUM_WORDS[nx]; span = [i, i + 1];
      }
    } else if (clock && (clock[2] || clock[3] || lookup(PERIODS, n(i + 1)) || (Object.hasOwn(HALVES, n(i + 1)) && lookup(PERIODS, n(i + 2))) || n(i - 1) === 'قبل')) {
      h = Number(clock[1]); m = Number(clock[2] ?? 0);
      if (clock[3]) period = half(clock[3]);
    }
    if (h !== undefined && h <= 24 && m < 60) {
      let k = span[span.length - 1] + 1;
      if (Object.hasOwn(HALVES, n(k))) { m = HALVES[n(k)]; span.push(k++); }
      else if (n(k) === 'الا' && n(k + 1) === 'ربع') { h = h - 1; m = 45; span.push(k, k + 1); k += 2; }
      hour = h; minute = m;
      mark(...span);
      i = span[span.length - 1];
      continue;
    }

    // الفترة: العصر، الصبح، م ...
    const p = lookup(PERIODS, t);
    // «عشاء من هرفي»: الأكل، مو وقت
    const meal = (t === 'عشا' || t === 'عشاء' || (t.startsWith('العشا') && n(i + 1) === 'من')) && hour === null && n(i - 1) !== 'قبل' && n(i - 1) !== 'وقت';
    if (p && !meal && (t.length > 1 || hour !== null)) {
      period = p[0]; periodDefault = p[1];
      mark(i);
      if (n(i - 1) === 'في' || n(i - 1) === 'وقت') mark(i - 1);
    }
  }

  if (firstIdx < 0) return null;
  if (n(firstIdx - 1) === 'قبل') { deadline = true; mark(firstIdx - 1); }

  // «بعد بكرة قبل العصر»
  for (const i of [...consumed]) if (n(i - 1) === 'قبل') consumed.add(i - 1);

  let date: Date;
  let hasClock = true;
  if (relMin !== null) {
    date = new Date(now.getTime() + relMin * 60_000);
  } else {
    date = new Date(now);
    date.setSeconds(0, 0);
    const explicitDay = dayOffset !== null || weekday !== null || dated !== null;
    if (weekday !== null) {
      let diff = (weekday - now.getDay() + 7) % 7;
      if (diff === 0) diff = 7;
      date.setDate(date.getDate() + diff);
    } else if (dated) {
      date.setTime(nextDate(dated, now).getTime());
    } else if (dayOffset) {
      date.setDate(date.getDate() + dayOffset);
    }
    const today = dayOffset === 0;

    if (hour !== null) {
      // «اليوم الساعة ٥»: العصر لو ما فات، وإلا أقرب وقت جاي
      const afternoon = today && !period && hour <= 6 && new Date(date).setHours(hour + 12, minute) > now.getTime();
      const hr = resolveHour(hour, period, explicitDay && (!today || afternoon), now, date, minute);
      const day = new Date(date);
      date.setHours(hr.h, minute);
      if (hr.nextDay) date.setDate(date.getDate() + 1);
      if (date <= now && !explicitDay) date.setDate(date.getDate() + 1); // «الساعة ٨ الصباح» بعد الظهر = بكرة
      else if (today && (date <= now || (hr.nextDay && period !== 'night' && hr.h > 0))) {
        // «اليوم الساعة ٥ العصر» وهي فاتت: باقي اليوم، بدل موعد فايت من أول
        hasClock = false;
        date.setTime(day.setHours(9, 0));
      }
    } else if (open) {
      hasClock = false;
      date.setHours(9, 0);
    } else if (periodDefault !== null) {
      date.setHours(periodDefault, 0);
      if (!explicitDay && date <= now) date.setDate(date.getDate() + 1);
      // «الليلة» الساعة ١٠ بالليل: لين آخر اليوم
      else if (date <= now) { hasClock = false; date.setHours(9, 0); }
    } else {
      hasClock = false;
      date.setHours(9, 0);
    }
  }

  return { date, hasClock, deadline, consumed: [...consumed].sort((a, b) => a - b) };
}

function resolveHour(h: number, period: Period | null, explicitDay: boolean, now: Date, day: Date, minute: number) {
  if (h >= 13) return { h: h % 24, nextDay: false };
  switch (period) {
    case 'am': return { h: h === 12 ? 0 : h, nextDay: false };
    case 'noon': return { h: h >= 11 ? h : h + 12, nextDay: false };
    case 'pm': return { h: h === 12 ? 12 : h + 12, nextDay: false };
    case 'night':
      if (h >= 6 && h <= 11) return { h: h + 12, nextDay: false };
      // «الساعة ٢ بالليل» وحنا بعد نص الليل: اليوم نفسه
      return { h: h === 12 ? 0 : h, nextDay: !(now.getHours() < 5 && h > now.getHours()) };
  }
  if (explicitDay) {
    // بدون فترة ومع يوم: ١–٦ غالبًا عصر، ٧–١١ صباح
    if (h >= 1 && h <= 6) return { h: h + 12, nextDay: false };
    return { h: h === 12 ? 12 : h, nextDay: false };
  }
  // بدون يوم وبدون فترة: أقرب وقت قادم
  const options = h === 12 ? [12, 24] : [h, h + 12, h + 24];
  for (const o of options) {
    const d = new Date(day);
    d.setHours(o % 24, minute, 0, 0);
    if (o >= 24) d.setDate(d.getDate() + 1);
    if (d > now) return { h: o % 24, nextDay: o >= 24 };
  }
  return { h, nextDay: true };
}

const CLOCK = /^(\d{1,2})(?::(\d{2}))?(ص|م|am|pm)?$/;
const half = (s: string): Period => (s === 'ص' || s === 'am' ? 'am' : 'pm');
/** «٣٠/٢» مو تاريخ */
const dayOk = (d: number, m = 0) => d >= 1 && d <= new Date(2028, m + 1, 0).getDate();

/** أقرب يوم جاي بهالتاريخ. بدون شهر: هذا الشهر أو أول شهر بعده فيه هاليوم */
function nextDate({ d, m, y }: { d: number; m?: number; y?: number }, now: Date): Date {
  if (y !== undefined && m !== undefined) return new Date(y, m, d);
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  for (let k = 0; k < 13; k++) {
    const x = m === undefined ? new Date(now.getFullYear(), now.getMonth() + k, d) : new Date(now.getFullYear() + k, m, d);
    if (x >= start && x.getDate() === d) return x;
  }
  return start;
}

function range(a: number, b: number): number[] {
  const out: number[] = [];
  for (let i = a; i <= b; i++) out.push(i);
  return out;
}
