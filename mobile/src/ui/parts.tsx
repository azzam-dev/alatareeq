import { Children, useRef, useState, type ReactNode } from 'react';
import { Modal, Pressable, Switch, View, type StyleProp, type TextStyle } from 'react-native';
import { useBack } from '../services/back';
import { Icon, type IconName } from './Icon';
import { spot, type Spot } from './tourSpots';
import { Text } from './Text';
import { C, ROW, S, sheet } from './theme';

type BtnKind = 'normal' | 'primary' | 'danger' | 'ghost';

/** ضغطتين ورا بعض: الثانية كانت تجاوب عن السؤال اللي طلع مكان الأول قبل ما يقراه */
const CALM_MS = 400;
/** `key`: السؤال الظاهر. كل زر في بطاقة سؤال يمر على اللي يرجع من هنا */
export function useCalm(key: string): (press: () => void) => () => void {
  const last = useRef({ key: '\0', at: 0 });
  if (last.current.key !== key) last.current = { key, at: Date.now() };
  return (press) => () => {
    const passed = Date.now() - last.current.at;
    if (passed >= 0 && passed < CALM_MS) return;
    last.current.at = Date.now();
    press();
  };
}

export function Btn({ title, onPress, kind = 'normal', disabled, locked, flex }: {
  title: string; onPress: () => void; kind?: BtnKind; disabled?: boolean; flex?: boolean;
  /** باقي عليه خطوة: لونه هادي وكلامه واضح، وضغطته توصل لـ`onPress` عشان يقول له وش الناقص. `disabled` ما يرد أبد */
  locked?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [styles.btn, locked ? styles.locked : styles[kind], flex && { flex: 1 }, (pressed || disabled) && { opacity: disabled ? C.off : 0.75 }]}
    >
      <Text style={[styles.btnText, (kind === 'primary' || kind === 'danger') && { color: C.on }, locked && { color: C.brand }]}>{title}</Text>
    </Pressable>
  );
}

/** تأكيد قبل حذف داخل التطبيق: نافذة المتصفح نفسها أزرارها بالإنجليزي في Safari */
export function ConfirmBox({ title, note, action, onConfirm, onCancel }: {
  title: string; note?: string; action: string; onConfirm: () => void; onCancel: () => void;
}) {
  useBack(onCancel);
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onCancel}>
      <View style={styles.backdrop}>
        <View style={styles.box} accessibilityRole="alert" accessibilityViewIsModal>
          <Text style={[S.h2, { textAlign: 'center', fontSize: 18 }]}>{title}</Text>
          {note && <Text style={[S.sub, { textAlign: 'center' }]}>{note}</Text>}
          <View style={[S.row, { marginTop: 8 }]}>
            <Btn title={action} kind="danger" onPress={onConfirm} flex />
            <Btn title="لا" onPress={onCancel} flex />
          </View>
        </View>
      </View>
    </Modal>
  );
}

/** زر كلام بس، للشي الثانوي جنب سطره */
export function LinkBtn({ title, onPress }: { title: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} hitSlop={10} style={({ pressed }) => pressed && { opacity: 0.6 }}>
      <Text style={[S.sub, { color: C.brand, fontWeight: '700' }]}>{title}</Text>
    </Pressable>
  );
}

/** الحذف كلام أحمر هادي مو زر أحمر كبير: ما يستخدمه إلا نادر، وله تأكيد */
export function DangerLink({ title, onPress }: { title: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} hitSlop={8} style={({ pressed }) => [{ alignSelf: 'center', padding: 8 }, pressed && { opacity: 0.6 }]}>
      <Text style={{ color: C.bad, fontSize: 15, fontWeight: '700', writingDirection: 'rtl' }}>{title}</Text>
    </Pressable>
  );
}

export function Chip({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: on }} onPress={onPress} style={[styles.chip, on && styles.chipOn]}>
      <Text style={[styles.chipText, on && { color: C.brand, fontWeight: '700' }]}>{label}</Text>
    </Pressable>
  );
}

export function Chips({ children }: { children: ReactNode }) {
  return <View style={styles.chips}>{children}</View>;
}

