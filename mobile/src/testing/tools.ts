import AsyncStorage from '@react-native-async-storage/async-storage';
import type * as On from './tools.on';

/**
 * النسخة الأساسية (`main` والآب ستور): بدون أي أداة اختبار ولا تسجيل مشاوير. نسخة التجربة فيها `tools.on.ts` بداله، و`metro.config.js` يبدّلهم
 * وقت البناء، فملفات الاختبار ما تدخل الأساسية أبد. طلب صاحب المشروع (٣١ ديسمبر ٢٠٢٦): «أي شي test أو تسجيل مشاوير ما يكون بالـmain».
 */
export const TEST_TOOLS: boolean = false;

const nothing = () => undefined;

export const tripLog: typeof On.tripLog = {
  active: false,
  start: nothing, point: nothing, tiles: nothing, request: nothing, place: nothing, cand: nothing, alert: nothing, response: nothing,
  event: nothing, clear: nothing, finish: nothing,
};

export const testDrive: typeof On.testDrive = () => null;

// مشاوير انسجلت من نسخة قديمة فيها التسجيل: ما أحد يقراها هنا، فما تبقى في الجوال
for (const k of ['on', 'current', 'pending', 'history']) AsyncStorage.removeItem(`alatareeq:triplog:${k}`).catch(nothing);
