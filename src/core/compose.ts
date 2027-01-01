import { BRAND_BY_ID, CATEGORY_BY_ID } from './lexicon';
import { placeKind } from './placeKind';
import { readableName } from './readableName';
import type { Place, Reminder, Settings, SuppressReason, Target } from './types';

export function formatDistance(m: number): string {
  // 975 م وفوق تتقرب لـ1000، فتنقال «1 كم»
  if (m < 975) return `${Math.max(50, Math.round(m / 50) * 50)} م`;
  return `${(m / 1000).toFixed(m < 10_000 ? 1 : 0).replace(/\.0$/, '')} كم`;
}

export function formatDetour(sec: number): string {
  if (sec < 45) return '+أقل من دقيقة';
  return `+${Math.round(sec / 60)} د`;
}

export function formatMinutes(sec: number): string {
  const m = Math.round(sec / 60);
  if (m < 1) return 'أقل من دقيقة';
  if (m === 1) return 'دقيقة';
  if (m === 2) return 'دقيقتين';
  if (m <= 10) return `${m} دقائق`;
  return `${m} دقيقة`;
}

export function itemsText(rs: Reminder[], max = 3): string {
  const titles = rs.map((r) => r.title || 'تذكير');
  if (titles.length <= max) return titles.join('، ');
  const rest = titles.length - max;
  return `${titles.slice(0, max).join('، ')} و${rest === 1 ? 'واحد' : rest} غيرها`;
}

export function targetLabel(t: Target | null): string {
  if (!t) return 'بدون مكان';
  switch (t.kind) {
    case 'category':
      if (t.categories.length === 1) return CATEGORY_BY_ID[t.categories[0]].anyLabel;
      return `أي ${t.categories.map((c) => CATEGORY_BY_ID[c].label).join(' أو ')}`;
    case 'brand': return t.brandId.startsWith('name:') ? t.label : `أي فرع ${BRAND_BY_ID[t.brandId]?.label ?? t.label}`;
    case 'place': return t.place.name;
  }
}

/** عنوان مشوار بدون غرض («أمر المغسلة»): «مغسلة»، وتحته «أي مغسلة» */
export function errandTitle(t: Target | null): string {
  if (t?.kind === 'category' && t.categories.length === 1) return CATEGORY_BY_ID[t.categories[0]].label;
  if (t?.kind === 'brand') return BRAND_BY_ID[t.brandId]?.label ?? t.label;
  return targetLabel(t);
}

/** اسم المكان اللي ينعرض: المقروء منه (`readableName.ts`). محل اختاره المستخدم بنفسه يبقى باسمه، ولو كتب اسمه فالاسم اللي كتبه */
function shownName(place: Place): string | undefined {
  if (place.id.startsWith('sp:')) return place.name || undefined;
  return readableName(place.name) ?? place.brands.find((b) => b.startsWith('name:'))?.slice(5);
}

/** اسم المكان للعرض، مع نوعه قبله لو الاسم ما يدل عليه: «سوبرماركت · الرماية». ولو اسمه بلغة ما تنقرا فنوعه بس: «بقالة» */
export function placeTitle(place: Place, sep = ' · '): string {
  const name = shownName(place);
  const kind = placeKind(name === place.name ? place : { ...place, name: name ?? '' });
  if (!name) return kind?.label ?? 'مكان';
  return !kind || kind.named ? name : `${kind.label}${sep}${name}`;
}

/** متر أو كيلو للنطق */
export function spokenDistance(m: number): string {
  return m < 975 ? `${Math.max(50, Math.round(m / 50) * 50)} متر` : `${(m / 1000).toFixed(1).replace(/\.0$/, '')} كيلو`;
}

