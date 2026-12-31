import { View } from 'react-native';
import { C } from './theme';

/**
 * «اللفّة»، شعار التطبيق: شارع نازل يلف حول النقطة. مرسوم بمربعات وحلقات مثل `Icon` (بدون مكتبة رسم)، وبنفس أرقام `scripts/make-icons.mjs`
 * على شبكة ٥١٢. الشارع ما له نهاية فوق ولا تحت، فيمتد بطول المكان.
 */
const ROAD_X = 168, STOP_X = 262, LOOP = 128, BEND = 64, WIDE = 72, STOP = 50;
const BEND_X = ROAD_X + BEND;
const BEND_Y = Math.sqrt((LOOP + BEND) ** 2 - (STOP_X - BEND_X) ** 2);
/** ميل الخط اللي يلتقي عليه القوس الكبير والصغير، وزيادة بسيطة عشان ما يبان بينهم خط رفيع */
const TILT = (Math.atan2(STOP_X - BEND_X, BEND_Y) * 180) / Math.PI + 1;
/** من طرف الشارع لطرف اللفّة */
const LEFT = ROAD_X - WIDE / 2, RIGHT = STOP_X + LOOP + WIDE / 2;

/** جزء من حلقة: `cut` المربع اللي يبان منها بنصف قطرها (يسار، فوق، عرض، طول)، و`turn` لفّته حول مركزها */
function Arc({ x, y, r, w, turn, cut: [l, t, cw, ch], color }: { x: number; y: number; r: number; w: number; turn: number; cut: [number, number, number, number]; color: string }) {
  const R = r + w / 2;
  return (
    <View style={{ position: 'absolute', left: x - R, top: y - R, width: 2 * R, height: 2 * R, transform: [{ rotate: `${turn}deg` }] }}>
      <View style={{ position: 'absolute', left: l * R, top: t * R, width: cw * R, height: ch * R, overflow: 'hidden' }}>
        <View style={{ position: 'absolute', left: -l * R, top: -t * R, width: 2 * R, height: 2 * R, borderRadius: R, borderWidth: w, borderColor: color }} />
      </View>
    </View>
  );
}

/** يعبّي مكانه (`width` في `height`)، ووسط اللفّة عند `mid` من فوق. `join`: ينصب تحت في لوحة بنفس لونه، بزوايا ناعمة لونها `join` */
export function Road({ width, height, scale: s, mid = height / 2, color = C.on, join }: { width: number; height: number; scale: number; mid?: number; color?: string; join?: string }) {
  const X = (x: number) => width / 2 + (x - (LEFT + RIGHT) / 2) * s;
  const w = WIDE * s;
  const top = mid - BEND_Y * s, end = mid + BEND_Y * s;
  const bend = { x: X(BEND_X), r: BEND * s, w, color };
  const loop = { x: X(STOP_X), y: mid, r: LOOP * s, w, color, cut: [1, 0, 1, 2] as [number, number, number, number] };
  const line = (from: number, to: number) => <View style={{ position: 'absolute', left: X(LEFT), top: from, width: w, height: Math.max(0, to - from), backgroundColor: color }} />;
  const soft = Math.max(0, Math.min(26, height - end));
  /** زاوية ناعمة برا الشارع، وتحته ٢ نقطة عشان ما يبان بينهم خط */
  const corner = (right: boolean) => (
    <View style={{ position: 'absolute', left: right ? X(LEFT) + w - 2 : X(LEFT) - soft, top: height - soft, width: soft + 2, height: soft, backgroundColor: color }}>
      <View style={{ width: soft, height: soft, marginLeft: right ? 2 : 0, backgroundColor: join, [right ? 'borderBottomLeftRadius' : 'borderBottomRightRadius']: soft }} />
    </View>
  );
  return (
    <View style={{ position: 'absolute', left: 0, top: 0, width, height, overflow: 'hidden', pointerEvents: 'none' }} aria-hidden>
      {line(0, top + 1)}
      <Arc {...bend} y={top} turn={0} cut={[0, 1, 1, 1]} />
      <Arc {...bend} y={top} turn={-TILT} cut={[0, 1, 1, 1]} />
      <Arc {...loop} turn={-TILT} />
      <Arc {...loop} turn={TILT} />
      <Arc {...bend} y={end} turn={TILT} cut={[0, 0, 1, 1]} />
      <Arc {...bend} y={end} turn={0} cut={[0, 0, 1, 1]} />
      {line(end - 1, height)}
      {join && corner(false)}
      {join && corner(true)}
      <View style={{ position: 'absolute', left: X(STOP_X - STOP), top: mid - STOP * s, width: 2 * STOP * s, height: 2 * STOP * s, borderRadius: STOP * s, backgroundColor: C.sand }} />
    </View>
  );
}

/** الشعار بمربعه، مثل أيقونة التطبيق */
export function Logo({ size }: { size: number }) {
  return (
    <View style={{ width: size, height: size, borderRadius: size * 0.22, backgroundColor: C.brandFill, overflow: 'hidden' }}>
      <Road width={size + (LEFT + RIGHT - 512) * (size / 512)} height={size} scale={size / 512} />
    </View>
  );
}
