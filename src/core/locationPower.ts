import { distanceM } from './geo';
import type { Sample } from './motion';

/** `drive`: GPS كامل وأنت تسوق. `parked`: موقع تقريبي يكفي نعرف إنك مشيت، عشان ما ياكل البطارية */
export type LocationPower = 'drive' | 'parked';

/** واقف كذا: يهدا */
export const PARK_AFTER_MS = 5 * 60_000;
/** أسرع من كذا (م/ث) فهو يسوق */
const MOVING_MS = 3;
/** ابتعد عن مكان وقوفه كذا، بعد ما نشيل خطأ الموقع */
const LEAVE_M = 60;

/**
 * التطبيق بالخلفية يتابع الموقع وأنت واقف في البيت أو الدوام، فلازم يهدا. نقيس من مكان الوقوف مو من آخر موقع: الموقع يرقص وهو
 * واقف، والزحمة تمشي شوي شوي.
 */
export class LocationPowerWatch {
  private anchor: Sample | null = null;
  private movedAt = 0;
  power: LocationPower = 'drive';

  fix(s: Sample): LocationPower {
    const a = this.anchor;
    const left = !a || distanceM(a, s) - (a.accuracy ?? 0) - (s.accuracy ?? 0) > LEAVE_M;
    if (left || (s.speed ?? 0) >= MOVING_MS) {
      this.anchor = s;
      this.movedAt = s.t;
      this.power = 'drive';
    }
    return this.tick(s.t);
  }

  /** واقف تمامًا ما يجي موقع جديد أصلًا، فالمؤقت يسأل */
  tick(now: number): LocationPower {
    if (this.anchor && now - this.movedAt >= PARK_AFTER_MS) this.power = 'parked';
    return this.power;
  }

  /** فتح التطبيق أو بدأ يراقب من جديد: نبدأ العد */
  reset(now: number) {
    this.anchor = null;
    this.movedAt = now;
    this.power = 'drive';
  }
}
