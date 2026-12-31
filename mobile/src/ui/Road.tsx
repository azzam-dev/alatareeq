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
/** طول الشارع بعد القوس: أطول من أي شاشة، والزايد ينقص */
const FAR = 2000;

/** جزء من حلقة: `cut` المربع اللي يبان منها بنصف قطرها (يسار، فوق، عرض، طول)، و`turn` لفّته حول مركزها */
function Arc({ x, r, turn, cut: [l, t, cw, ch], color }: { x: number; r: number; turn: number; cut: [number, number, number, number]; color: string }) {
  const R = r + WIDE / 2;
  return (
    <View style={{ position: 'absolute', left: x - R, top: -R, width: 2 * R, height: 2 * R, transform: [{ rotate: `${turn}deg` }] }}>
      <View style={{ position: 'absolute', left: l * R, top: t * R, width: cw * R, height: ch * R, overflow: 'hidden' }}>
        <View style={{ position: 'absolute', left: -l * R, top: -t * R, width: 2 * R, height: 2 * R, borderRadius: R, borderWidth: WIDE, borderColor: color }} />
      </View>
    </View>
  );
}

/**
 * يعبّي مكانه (`width` في `height`)، ووسط اللفّة عند `mid` من فوق. `join`: ينصب تحت في لوحة بنفس لونه بزوايا ناعمة، ويكمل تحتها هالقد.
 * القياسات كلها أرقام صحيحة على الشبكة، والتكبير والكسور بـ`transform` بس: المتصفح يقرّب مكان كل مربع لأقرب بكسل، فلو ضربناها بالمقاس
 * طلعت نتوءات عند الوصلات.
 */
export function Road({ width, height, scale: s, mid = height / 2, color = C.on, join }: { width: number; height: number; scale: number; mid?: number; color?: string; join?: number }) {
  const cx = (LEFT + RIGHT) / 2;
  const down = (y: number) => ({ position: 'absolute' as const, left: 0, top: 0, width: 0, height: 0, transform: [{ translateY: y }] });
  const line = { position: 'absolute' as const, left: LEFT - cx, width: WIDE, height: FAR, backgroundColor: color };
  const bend = { x: BEND_X - cx, r: BEND, color };
  const loop = { x: STOP_X - cx, r: LOOP, color, cut: [1, 0, 1, 2] as [number, number, number, number] };
  const foot = (height - mid) / s;
  const soft = Math.round(Math.max(0, Math.min(26 / s, foot - BEND_Y)));
  /** زاوية ناعمة برا الشارع: ربع حلقة داخلها فاضي، وتدخل تحت الشارع وتحت اللوحة عشان ما يبان بينهم خط */
  const corner = (right: boolean) => (
    <View style={{ position: 'absolute', left: right ? LEFT + WIDE - 2 - cx : LEFT - soft - cx, top: -soft, width: soft + 2, height: soft + 8, overflow: 'hidden' }}>
      <View style={{ position: 'absolute', left: (right ? soft + 2 : 0) - 2 * soft, top: -2 * soft, width: 4 * soft, height: 4 * soft, borderRadius: 2 * soft, borderWidth: soft, borderColor: color }} />
    </View>
  );
  return (
    <View style={{ position: 'absolute', left: 0, top: 0, width, height: height + (join ?? 0), overflow: 'hidden', pointerEvents: 'none' }} aria-hidden>
      <View style={{ position: 'absolute', left: 0, top: 0, width: 0, height: 0, transform: [{ translateX: width / 2 }, { translateY: mid }, { scale: s }] }}>
        <View style={down(-BEND_Y)}>
          <View style={[line, { top: 1 - FAR }]} />
          <Arc {...bend} turn={0} cut={[0, 1, 1, 1]} />
          <Arc {...bend} turn={-TILT} cut={[0, 1, 1, 1]} />
        </View>
        <Arc {...loop} turn={-TILT} />
        <Arc {...loop} turn={TILT} />
        <View style={down(BEND_Y)}>
          <Arc {...bend} turn={TILT} cut={[0, 0, 1, 1]} />
          <Arc {...bend} turn={0} cut={[0, 0, 1, 1]} />
          <View style={[line, { top: -1 }]} />
        </View>
        {join && soft > 0 && <View style={down(foot)}>{corner(false)}{corner(true)}</View>}
        <View style={{ position: 'absolute', left: STOP_X - STOP - cx, top: -STOP, width: 2 * STOP, height: 2 * STOP, borderRadius: STOP, backgroundColor: C.sand }} />
      </View>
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
