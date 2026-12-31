import * as Notifications from 'expo-notifications';
import * as Speech from 'expo-speech';
import { Alert, AppState, Linking, Platform, Share, Vibration } from 'react-native';
import { cityOf } from '../../../src/core/cities';
import type { LatLon } from '../../../src/core/geo';
import type { Settings } from '../../../src/core/types';

// ——— نوافذ التأكيد ———
// `Alert.alert` ما يسوي شي في نسخة المتصفح، فهناك نستخدم نوافذ المتصفح نفسه

/** تأكيد قبل حذف: «لا» يلغي، و«احذف» ينفّذ */
export function confirmDelete(title: string, message: string | undefined, onDelete: () => void) {
  if (Platform.OS === 'web') {
    if (window.confirm(message ? `${title}\n${message}` : title)) onDelete();
    return;
  }
  Alert.alert(title, message, [
    { text: 'لا', style: 'cancel' },
    { text: 'احذف', style: 'destructive', onPress: onDelete },
  ]);
}

/** رسالة بزر «تمام» بس */
export function showNotice(title: string, message: string) {
  if (Platform.OS === 'web') window.alert(`${title}\n${message}`);
  else Alert.alert(title, message);
}

// ——— الإشعارات ———

/** `expo-notifications` لـ iPhone وAndroid بس: في نسخة المتصفح ما يوصل إشعار أبد، فما نطلب إذنه ولا نوعد فيه */
export const CAN_NOTIFY = Platform.OS !== 'web';

type ActionHandler = (alertId: string, action: string) => void;

/** أزرار كل نوع تنبيه (نفس أزرار بطاقة التنبيه داخل التطبيق) */
const CATEGORIES: Record<string, { identifier: string; buttonTitle: string; foreground?: boolean }[]> = {
  pass: [
    { identifier: 'go', buttonTitle: 'اذهب', foreground: true }, { identifier: 'notHere', buttonTitle: 'لا' },
  ],
};

/**
 * والتطبيق مفتوح بطاقة التنبيه تكفي، فالإشعار ما يطلع كبانر إلا بالخلفية
 * أو لو طلبناه صراحة (زر «جرّب إشعار»). يرجع دالة إلغاء الاشتراك.
 */
export function setupNotifications(onAction: ActionHandler, onOpenNotes: () => void, isDriving: () => boolean): () => void {
  try {
    Notifications.setNotificationHandler({
      handleNotification: async (n) => {
        const show = AppState.currentState !== 'active' || n.request.content.data?.forceShow === true;
        // إشعار الموعد وأنت تسوق: يروح لمركز الإشعارات بدون بانر ولا صوت
        if (n.request.content.data?.kind === DEADLINE_KIND && isDriving()) {
          return { shouldShowBanner: false, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false };
        }
        // والتطبيق مفتوح ما يروح شيء لمركز الإشعارات، وإلا تتكدس
        return { shouldShowBanner: show, shouldShowList: show, shouldPlaySound: show, shouldSetBadge: false };
      },
    });
  } catch { /* تجاهل */ }

  void Promise.all(Object.entries(CATEGORIES).map(([id, actions]) =>
    Notifications.setNotificationCategoryAsync(id, actions.map((a) => ({
      identifier: a.identifier,
      buttonTitle: a.buttonTitle,
      options: { opensAppToForeground: !!a.foreground },
    }))))).catch(() => undefined);

  try {
    const sub = Notifications.addNotificationResponseReceivedListener((r) => {
      if (r.notification.request.content.data?.kind === DEADLINE_KIND) { onOpenNotes(); return; }
      const alertId = r.notification.request.content.data?.alertId;
      if (typeof alertId !== 'string') return;
      onAction(alertId, r.actionIdentifier === Notifications.DEFAULT_ACTION_IDENTIFIER ? 'open' : r.actionIdentifier);
    });
    return () => sub.remove();
  } catch {
    return () => undefined;
  }
}

export async function notificationPermission(): Promise<'granted' | 'denied' | 'undetermined'> {
  try {
    return (await Notifications.getPermissionsAsync()).status;
  } catch {
    return 'undetermined';
  }
}

export async function requestNotifications(): Promise<'granted' | 'denied' | 'undetermined'> {
  try {
    return (await Notifications.requestPermissionsAsync()).status;
  } catch {
    return 'undetermined';
  }
}

