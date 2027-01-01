import { useEffect, useMemo, useRef, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, View } from 'react-native';
import { rankCategories } from '../../../src/core/categoryUsage';
import { errandTitle, targetLabel } from '../../../src/core/compose';
import { placeChoices } from '../../../src/core/oneItem';
import { joinItems } from '../../../src/core/items';
import { itemKey } from '../../../src/core/learned';
import { CATEGORY_BY_ID } from '../../../src/core/lexicon';
import { categoriesFor, readReminders, type ReminderInput } from '../../../src/core/reminderInput';
import type { CategoryId, Reminder, Target } from '../../../src/core/types';
import { urgentFromText } from '../../../src/core/priority';
import { asUser } from '../services/account';
import { useBack } from '../services/back';
import { family } from '../services/family';
import { itemPlaces } from '../services/itemPlaces';
import { useVoiceInput, voiceSupported } from '../services/voiceInput';
import { store, uid } from '../state/store';
import { BrandAsk, useBrandCheck } from './BrandAsk';
import { Btn, HelpTitle, ToggleRow, useCalm } from './parts';
import type { Draft } from './ReminderEditor';
import { EXAMPLES } from './samples';
import { Text, TextInput } from './Text';
import { C, S, sheet } from './theme';

/**
 * `brandText`: قال «لا» على هالاسم، فيطلع في المحرر يصلحه. `said`: قال «اسم محل»، وهذا اللي كتبه.
 * `tried`: سألنا عنه Haiku، و`likely` الأقرب عنده لو ما هو متأكد. `refusedStore`: قال «لا» على «اسم محل؟»
 */
type Asked = ReminderInput & { brandText?: string; said?: string; tried?: true; likely?: CategoryId[]; refusedStore?: true };

const OTHER_PLACE = 'اكتب اسم المحل بشكل ثاني، أو اختر نوعه من «فئة».';
export const NEEDS_PLACE = 'عالطريق للأغراض والمشاوير اللي لها محل. اختر وين تبي أذكرك.';

/**
 * نافذة الإضافة من زر + تحت. لو فهمنا الغرض ومكانه نحفظ مباشرة،
 * وإلا نفتح المحرر يختار فيه المستخدم وين («أتصل على أبوي» ما ينحفظ بدون محل).
 * غرض ما يعرفه القاموس نسأل عنه Haiku (`services/itemPlaces.ts`)، ولو ما عرفه أو تعطل نسأل «من وين؟» بأزرار ونحفظ الجواب (`src/core/itemGuess.ts`).
 * لو فيها اسم محل («دونات من دنكن») نسأله «تقصد: دانكن دونتس؟» أول، و«لا» تفتح المحرر. ولو ممكن يكون اسم محل («بروست الصفا») نسأله قبلها.
 */