/** `spots`: أزرار تأشر عليها الجولة */
export function Seg<T extends string>({ options, value, onChange, spots }: { options: [T, string][]; value: T; onChange: (v: T) => void; spots?: Record<T, Spot> }) {
  return (
    <View style={styles.seg}>
      {options.map(([id, label]) => (
        <Pressable key={id} ref={spots && spot(spots[id])} accessibilityRole="button" accessibilityState={{ selected: value === id }} onPress={() => onChange(id)}
          style={[styles.segItem, value === id && styles.segOn]}>
          <Text style={[styles.chipText, value === id && { color: C.ink, fontWeight: '700' }]}>{label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

/** «؟» صغير يفتح شرح. الكلام اللي ما يحتاجه المستخدم كل مرة يكون خلفه */
export function HelpDot({ open, onPress, label }: { open: boolean; onPress: () => void; label: string }) {
  return (
    <Pressable
      accessibilityRole="button" accessibilityLabel={`شرح ${label}`} accessibilityState={{ expanded: open }}
      onPress={onPress} hitSlop={12} style={styles.help}
    >
      <Text style={[styles.helpText, open && { color: C.brand }]}>؟</Text>
    </Pressable>
  );
}

/** عنوان وجنبه «؟»، والشرح يطلع تحته */
export function HelpTitle({ title, help, style }: { title: string; help: string; style?: StyleProp<TextStyle> }) {
  const [open, setOpen] = useState(false);
  return (
    <View style={{ gap: 4 }}>
      <View style={[S.row, { gap: 8 }]}>
        <Text style={style ?? S.h2}>{title}</Text>
        <HelpDot open={open} onPress={() => setOpen(!open)} label={title} />
      </View>
      {open && <Text style={S.sub}>{help}</Text>}
    </View>
  );
}

/** زر دائري برمز في رأس الشاشة */
export function IconBtn({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={8} style={styles.iconBtn}>
      <Icon name={icon} />
    </Pressable>
  );
}

/** رأس الشاشة: العنوان يمين، والإعدادات يسار أو سهم رجوع قبل العنوان */
export function ScreenHeader({ title, tabs, sub, help, extra, onSettings, onBack, onMap }: {
  title: string; sub?: ReactNode;
  /** «مذكرتي | العائلة» مكان العنوان */
  tabs?: ReactNode; help?: string; onSettings?: () => void; onBack?: () => void;
  /** أزرار الشاشة نفسها فوق يسار، قبل الخريطة والإعدادات (الحذف في «تمت») */
  extra?: ReactNode;
  /** مؤقت للاختبار: «الخريطة الحية» */
  onMap?: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <View style={{ gap: 4 }}>
      <View style={[S.row, { justifyContent: 'space-between' }]}>
        <View style={[S.row, { gap: 6, flexShrink: 1 }, onBack && { marginRight: -8 }]}>
          {onBack && (
            <IconBtn icon="back" label="رجوع" onPress={onBack} />
          )}
          {tabs ?? <Text style={S.h1}>{title}</Text>}
          {help && <HelpDot open={open} onPress={() => setOpen(!open)} label={title} />}
        </View>
        <View style={[S.row, { gap: 4, marginLeft: -8 }]}>
          {extra}
          {onMap && <IconBtn icon="pin" label="الخريطة" onPress={onMap} />}
          {onSettings && <IconBtn icon="sliders" label="الإعدادات" onPress={onSettings} />}
        </View>
      </View>
      {sub}
      {open && help && <Text style={S.sub}>{help}</Text>}
    </View>
  );
}

export function SectionHead({ title, count }: { title: string; count?: number }) {
  return (
    <View style={[S.row, { justifyContent: 'space-between', marginTop: 6 }]}>
      <Text style={S.h2}>{title}</Text>
      {count !== undefined && <Text style={S.sub}>{count}</Text>}
    </View>
  );
}

/** نسخة المتصفح تلوّن دائرة المفتاح أخضر من عندها، وهالخاصية للويب بس */
const WEB_SWITCH = { activeThumbColor: C.on } as object;

/** صفوف بينها خط، على الورقة نفسها بدون صندوق */
export function Rows({ children }: { children: ReactNode }) {
  return (
    <View style={S.list}>
      {Children.toArray(children).map((c, i) => (
        <View key={i} style={[{ paddingVertical: 13, gap: 10 }, i > 0 && { borderTopWidth: 1, borderTopColor: C.line }]}>{c}</View>
      ))}
    </View>
  );
}

/** سطور الإعدادات في صندوق، وبينها خط */
export function Panel({ children }: { children: ReactNode }) {
  return (
    <View style={styles.panel}>
      {Children.toArray(children).map((c, i) => <View key={i} style={[styles.panelRow, i > 0 && { borderTopWidth: 1, borderTopColor: C.line }]}>{c}</View>)}
    </View>
  );
}

/** سطر في `Panel` يفتح صفحة. `value`: اللي عليه الحين. `fresh`: فيه جديد ما شافه */
export function NavRow({ title, sub, value, fresh, onPress }: { title: string; sub?: string; value?: string; fresh?: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.nav, pressed && { opacity: 0.6 }]}>
      <View style={{ flex: 1 }}>
        <Text style={S.text}>{title}</Text>
        {sub && <Text style={S.sub}>{sub}</Text>}
      </View>
      {value && <Text style={[S.sub, fresh && { color: C.brand, fontWeight: '700' }]}>{value}</Text>}
      <View style={{ transform: [{ rotate: '90deg' }] }}><Icon name="down" size={18} color={C.sub} /></View>
    </Pressable>
  );
}

export function ToggleRow({ label, hint, value, color, onChange }: { label: string; hint?: string; color?: string; value: boolean; onChange: (v: boolean) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <View style={{ gap: 4 }}>
      <View style={[S.row, { justifyContent: 'space-between' }]}>
        <View style={[S.row, { flex: 1, gap: 8 }]}>
          <Text style={[S.text, { flexShrink: 1 }, color !== undefined && { color, fontWeight: '700' }]}>{label}</Text>
          {hint && <HelpDot open={open} onPress={() => setOpen(!open)} label={label} />}
        </View>
        <Switch value={value} onValueChange={onChange} trackColor={{ true: C.brandFill, false: C.line }} {...WEB_SWITCH} />
      </View>
      {open && hint && <Text style={S.sub}>{hint}</Text>}
    </View>
  );
}

/** شي ما يحتاجه كل مرة: سطر واحد ينفتح بضغطة */
export function Fold({ title, start = false, children }: { title: string; start?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(start);
  return (
    <View style={{ gap: 10 }}>
      <Pressable
        accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} hitSlop={8}
        style={[S.row, { justifyContent: 'space-between' }]}
      >
        <Text style={S.text}>{title}</Text>
        <Text style={[S.sub, { color: C.brand, fontWeight: '700' }]}>{open ? 'إخفاء' : 'عرض'}</Text>
      </Pressable>
      {open && children}
    </View>
  );
}

/** سطر يفتح شاشة ثانية */
export function OpenRow({ title, say = 'افتح', onPress }: { title: string; say?: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} hitSlop={8} style={({ pressed }) => [S.row, { justifyContent: 'space-between' }, pressed && { opacity: 0.6 }]}>
      <Text style={S.text}>{title}</Text>
      <Text style={[S.sub, { color: C.brand, fontWeight: '700' }]}>{say}</Text>
    </Pressable>
  );
}

export function Stepper({ label, hint, show, onMinus, onPlus }: { label: string; hint?: string; show: string; onMinus: () => void; onPlus: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <View style={{ gap: 4 }}>
      <View style={[S.row, { justifyContent: 'space-between' }]}>
        <View style={[S.row, { flex: 1, gap: 8 }]}>
          <Text style={[S.text, { flexShrink: 1 }]}>{label}</Text>
          {hint && <HelpDot open={open} onPress={() => setOpen(!open)} label={label} />}
        </View>
        <View style={styles.stepper}>
          <Pressable accessibilityRole="button" accessibilityLabel={`زِد ${label}`} onPress={onPlus} style={styles.step}><Text style={styles.stepText}>+</Text></Pressable>
          <Text style={[S.text, { minWidth: 58, textAlign: 'center', fontWeight: '600' }]}>{show}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel={`نقّص ${label}`} onPress={onMinus} style={styles.step}><Text style={styles.stepText}>−</Text></Pressable>
        </View>
      </View>
      {open && hint && <Text style={S.sub}>{hint}</Text>}
    </View>
  );
}

const styles = sheet(() => ({
  btn: { minHeight: 48, borderRadius: 10, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center' },
  normal: { borderWidth: 1.5, borderColor: C.line },
  primary: { backgroundColor: C.brandFill },
  danger: { backgroundColor: C.badFill },
  ghost: { backgroundColor: 'transparent' },
  locked: { backgroundColor: C.brandSoft },
  btnText: { fontSize: 16, fontWeight: '600', color: C.ink },
  backdrop: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28, backgroundColor: C.shadeBox },
  box: { width: '100%', maxWidth: 340, padding: 20, gap: 6, borderRadius: 14, backgroundColor: C.card },
  chips: { flexDirection: ROW, flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8, borderWidth: 1, borderColor: C.line, backgroundColor: C.card },
  chipOn: { borderColor: C.brand, backgroundColor: C.brandSoft },
  chipText: { fontSize: 14, color: C.sub, writingDirection: 'rtl' },
  seg: { flexDirection: ROW, backgroundColor: C.soft, borderRadius: 10, padding: 3, gap: 3 },
  segItem: { flex: 1, paddingVertical: 9, alignItems: 'center', borderRadius: 8 },
  segOn: { backgroundColor: C.segOn },
  /** زرين والرقم بينهم قطعة وحدة */
  stepper: { flexDirection: ROW, alignItems: 'center', borderWidth: 1.5, borderColor: C.line, borderRadius: 10 },
  step: { width: 42, height: 40, alignItems: 'center', justifyContent: 'center' },
  stepText: { fontSize: 22, color: C.brand, lineHeight: 28 },
  panel: { paddingHorizontal: 16, borderRadius: 14, borderWidth: 1, borderColor: C.line, backgroundColor: C.card },
  panelRow: { minHeight: 56, paddingVertical: 8, justifyContent: 'center' },
  nav: { flexDirection: ROW, alignItems: 'center', gap: 10, minHeight: 40 },
  help: { width: 22, height: 22, alignItems: 'center', justifyContent: 'center' },
  helpText: { fontSize: 16, fontWeight: '600', color: C.mute, lineHeight: 22 },
  iconBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
}));
