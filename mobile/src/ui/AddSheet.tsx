import { useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, View } from 'react-native';
import { targetLabel } from '../../../src/core/compose';
import { joinItems } from '../../../src/core/items';
import { parseReminder } from '../../../src/core/parser';
import { categoriesFor, toReminderInputs, type ReminderInput } from '../../../src/core/reminderInput';
import type { Reminder, Target } from '../../../src/core/types';
import { useVoiceInput, voiceSupported } from '../services/voiceInput';
import { store, uid } from '../state/store';
import { BrandAsk, useBrandCheck } from './BrandAsk';
import { Btn, HelpTitle } from './parts';
import type { Draft } from './ReminderEditor';
import { EXAMPLES } from './samples';
import { Text, TextInput } from './Text';
import { C, S } from './theme';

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
  onNeedPlace: (d: Draft) => void;
}) {
  const [text, setText] = useState('');
  const { check, ask, reset } = useBrandCheck();
  /** نص جديد (كتابة أو صوت) يلغي سؤال البراند اللي قبله */
  const edit = (v: string) => { setText(v); setWaiting(null); setMaybe(null); reset(); };
  const voice = useVoiceInput(edit);
  /** جملة فيها براند، تنتظر «نعم» أو «لا» */
  const [waiting, setWaiting] = useState<{ raw: string; inputs: ReminderInput[] } | null>(null);
  /** «بروست الصفا» بدون «من»: نسأله «اسم محل ولا غرض؟» قبل ما ندوّر، عشان الغرض العادي ما يصرف طلب */
  const [maybe, setMaybe] = useState<ReminderInput | null>(null);

  const submit = () => {
    const raw = text.trim();
    // سألناه «تقصد كذا؟» وننتظر جوابه (Enter مرة ثانية ما يعيد السؤال)
    if (!raw || waiting) return;
    voice.cancel();
    // كل غرض تذكير مستقل: اللي له محل ينحفظ، وأول واحد بدون محل يفتح المحرر
    const inputs = toReminderInputs(parseReminder(raw), raw, store.get().learned);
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

  /** «إيه، اسم محل»: ندوّر عليه، ولو قال «لا» على النتيجة يرجع لمحل الغرض */
  const findStore = () => {
    if (!maybe?.maybeStore || !waiting) return;
    const name = maybe.maybeStore;
    setWaiting({
      ...waiting,
      inputs: waiting.inputs.map((i) => (i === maybe ? { ...i, title: name, needsPlace: false, otherwise: i.target } : i)),
    });
    setMaybe(null);
    void ask(name, { city: maybe.city, item: maybe.target?.kind === 'category' ? maybe.target.categories : [] });
  };

  const yes = (target: Target) => {
    if (waiting) add(waiting.raw, waiting.inputs.map((i) => (i.otherwise === undefined ? i : { ...i, target })));
  };

  const no = () => {
    if (!waiting || !check) return;
    const { raw, inputs } = waiting;
    const [first] = inputs;
    onNeedPlace({
      title: joinItems(inputs.map((i) => i.title).filter(Boolean)), raw, deadline: first.deadline, priority: first.priority,
      // غرض واحد نعرف فئته («برجر» ← مطعم): تطلع مختارة، ويقدر يصلح الاسم
      target: (inputs.length === 1 && first.otherwise) || null, brandText: check.text, notice: OTHER_PLACE,
    });
  };

  const add = (raw: string, inputs: ReminderInput[]) => {
    const now = Date.now();
    const saved: Reminder[] = inputs.filter((i) => !i.needsPlace).map((i) => ({
      id: uid(), status: 'active', createdAt: now, raw, trigger: 'pass',
      title: i.title || targetLabel(i.target), target: i.target, deadline: i.deadline, priority: i.priority,
    }));
    saved.forEach(store.addReminder);
    if (saved.length) onAdded(saved, inputs.some((i) => i.learned));
    const missing = inputs.find((i) => i.needsPlace);
    if (missing) {
      onNeedPlace({
        title: missing.title, target: null, deadline: missing.deadline, priority: missing.priority, raw, notice: NEEDS_PLACE,
      });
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
                <Btn title="إيه، دوّر عليه" kind="primary" onPress={findStore} flex />
                <Btn title="لا، غرض" onPress={() => add(waiting.raw, waiting.inputs)} flex />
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

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(43,39,53,0.35)' },
  sheet: {
    backgroundColor: C.bg, borderTopLeftRadius: 22, borderTopRightRadius: 22,
    paddingHorizontal: 16, paddingTop: 10, paddingBottom: 28, gap: 12,
  },
  handle: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: C.line, marginBottom: 4 },
});
