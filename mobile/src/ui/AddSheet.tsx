import { useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, View } from 'react-native';
import { errandTitle, targetLabel } from '../../../src/core/compose';
import { joinItems } from '../../../src/core/items';
import { categoriesFor, readReminders, type ReminderInput } from '../../../src/core/reminderInput';
import type { Reminder, Target } from '../../../src/core/types';
import { useBack } from '../services/back';
import { useVoiceInput, voiceSupported } from '../services/voiceInput';
import { store, uid } from '../state/store';
import { BrandAsk, useBrandCheck } from './BrandAsk';
import { Btn, HelpTitle } from './parts';
import type { Draft } from './ReminderEditor';
import { EXAMPLES } from './samples';
import { Text, TextInput } from './Text';
import { C, S, sheet } from './theme';

/** `brandText`: قال «لا» على هالاسم، فيطلع في المحرر يصلحه */
type Asked = ReminderInput & { brandText?: string };

const OTHER_PLACE = 'اكتب اسم المحل بشكل ثاني، أو اختر نوعه من «فئة».';
export const NEEDS_PLACE = 'عالطريق للأغراض والمشاوير اللي لها محل. اختر وين تبي أذكرك.';

/**
 * نافذة الإضافة من زر + تحت. لو فهمنا الغرض ومكانه نحفظ مباشرة،
 * وإلا نفتح المحرر يختار فيه المستخدم وين («أتصل على أبوي» ما ينحفظ بدون محل).
 * لو فيها اسم محل («دونات من دنكن») نسأله «تقصد: دانكن دونتس؟» أول، و«لا» تفتح المحرر. ولو ممكن يكون اسم محل («بروست الصفا») نسأله قبلها.
 */
