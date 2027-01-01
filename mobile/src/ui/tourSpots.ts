import type { View } from 'react-native';

/** الأزرار اللي تأشر عليها الجولة (`TourGuide`). كل زر يسجّل نفسه بـ`ref={spot('add')}`، والجولة تقيس مكانه وهو في شاشته */
export type Spot = 'add' | 'drive' | 'go' | 'done';

const views = new Map<Spot, View>();
const refs = new Map<Spot, (v: View | null) => void>();

/** نفس الدالة كل مرة، عشان React ما يشيل المرجع ويرجّعه مع كل رسمة */
export function spot(name: Spot): (v: View | null) => void {
  let ref = refs.get(name);
  if (!ref) refs.set(name, ref = (v) => { if (v) views.set(name, v); else views.delete(name); });
  return ref;
}

export interface Rect { x: number; y: number; w: number; h: number }

/** `null`: مو في الشاشة */
export function whereIs(name: Spot, got: (r: Rect | null) => void): void {
  const v = views.get(name);
  if (!v) { got(null); return; }
  try { v.measureInWindow((x, y, w, h) => got(w > 0 && h > 0 ? { x, y, w, h } : null)); } catch { got(null); }
}

/** الزائر يفتح الجولة وهو نازل في قائمته: نرجّع الزر قدامه. في تطبيق الجوال الجولة تفتح والشاشة من أولها */
export function bringIn(name: Spot): void {
  (views.get(name) as { scrollIntoView?: (o: object) => void } | undefined)?.scrollIntoView?.({ block: 'nearest' });
}
