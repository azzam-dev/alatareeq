import { C, isDark } from './theme';

/**
 * الوضع الداكن لصفحات الخرائط (`*MapHtml.ts`): تنسيق ينضاف في آخر كل صفحة، وفي الفاتح ما ينضاف شي. الخريطة نفسها صور فاتحة من OpenStreetMap،
 * فنقلبها بفلتر ونرجّع ألوانها (الحديقة تبقى خضراء والماء أزرق)، والعلامات فوقها ما يمسها الفلتر.
 */
export function mapDarkCss(more = ''): string {
  if (!isDark()) return '';
  return `
  :root { color-scheme: dark; }
  body, #map, .leaflet-container { background: ${C.bg}; }
  body { color: ${C.ink}; }
  .leaflet-tile-pane { filter: invert(1) hue-rotate(180deg) saturate(.5) contrast(.9) brightness(1.2); opacity: .92; }
  .leaflet-popup-content-wrapper, .leaflet-popup-tip, .leaflet-tooltip { background: ${C.card}; color: ${C.ink}; border-color: ${C.line}; }
  .leaflet-container .leaflet-control-attribution { background: rgba(29,26,31,.85); color: ${C.sub}; }
  .leaflet-container .leaflet-control-attribution a { color: ${C.brand}; }
  ${more}`;
}

/** لون حول الخريطة لين تفتح، عشان ما تومض بيضاء. الفاتح مثل ما كان */
export const mapBack = () => (isDark() ? { backgroundColor: C.bg } : null);
