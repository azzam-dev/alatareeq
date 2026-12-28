/** نت ضعيف يعلّق الطلب بدون رد ولا خطأ، واللي ينتظره يوقف معه (تحميل المحلات كامل). بعدها نعتبره فشل ونحاول من جديد */
const TIMEOUT_MS = 15_000;

/** `fetch` بمهلة تشمل قراءة الرد: المؤقت ما نلغيه، وإلغاء طلب خلص ما يسوي شي */
export function fetchWithin(url: string, init: RequestInit = {}, ms = TIMEOUT_MS): Promise<Response> {
  const ctrl = new AbortController();
  setTimeout(() => ctrl.abort(), ms);
  return fetch(url, { ...init, signal: ctrl.signal });
}
