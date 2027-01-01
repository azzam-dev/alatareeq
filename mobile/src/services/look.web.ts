/** نفس المفتاح في `state/store.ts`، ومثله السكربت الصغير في `public/index.html` */
const KEY = 'alatareeq:v1';

/** AsyncStorage في المتصفح هو localStorage، فنقراه على طول قبل أول رسمة */
export function savedDark(): boolean {
  try { return JSON.parse(localStorage.getItem(KEY) ?? '{}').dark === true; } catch { return false; }
}

/** اللي برا شاشاتنا: خلفية الصفحة (تبان لما تسحب في Safari)، وشريط المتصفح. الفاتح بدون ولا شي، مثل ما كان */
export function applyLook(dark: boolean, bg: string): void {
  try {
    const root = document.documentElement.style;
    root.backgroundColor = dark ? bg : '';
    root.colorScheme = dark ? 'dark' : '';
    let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]:not(#opening-tint)');
    if (!dark) { meta?.remove(); return; }
    if (!meta) {
      meta = document.createElement('meta');
      meta.name = 'theme-color';
      document.head.appendChild(meta);
    }
    meta.content = bg;
  } catch { /* تجاهل */ }
}