export function AddSheet({ onClose, onAdded, onNeedPlace }: {
  onClose: () => void;
  /** `learned`: فيها غرض محله من تفضيل المستخدم */
  onAdded: (rs: Reminder[], learned: boolean) => void;
  /** كل واحد يفتح المحرر بعد اللي قبله */
  onNeedPlace: (list: Draft[]) => void;
}) {
  useBack(onClose);
  const [text, setText] = useState('');
  const { check, ask, reset } = useBrandCheck();
  /** نص جديد (كتابة أو صوت) يلغي سؤال البراند اللي قبله */
  const edit = (v: string) => { setText(v); setWaiting(null); setMaybe(null); reset(); };
  const voice = useVoiceInput(edit);
  /** جملة فيها براند، تنتظر «نعم» أو «لا» */
  const [waiting, setWaiting] = useState<{ raw: string; inputs: Asked[] } | null>(null);
  /** «بروست الصفا» بدون «من»: نسأله «اسم محل ولا غرض؟» قبل ما ندوّر، عشان الغرض العادي ما يصرف طلب */
  const [maybe, setMaybe] = useState<Asked | null>(null);

  const submit = () => {
    const raw = text.trim();
    // سألناه «تقصد كذا؟» وننتظر جوابه (Enter مرة ثانية ما يعيد السؤال)
    if (!raw || waiting) return;
    voice.cancel();
    // كل غرض تذكير مستقل: اللي له محل ينحفظ، واللي بدون محل يفتح المحرر
    next(raw, readReminders(raw, store.get().learned));
  };

  /** نسأل عن محل محل («حليب من بنده وبنادول من النهدي» سؤالين)، ولما تخلص الأسئلة نحفظ */
  const next = (raw: string, inputs: Asked[]) => {
    reset();
    setMaybe(null);
    const named = inputs.find((i) => i.otherwise !== undefined);
    if (named?.target?.kind === 'brand') {
      setWaiting({ raw, inputs });
      void ask(named.target.label, { city: named.city, item: categoriesFor(named.title) });
      return;
    }
    const shop = inputs.find((i) => i.maybeStore);
    if (shop) {
      setWaiting({ raw, inputs });
      setMaybe(shop);
      return;
    }
    add(raw, inputs);
  };

  /** «نعم، اسم محل»: ندوّر عليه، ولو قال «لا» على النتيجة يرجع لمحل الغرض */
  const findStore = () => {
    if (!maybe?.maybeStore || !waiting) return;
    const name = maybe.maybeStore;
    // «خبز وحليب من صيدلية ليمون»: كلها من نفس المحل، والسؤال مرة
    setWaiting({
      ...waiting,
      inputs: waiting.inputs.map((i) => (i.maybeStore === name
        ? { ...i, target: { kind: 'brand', brandId: `name:${name}`, label: name }, needsPlace: false, otherwise: i.target, maybeStore: undefined } : i)),
    });
    setMaybe(null);
    void ask(name, { city: maybe.city, item: maybe.target?.kind === 'category' ? maybe.target.categories : [] });
  };

  /** الأغراض اللي سألنا عن محلها الحين (كلها بنفس المحل) */
  const asked = (inputs: Asked[]) => {
    const first = inputs.find((i) => i.otherwise !== undefined);
    return (i: Asked) => i.otherwise !== undefined && !!first && targetLabel(i.target) === targetLabel(first.target);
  };

  const yes = (target: Target) => {
    if (!waiting) return;
    const mine = asked(waiting.inputs);
    next(waiting.raw, waiting.inputs.map((i) => (mine(i) ? { ...i, target, otherwise: undefined } : i)));
  };

  const no = () => {
    if (!waiting || !check) return;
    const { raw, inputs } = waiting;
    const mine = asked(inputs);
    const no = inputs.filter(mine);
    const [first] = no;
    const refused: Asked = {
      ...first, title: joinItems(no.map((i) => i.title).filter(Boolean)), needsPlace: true, otherwise: undefined, maybeStore: undefined,
      // غرض واحد نعرف فئته («برجر» ← مطعم): تطلع مختارة، ويقدر يصلح الاسم
      target: (no.length === 1 && first.otherwise) || null, brandText: check.text,
    };
    // الباقي من الجملة يكمل: «لا» على محل ما تضيّع أغراض غيره
    next(raw, inputs.flatMap((i) => (i === first ? [refused] : mine(i) ? [] : [i])));
  };

  const add = (raw: string, inputs: Asked[]) => {
    const now = Date.now();
    const saved: Reminder[] = inputs.filter((i) => !i.needsPlace).map((i) => ({
      id: uid(), status: 'active', createdAt: now, raw, trigger: 'pass',
      title: i.title || errandTitle(i.target), target: i.target, deadline: i.deadline, priority: i.priority,
    }));
    saved.forEach(store.addReminder);
    if (saved.length) onAdded(saved, inputs.some((i) => i.learned));
    const missing = inputs.filter((i) => i.needsPlace);
    if (missing.length) {
      onNeedPlace(missing.map((i) => ({
        title: i.title, target: i.target, deadline: i.deadline, priority: i.priority, raw, brandText: i.brandText,
        notice: i.brandText ? OTHER_PLACE : NEEDS_PLACE,
      })));
    }
  };

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="إغلاق" />
        <View style={styles.sheet}>
          <View style={styles.handle} />
          <HelpTitle title="وش تبي تتذكر؟" help={voiceSupported
            ? 'اضغط «قلها» وتكلم، ولما يطلع كلامك صح اضغط «أضف». أو اضغط على الخانة واكتبها.'
            : 'اكتبها زي ما تقولها، أو اضغط المايك في لوحة المفاتيح وقلها بصوتك.'} />
          <TextInput
            autoFocus={!voiceSupported} style={S.input} value={text} onChangeText={(v) => { voice.cancel(); edit(v); }} onSubmitEditing={submit}
            returnKeyType="send" placeholder={voice.listening ? 'أسمعك…' : EXAMPLES[0]} placeholderTextColor={C.sub}
          />
          {waiting && maybe ? (
            <View style={S.card}>
              <Text style={S.h2}>«{maybe.maybeStore}» اسم محل؟</Text>
              <View style={S.row}>
                <Btn title="نعم" kind="primary" onPress={findStore} flex />
                <Btn title="لا" onPress={() => next(waiting.raw, waiting.inputs.map((i) => (i.maybeStore === maybe.maybeStore ? { ...i, maybeStore: undefined } : i)))} flex />
              </View>
            </View>
          ) : waiting && check
            ? <BrandAsk check={check} onYes={yes} onNo={no} onRetry={() => void ask(check.text)} />
            : voice.listening ? <Btn title="⏹ خلصت" kind="primary" onPress={voice.finish} /> : (
              <View style={S.row}>
                {voiceSupported && <Btn title={text.trim() ? '🎤 قلها من جديد' : '🎤 قلها'} kind={text.trim() ? 'normal' : 'primary'} onPress={voice.start} flex />}
                <Btn title="أضف" kind={voiceSupported && !text.trim() ? 'normal' : 'primary'} onPress={submit} disabled={!text.trim()} flex />
              </View>
            )}
          {voice.error && <Text style={S.note}>{voice.error}</Text>}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = sheet(() => ({
  backdrop: { flex: 1, backgroundColor: C.shade },
  sheet: {
    backgroundColor: C.sheet, borderTopLeftRadius: 22, borderTopRightRadius: 22,
    paddingHorizontal: 16, paddingTop: 10, paddingBottom: 28, gap: 12,
  },
  handle: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: C.line, marginBottom: 4 },
}));