export interface SystemAlert {
  alertId: string;
  /** نفس المعرّف يستبدل الإشعار السابق بدل ما ينضاف تحته */
  identifier?: string;
  title: string;
  body: string;
  /** نوع التنبيه، ويحدد الأزرار */
  category: string;
  forceShow?: boolean;
}

/** الإرسال والمسح بالترتيب، عشان مسح إشعار قديم ما يلحق يمسح الجديد اللي بنفس المعرّف */
let chain: Promise<unknown> = Promise.resolve();
function serial(fn: () => Promise<unknown>): Promise<void> {
  const p = chain.then(fn, fn).then(() => undefined, () => undefined);
  chain = p;
  return p;
}

export function notify(a: SystemAlert, delaySeconds = 0): Promise<void> {
  return serial(() => Notifications.scheduleNotificationAsync({
    identifier: a.identifier ?? a.alertId,
    content: {
      title: a.title, body: a.body, categoryIdentifier: a.category, sound: true, data: { alertId: a.alertId, forceShow: !!a.forceShow },
      // المحل قدامك الحين: «تركيز القيادة» في iPhone يخفي الإشعار العادي
      interruptionLevel: 'timeSensitive',
    },
    trigger: delaySeconds > 0 ? { type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds: delaySeconds } : null,
  }));
}

export function dismissNotification(identifier: string): Promise<void> {
  return serial(() => Notifications.dismissNotificationAsync(identifier));
}

/** يمسح الإشعارات اللي تنبيهاتها انتهت (مثلًا انتهت والتطبيق بالخلفية) */
export function dismissStaleNotifications(activeAlertIds: string[]): Promise<void> {
  return serial(async () => {
    for (const n of await Notifications.getPresentedNotificationsAsync()) {
      const alertId = n.request.content.data?.alertId;
      if (typeof alertId === 'string' && alertId !== 'test' && !activeAlertIds.includes(alertId)) {
        await Notifications.dismissNotificationAsync(n.request.identifier);
      }
    }
  });
}

// ——— تنبيه قبل الموعد ———

const DEADLINE_KIND = 'deadline';

export interface DeadlineNotification {
  /** وقت الإشعار */
  at: number;
  /** الموعد و«ذكرني»، ويميّز الإشعار */
  key: string;
  title: string;
  body: string;
}

/**
 * يلغي كل إشعارات المواعيد المجدولة ويجدولها من جديد من التذاكير الحالية.
 * يغطي الإضافة والتعديل والحذف و«تم» و«انتهى» و«رجّعها» بدون منطق لكل حالة.
 * بدون أزرار، ويطلع كبانر حتى والتطبيق مفتوح لأن ما له بطاقة داخل التطبيق.
 */
export function syncDeadlineNotifications(list: DeadlineNotification[]): Promise<void> {
  return serial(async () => {
    for (const n of await Notifications.getAllScheduledNotificationsAsync()) {
      if (n.content.data?.kind === DEADLINE_KIND) await Notifications.cancelScheduledNotificationAsync(n.identifier);
    }
    for (const n of list) {
      await Notifications.scheduleNotificationAsync({
        identifier: `${DEADLINE_KIND}:${n.key}`,
        content: { title: n.title, body: n.body, sound: true, data: { kind: DEADLINE_KIND, forceShow: true } },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: n.at },
      });
    }
  });
}

// ——— الصوت ———

function speak(text: string) {
  // على iPhone الإيقاف ثم النطق على طول يضيّع الجملة أحيانًا، فما نوقف إلا لو فيه كلام شغال
  if (Platform.OS !== 'web' || window.speechSynthesis?.speaking) Speech.stop();
  Speech.speak(text, { language: 'ar-SA', rate: 1 });
}

/** زر «جرّب الصوت»: نفس صوت التنبيه، حتى لو «اقرأ التنبيه بصوت» مطفي */
export function testVoice() {
  try { speak('أسواق التميمي بعد 700 متر، تحويلة دقيقتين. حليب'); } catch { /* تجاهل */ }
}

export function announce(s: Settings, spoken: string | null) {
  // الشاشة مقفلة: الإشعار له صوته واهتزازه. والكلام ينتظر لين ينفتح التطبيق، فيطلع عن محل فات
  if (Platform.OS !== 'web' && AppState.currentState !== 'active') return;
  try {
    if (s.sound) Vibration.vibrate([0, 180, 80, 180]);
    if (s.speak && spoken) speak(spoken);
  } catch { /* تجاهل */ }
}