export function AddSheet({ shared, onClose, onAdded, onNeedPlace }: {
  /** ينكتب في مذكرة العائلة، ومعه «مستعجل» */
  shared?: boolean;
  onClose: () => void;
  /** `learned`: فيها غرض محله من تفضيل المستخدم */
  onAdded: (rs: Reminder[], learned: boolean) => void;
  /** كل واحد يفتح المحرر بعد اللي قبله */
  onNeedPlace: (list: Draft[]) => void;
}) {
  /** اللي عرفنا محله من جملة فيها أسئلة ينحفظ على طول، فما يضيع لو قفل أو حدّث الصفحة قبل ما يجاوب */
  const early = useRef<{ list: Reminder[]; learned: boolean }>({ list: [], learned: false });
  const close = () => { if (early.current.list.length) onAdded(early.current.list, early.current.learned); else onClose(); };
  useBack(close);
  const [text, setText] = useState('');
  const { check, ask, reset } = useBrandCheck();
  /** نص جديد (كتابة أو صوت) يلغي سؤال البراند اللي قبله */
  const edit = (v: string) => {
    // غيّر الجملة والسؤال ظاهر: نقراها من أول
    if (shared) family.remove(early.current.list.map((r) => r.id)); else for (const r of early.current.list) store.deleteReminder(r.id);
    early.current = { list: [], learned: false };
    stopLooking(); setText(v); setWaiting(null); setMaybe(null); setWhere(null); reset();
  };
  const voice = useVoiceInput(edit);
  /** جملة فيها براند، تنتظر «نعم» أو «لا» */
  const [waiting, setWaiting] = useState<{ raw: string; inputs: Asked[] } | null>(null);
  /** «بروست الصفا» بدون «من»: نسأله «اسم محل ولا غرض؟» قبل ما ندوّر، عشان الغرض العادي ما يصرف طلب */
  const [maybe, setMaybe] = useState<Asked | null>(null);
  /** غرض ما نعرفه: «من وين؟» بأزرار، والجواب ينحفظ فما نسأل عنه مرة ثانية */
  const [where, setWhere] = useState<Asked | null>(null);
  /** ننتظر Haiku: أسماء الأغراض. `look` رقم السؤال، فجواب سؤال انلغى ما يدخل */
  const [looking, setLooking] = useState<string | null>(null);
  const look = useRef(0);
  const stopLooking = () => { look.current++; setLooking(null); };
  useEffect(() => () => { look.current++; }, []);

  /** `null`: ما لمس الزر، فيشتغل لحاله لو كتب «خبز مستعجل» */
  const [flag, setFlag] = useState<boolean | null>(null);
  const urgent = shared === true && (flag ?? urgentFromText(text));

  const calm = useCalm(maybe?.maybeStore ?? looking ?? '');

  const submit = () => {
    const raw = text.trim();
    // سألناه «تقصد كذا؟» وننتظر جوابه (Enter مرة ثانية ما يعيد السؤال)
    if (!raw || waiting) return;
    voice.cancel();
    // كل غرض تذكير مستقل: اللي له محل ينحفظ، واللي بدون محل يفتح المحرر
    next(raw, readReminders(raw, store.get().learned));
  };

  /** نسأل عن محل محل («حليب من بنده وبنادول من النهدي» سؤالين)، ولما تخلص الأسئلة نحفظ */
  const next = (raw: string, all: Asked[]) => {
    reset();
    stopLooking();
    setMaybe(null);
    setWhere(null);
    all = all.map(fromHaiku);
    const known = all.filter((i) => !i.needsPlace && !i.maybeStore && i.otherwise === undefined);
    const inputs = known.length < all.length ? all.filter((i) => !known.includes(i)) : all;
    if (known.length && inputs !== all) {
      early.current = { list: [...early.current.list, ...keep(raw, known)], learned: early.current.learned || known.some((i) => i.learned) };
    }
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
    const unknown = inputs.find((i) => i.askPlace);
    const fresh = inputs.filter((i) => i.askPlace && !i.tried && itemPlaces.asks(i.title, asUser)).map((i) => i.title);
    if (fresh.length) {
      setWaiting({ raw, inputs });
      setLooking(joinItems(fresh));
      const n = look.current;
      void itemPlaces.ask(fresh, asUser).then(() => { if (n === look.current) next(raw, inputs.map((i) => tried(fromHaiku(i)))); });
      return;
    }
    if (unknown) {
      setWaiting({ raw, inputs });
      setWhere(unknown);
      return;
    }
    add(raw, inputs);
  };

  /** «نعم، اسم محل»: ندوّر عليه، ولو قال «لا» على النتيجة يرجع لمحل الغرض */
  const findStore = (from: Asked | null = maybe) => {
    const name = from?.maybeStore;
    if (!from || !name || !waiting) return;
    // «خبز وحليب من صيدلية ليمون»: كلها من نفس المحل، والسؤال مرة
    setWaiting({
      ...waiting,
      inputs: waiting.inputs.map((i) => (i.maybeStore === name || i === where
        ? { ...i, askPlace: undefined, said: name, target: { kind: 'brand', brandId: `name:${name}`, label: name }, needsPlace: false, otherwise: i.target, maybeStore: undefined } : i)),
    });
    setMaybe(null);
    setWhere(null);
    void ask(name, { city: from.city, item: from.target?.kind === 'category' ? from.target.categories : [] });
  };

  /** «كيتو» ← بقالة: ينحفظ للمرة الجاية */
  const choose = (category: CategoryId) => {
    if (!where || !waiting) return;
    const target: Target = { kind: 'category', categories: [category] };
    store.setLearned(itemKey(where.title), { item: where.title, target, at: Date.now() });
    next(waiting.raw, waiting.inputs.map((i) => (i === where ? { ...i, target, needsPlace: false, askPlace: undefined } : i)));
  };

  /** الأغراض اللي سألنا عن محلها الحين (كلها بنفس المحل) */
  const asked = (inputs: Asked[]) => {
    const first = inputs.find((i) => i.otherwise !== undefined);
    return (i: Asked) => i.otherwise !== undefined && !!first && targetLabel(i.target) === targetLabel(first.target);
  };

  const yes = (target: Target) => {
    if (!waiting) return;
    const mine = asked(waiting.inputs);
    // «دايت ون» لحالها: المرة الجاية ما نسأل «اسم محل؟»
    const { said } = waiting.inputs.find(mine) ?? {};
    if (said && target.kind === 'brand' && waiting.inputs.some((i) => mine(i) && itemKey(i.title) === itemKey(said))) {
      store.setLearned(itemKey(said), { item: said, target, at: Date.now(), named: true });
    }
    next(waiting.raw, waiting.inputs.map((i) => (mine(i) ? { ...i, target, otherwise: undefined } : i)));
  };

  const no = () => {
    if (!waiting || !check) return;
    const { raw, inputs } = waiting;
    const mine = asked(inputs);
    const no = inputs.filter(mine);
    const [first] = no;
    const refused: Asked = {
      ...first, title: joinItems(no.map((i) => i.title).filter(Boolean)), needsPlace: true, otherwise: undefined, maybeStore: undefined, askPlace: undefined,
      // غرض واحد نعرف فئته («برجر» ← مطعم): تطلع مختارة، ويقدر يصلح الاسم
      target: (no.length === 1 && first.otherwise) || null, brandText: check.text,
    };
    // الباقي من الجملة يكمل: «لا» على محل ما تضيّع أغراض غيره
    next(raw, inputs.flatMap((i) => (i === first ? [refused] : mine(i) ? [] : [i])));
  };

  const keep = (raw: string, inputs: Asked[]): Reminder[] => {
    const now = Date.now();
    const saved = inputs.map((i): Reminder => ({
      id: uid(), status: 'active', createdAt: now, raw, trigger: 'pass',
      title: i.title || errandTitle(i.target), target: i.target, deadline: i.deadline, priority: i.priority,
    }));
    if (shared) for (const r of saved) family.add({ id: r.id, title: r.title, target: r.target!, deadline: r.deadline, urgent });
    else saved.forEach(store.addReminder);
    return saved;
  };

  const add = (raw: string, inputs: Asked[]) => {
    const saved = [...early.current.list, ...keep(raw, inputs.filter((i) => !i.needsPlace))];
    if (saved.length) onAdded(saved, early.current.learned || inputs.some((i) => i.learned));
    const missing = inputs.filter((i) => i.needsPlace);
    if (missing.length) {
      onNeedPlace(missing.map((i) => ({
        title: i.title, target: i.target, deadline: i.deadline, priority: i.priority, raw, brandText: i.brandText,
        notice: i.brandText ? OTHER_PLACE : NEEDS_PLACE, ...(shared ? { shared, urgent } : {}),
      })));
    }
  };

  return (
    <Modal visible transparent animationType="slide" onRequestClose={close}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Pressable style={styles.backdrop} onPress={close} accessibilityLabel="إغلاق" />
        <View style={styles.sheet}>
          <View style={styles.handle} />
          {shared ? (
            <View style={[S.row, { justifyContent: 'space-between' }]}>
              <Text style={S.h2}>وش تبون؟</Text>
              <Text style={styles.chip}>للعائلة</Text>
            </View>
          ) : <HelpTitle title="وش تبي تتذكر؟" help={voiceSupported
            ? 'اضغط «قلها» وتكلم، ولما يطلع كلامك صح اضغط «أضف». أو اضغط على الخانة واكتبها.'
            : 'اكتبها زي ما تقولها، أو اضغط المايك في لوحة المفاتيح وقلها بصوتك.'} />}
          <TextInput
            autoFocus={!voiceSupported} style={S.input} value={text} onChangeText={(v) => { voice.cancel(); edit(v); }} onSubmitEditing={submit}
            returnKeyType="send" placeholder={voice.listening ? 'أسمعك…' : EXAMPLES[0]} placeholderTextColor={C.sub}
          />
          {shared && !waiting && <ToggleRow label="مستعجل" color={C.bad} value={urgent} onChange={setFlag} />}
          {waiting && maybe ? (
            <View style={S.card}>
              <Text style={S.h2}>«{maybe.maybeStore}» اسم محل؟</Text>
              <View style={S.row}>
                <Btn title="نعم" kind="primary" onPress={calm(() => findStore())} flex />
                <Btn title="لا" onPress={calm(() => next(waiting.raw, waiting.inputs.map((i) => (i.maybeStore === maybe.maybeStore ? { ...i, maybeStore: undefined, refusedStore: true as const, askPlace: i.needsPlace || undefined } : i))))} flex />
              </View>
            </View>
          ) : waiting && looking ? (
            <View style={S.card}>
              <Text style={S.h2}>أشوف وين ينباع «{looking}»…</Text>
              <Btn title="أختار أنا" onPress={calm(() => next(waiting.raw, waiting.inputs.map(tried)))} />
            </View>
          ) : waiting && where ? (
            <WhereAsk input={where} onPick={choose} onStore={() => findStore({ ...where, maybeStore: where.title })}
              onOther={() => next(waiting.raw, waiting.inputs.map((i) => (i === where ? { ...i, askPlace: undefined } : i)))} />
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

const tried = (i: Asked): Asked => (i.askPlace ? { ...i, tried: true } : i);

/** جواب Haiku المحفوظ في الجوال: عرف محله ← ينضاف، واسم محل ← «اسم محل؟»، ومو متأكد ← اقتراحاته أول الأزرار */
function fromHaiku(i: Asked): Asked {
  const a = i.askPlace && !i.tried ? itemPlaces.known(i.title) : null;
  if (!a) return i;
  if (a.kind === 'item') return { ...i, target: { kind: 'category', categories: a.shops }, needsPlace: false, askPlace: undefined };
  // قال «لا» قبل على «اسم محل؟»: ما نعيدها
  if (a.kind === 'store' && !i.refusedStore) return { ...i, tried: true, askPlace: undefined, maybeStore: i.title };
  return { ...i, tried: true, likely: a.shops };
}

/** غرض ما نعرفه: أربع أماكن، و«اسم محل»، و«نوع ثاني» يفتح المحرر */
function WhereAsk({ input, onPick, onStore, onOther }: { input: Asked; onPick: (c: CategoryId) => void; onStore: () => void; onOther: () => void }) {
  const choices = useMemo(() => {
    const { reminders } = store.get();
    const used = [...new Set(reminders.flatMap((r) => (r.target?.kind === 'category' ? r.target.categories : [])))];
    return placeChoices(input.title, [...(input.likely ?? []), ...rankCategories(used, reminders).slice(0, 2)]);
  }, [input.title, input.likely]);
  const calm = useCalm(input.title);
  return (
    <View style={S.card}>
      <Text style={S.h2}>«{input.title}» من وين؟</Text>
      {[choices.slice(0, 2), choices.slice(2)].map((row, k) => (
        <View key={k} style={S.row}>
          {row.map((c) => <Btn key={c} title={CATEGORY_BY_ID[c].label} onPress={calm(() => onPick(c))} flex />)}
        </View>
      ))}
      <View style={S.row}>
        <Btn title="اسم محل" kind="ghost" onPress={calm(onStore)} flex />
        <Btn title="نوع ثاني" kind="ghost" onPress={calm(onOther)} flex />
      </View>
    </View>
  );
}

const styles = sheet(() => ({
  chip: { fontSize: 13, fontWeight: '700', color: C.brand, backgroundColor: C.brandSoft, paddingHorizontal: 10, paddingVertical: 3, borderRadius: 7, overflow: 'hidden', writingDirection: 'rtl' },
  backdrop: { flex: 1, backgroundColor: C.shade },
  sheet: {
    backgroundColor: C.sheet, borderTopLeftRadius: 22, borderTopRightRadius: 22,
    paddingHorizontal: 16, paddingTop: 10, paddingBottom: 28, gap: 12,
  },
  handle: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: C.line, marginBottom: 4 },
}));
