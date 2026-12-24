/** Google رفض (خلص حد الـ١٠٠ طلب باليوم أو المفتاح موقوف): ننتظر قبل ما نسأل مرة ثانية، ونكمل بالمحفوظ */
const PAUSE_MS = 10 * 60_000;

let until = 0;

export function pauseGoogle() {
  until = Date.now() + PAUSE_MS;
}

export function googlePaused(): boolean {
  return Date.now() < until;
}