// ——— «اذهب» ———

/**
 * نسخة المتصفح في الجوال تفتح الرابط بنفس التبويب: `Linking.openURL` يفتح تبويب جديد، وiPhone يحوّله
 * لتطبيق Google Maps ويخلي التبويب فاضي، فلما ترجع لـ Safari تلقى صفحة بيضاء والتطبيق في تبويب ثاني.
 * بنفس التبويب: لو التطبيق موجود ينفتح وصفحتنا تبقى، ولو مو موجود تنفتح الخرائط والرجوع يرجّعك.
 * في الكمبيوتر تبويب جديد عشان ما تطلع من التطبيق.
 */
function openWebUrl(url: string) {
  try {
    const ua = navigator.userAgent;
    const phone = /iPhone|iPad|iPod|Android/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
    if (phone) { window.location.assign(url); return; }
  } catch { /* تجاهل */ }
  Linking.openURL(url).catch(() => undefined);
}

/** زر «اذهب» في الإشعار يوصل والتطبيق توه ينفتح، والآيفون يرفض يفتح تطبيق ثاني لين يصير قدامك */
function whenActive(fn: () => void) {
  if (AppState.currentState === 'active') { fn(); return; }
  const sub = AppState.addEventListener('change', (st) => {
    if (st !== 'active') return;
    sub.remove();
    fn();
  });
}

/** يفتح خرائط Google على المكان ويبدأ الملاحة (تطبيق Google Maps لو موجود، وإلا المتصفح) */
export function openInGoogleMaps(p: LatLon) {
  const url = `https://www.google.com/maps/dir/?api=1&destination=${p.lat.toFixed(6)},${p.lon.toFixed(6)}&travelmode=driving`;
  if (Platform.OS === 'web') { openWebUrl(url); return; }
  whenActive(() => { Linking.openURL(url).catch(() => undefined); });
}

/** يفتح رابط مشوار كامل بنقاط توقفه (`googleMapsUrl` في `src/core/tripPlan.ts`) */
export function openRoute(url: string) {
  if (Platform.OS === 'web') { openWebUrl(url); return; }
  Linking.openURL(url).catch(() => undefined);
}

/** ينسخ الرابط في المتصفح، وفي Expo Go يفتح قائمة المشاركة (فيها «نسخ»). `false` = المتصفح رفض */
export async function copyLink(url: string): Promise<boolean> {
  try {
    if (Platform.OS === 'web') await navigator.clipboard.writeText(url);
    else await Share.share({ message: url });
    return true;
  } catch {
    return false;
  }
}

/**
 * يفتح صفحة مكان محفوظ (وين خلّصت الغرض) في خرائط Google، بدون ملاحة.
 * نبحث باسم المحل وحيّه ومدينته حول موقعه («صيدلية أجر وعافية الصفراء بريدة»)، لأن الإحداثيات لحالها تفتح نقطة مو المحل،
 * والاسم لحاله ممكن يفتح فرع ثاني. المدينة من الإحداثيات (`cityOf`) لأن أماكن TomTom فيها الحي بس.
 * الدقيق ١٠٠٪ يجي مع رقم المكان من Google Places.
 */
export function openPlaceInGoogleMaps(p: LatLon & { name: string; original?: string; branch?: string }) {
  const ll = `${p.lat.toFixed(6)},${p.lon.toFixed(6)}`;
  // العنوان المعروض فيه النوع قبل الاسم («صيدلية · كنوز»)، والبحث يبي الاسم بس، ومعه الفرع يضيّق الفروع
  const name = p.original ?? p.name.split(' · ').pop()?.trim() ?? '';
  const city = cityOf(p);
  const q = encodeURIComponent([name, p.branch, city !== p.branch ? city : undefined].filter(Boolean).join(' '));
  const web = name
    ? `https://www.google.com/maps/search/${q}/@${ll},17z`
    : `https://www.google.com/maps/search/?api=1&query=${ll}`;
  if (Platform.OS === 'web') { openWebUrl(web); return; }
  if (!name) {
    Linking.openURL(web).catch(() => undefined);
    return;
  }
  // تطبيق Google Maps يدوّر بالاسم حول الموقع؛ لو مو مثبّت نفتح المتصفح
  Linking.openURL(`comgooglemaps://?q=${q}&center=${ll}&zoom=17`)
    .catch(() => Linking.openURL(web))
    .catch(() => undefined);
}
