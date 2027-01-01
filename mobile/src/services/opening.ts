/**
 * حركة الدخول نفسها في `public/index.html` (تبدأ قبل ما يوصل التطبيق)، وهنا التطبيق يقول لها متى تسلّم. تطبيق الجوال ما فيه منها شي: `alatareeqOpening` مو
 * موجودة، فما يصير شي.
 */
const opening = () => (globalThis as { alatareeqOpening?: { ready: () => void; cut: () => void } }).alatareeqOpening;

/** أول شاشة انرسمت: تسلّم لها أول ما تخلص الرسمة */
export const openingReady = () => opening()?.ready();
/** تنبيه وهو يسوق: ما ينتظرها */
export const cutOpening = () => opening()?.cut();
