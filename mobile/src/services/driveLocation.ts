import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { AppState, Platform } from 'react-native';
import { LocationPowerWatch, type LocationPower } from '../../../src/core/locationPower';
import type { Sample } from '../../../src/core/motion';

/**
 * موقعك وأنت تسوق في تطبيق الجوال. على iPhone يكمل والشاشة مقفلة أو خرائط Google قدامك: يكفي إنك فتحت التطبيق (صلاحية «أثناء
 * الاستخدام»، والآيفون يبيّن علامة الموقع فوق). «دائمًا» اختيار يخليه يرجع يشتغل لحاله لو الجوال قفل التطبيق.
 * نسخة المتصفح ما تقدر، وموقعها من `engine.startWebGps`. وفي Expo Go يرجع للي قبل: والتطبيق مفتوح بس.
 */
const TASK = 'alatareeq-drive';
const ios = Platform.OS === 'ios';

export const LOCKED_ALERTS = ios;

const OPTIONS: Record<LocationPower, Location.LocationTaskOptions> = {
  drive: { accuracy: Location.Accuracy.High, distanceInterval: 10 },
  parked: { accuracy: Location.Accuracy.Balanced, distanceInterval: 50 },
};

const sampleOf = ({ coords: c, timestamp }: Location.LocationObject): Sample => ({
  lat: c.latitude, lon: c.longitude, t: timestamp, speed: c.speed, heading: c.heading, accuracy: c.accuracy,
});

let listener: ((s: Sample) => void) | null = null;
const watch = new LocationPowerWatch();
let applied: LocationPower | null = null;

/** التشغيل والإيقاف بالترتيب: إيقاف قديم يتأخر كان يوقف التشغيل اللي بعده */
let chain: Promise<unknown> = Promise.resolve();
function serial(fn: () => Promise<unknown>): Promise<unknown> {
  const p = chain.then(fn);
  chain = p.catch(() => undefined);
  return p;
}

/** تغيير الدقة ما يوقف المتابعة: الآيفون ما يسمح تبدأ من الخلفية، بس يسمح تتغير */
function apply(power: LocationPower): Promise<unknown> {
  applied = power;
  return serial(async () => {
    if (!listener) return;
    await Location.startLocationUpdatesAsync(TASK, {
      ...OPTIONS[power],
      activityType: Location.ActivityType.AutomotiveNavigation,
      // بدونه الآيفون يوقف المتابعة لحاله لو وقفت، وما ترجع
      pausesUpdatesAutomatically: false,
      showsBackgroundLocationIndicator: true,
    });
  });
}

function setPower(power: LocationPower) {
  const next = AppState.currentState === 'active' ? 'drive' : power;
  if (listener && applied !== next) apply(next).catch(() => { applied = null; });
}

if (ios) {
  // لازم أول ما يتحمل الملف: الآيفون ممكن يشغّل التطبيق بالخلفية بدون شاشة
  TaskManager.defineTask<{ locations?: Location.LocationObject[] }>(TASK, async ({ data }) => {
    for (const l of data?.locations ?? []) {
      const s = sampleOf(l);
      // الموقع التقريبي وهو واقف يقفز مئة متر، والمحرك يحسبها سواقة. يكفي نعرف منه إنه مشى
      const exact = applied === 'drive';
      setPower(watch.fix(s));
      if (exact) listener?.(s);
    }
  });
  AppState.addEventListener('change', (st) => {
    if (st !== 'active') return;
    watch.reset(Date.now());
    setPower('drive');
  });
}

/** المحرك يناديها كل شوي: واقف ما يجيه موقع، فما فيه غيرها يقول «واقف من زمان» */
export function driveTick() {
  if (ios && listener) setPower(watch.tick(Date.now()));
}

export async function watchDrive(onFix: (s: Sample) => void): Promise<{ remove(): void }> {
  if (ios) {
    listener = onFix;
    watch.reset(Date.now());
    try {
      await apply('drive');
      return {
        remove() {
          if (listener !== onFix) return;
          listener = null;
          applied = null;
          serial(async () => { if (!listener) await Location.stopLocationUpdatesAsync(TASK); }).catch(() => undefined);
        },
      };
    } catch {
      // Expo Go ما فيه متابعة بالخلفية
      if (listener === onFix) listener = null;
      applied = null;
    }
  }
  return Location.watchPositionAsync(OPTIONS.drive, (l) => onFix(sampleOf(l)));
}

export type AlwaysState = 'granted' | 'denied' | 'ask' | null;

/** صلاحية «دائمًا»: اختيار من الإعدادات، والتنبيه يشتغل بدونها. `null` = ما تنطبق (متصفح، أو الموقع نفسه ما انسمح) */
export async function alwaysAllowed(): Promise<AlwaysState> {
  if (!ios) return null;
  try {
    if ((await Location.getForegroundPermissionsAsync()).status !== 'granted') return null;
    const p = await Location.getBackgroundPermissionsAsync();
    return p.status === 'granted' ? 'granted' : p.canAskAgain ? 'ask' : 'denied';
  } catch {
    return null;
  }
}

export async function askAlways(): Promise<void> {
  try { await Location.requestBackgroundPermissionsAsync(); } catch { /* تجاهل */ }
}