/** `at`: اسم المحل اللي يخص السبب («نبهناك عند…») */
export function reasonText(reason: SuppressReason, d: { detourSeconds?: number; angle?: number; settings: Settings; notBefore?: number; at?: string }): string {
  const s = d.settings;
  switch (reason) {
    case 'detour': return `التحويلة ${formatDetour(d.detourSeconds ?? 0).slice(1)} أكبر من حدك (${s.maxDetourMin} د)`;
    case 'behind': return `المكان مو قدامك (زاوية ${Math.round(d.angle ?? 0)}° والحد ${s.aheadAngleDeg}°)`;
    case 'late': return 'قريب مرّة، ما فيه وقت كافي تتصرف بأمان';
    case 'notified': return d.at ? `نبهناك عن نفس الأغراض عند ${d.at}، ننتظر تتجاوزه` : 'نبهناك عن نفس الأغراض في هالمشوار';
    case 'passedTwice': return 'نبهناك مرتين عن نفس الأغراض، نسكت عنها بهالمشوار';
    case 'refused': return 'رفضت أكثر من محل لنفس الأغراض، نريّحك شوي ثم ننبهك';
    case 'turn': return 'الباقي من التنبيهات لأغراض ما نبهناك عنها للحين';
    case 'snoozed': return 'أجّلته لين ينتهي هالمشوار';
    case 'budget': return `وصلنا الحد الأقصى (${s.maxAlertsPerTrip} تنبيهات) في هالمشوار`;
    case 'cooldown': return 'بعد تنبيه قريب، نعطيك وقت قبل اللي بعده';
    case 'quiet': return `ساعات الهدوء (${s.quietStart}–${s.quietEnd})`;
    case 'notBefore': return `التذكير يبدأ ${d.notBefore ? new Date(d.notBefore).toLocaleDateString('ar-SA-u-nu-latn-ca-gregory', { weekday: 'long', day: 'numeric', month: 'short' }) : 'لاحقًا'}`;
  }
}

export function whyAlertText(d: { angle: number; detourSeconds: number; approximate: boolean; settings: Settings; alertNo: number }): string {
  const s = d.settings;
  const detour = d.detourSeconds < 45 ? 'أقل من دقيقة' : formatMinutes(d.detourSeconds);
  return [
    `قدامك على طريقك (زاوية ${Math.round(d.angle)}°)`,
    `التحويلة ${detour}${d.approximate ? ' (تقديري)' : ''}، وحدك ${s.maxDetourMin} د`,
    `التنبيه ${d.alertNo} من ${s.maxAlertsPerTrip} في هالمشوار`,
  ].join(' · ');
}

/**
 * تنبيه الجوال وأنت تسوق، مختصر (قرار صاحب المشروع ٢٤ ديسمبر ٢٠٢٦): المحل والمسافة وأغراضك بس. التأخير يطلع لو دقيقة أو أكثر،
 * والبراند باسمه اللي أكده المستخدم («دانكن دونتس»، مو «مقهى · Dunkin' - دانكن»).
 */
export function driveAlert(place: Place, distance: number, detourSeconds: number, rs: Reminder[]): { title: string; sub: string; spoken: string } {
  const brands = new Set(rs.map((r) => (r.target?.kind === 'brand' ? r.target.label : null)));
  const [brand] = brands;
  const named = brands.size === 1 ? brand : null;
  const slow = detourSeconds >= 45;
  const dist = spokenDistance(distance);
  return {
    title: named ?? placeTitle(place),
    sub: [itemsText(rs), ...(slow ? [formatDetour(detourSeconds)] : [])].join(' · '),
    spoken: `${named ?? placeTitle(place, ' ')} بعد ${dist}${slow ? `، تحويلة ${formatMinutes(detourSeconds)}` : ''}. ${itemsText(rs, 2)}`,
  };
}

/** نص مختصر للنطق أثناء القيادة */
export function spokenAlert(place: Place, distance: number, detourSeconds: number, rs: Reminder[]): string {
  const dist = spokenDistance(distance);
  const detour = detourSeconds < 45 ? 'تحويلة بسيطة' : `تحويلة ${formatMinutes(detourSeconds)}`;
  return `${placeTitle(place, ' ')} بعد ${dist}، ${detour}. عندك: ${itemsText(rs, 2)}`;
}
