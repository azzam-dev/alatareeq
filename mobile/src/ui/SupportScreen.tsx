import { useEffect, useMemo, useRef, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, View } from 'react-native';
import type { ReportStatus } from '../../../src/core/closedReports';
import { savedName } from '../../../src/core/readableName';
import { isNew, kindLabel, MESSAGE_MAX, TICKET_KINDS, type Ticket, type TicketKind } from '../../../src/core/supportChat';
import { useBack } from '../services/back';
import { askAnswers, undoClosed, useMyClosed } from '../services/closedPlaces';
import { showNotice } from '../services/device';
import { askSupport, dropTicket, outgoing, seeTicket, sendSupport, useSupport } from '../services/supportChat';
import { formatWhen } from './format';
import { Btn, Chip, Chips, ConfirmBox, DangerLink, ScreenHeader } from './parts';
import { Text, TextInput } from './Text';
import { C, ROW, S, sheet } from './theme';

const GROUP = { marginTop: 18 };
/** والمحادثة مفتوحة: يمكن الدعم يرد الحين */
const LIVE_MS = 20_000;

/** الدعم كله بمكان واحد (طلب صاحب المشروع: «صفحة دعم متكاملة»): رسايله وردودها، وبلاغات المحلات المقفلة */
export function SupportScreen({ onBack }: { onBack: () => void }) {
  const { tickets, seen } = useSupport();
  const [writing, setWriting] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => { void askSupport(5_000); void askAnswers(); }, []);
  useBack(() => setOpen(null), open !== null);
  const ticket = tickets.find((t) => t.id === open);
  if (ticket) return <Chat ticket={ticket} onBack={() => setOpen(null)} />;

  return (
    <ScrollView contentContainerStyle={S.scroll}>
      <ScreenHeader title="الدعم" onBack={onBack} />
      <Btn title="اكتب للدعم" kind="primary" onPress={() => setWriting(true)} />

      {tickets.length > 0 && (
        <>
          <Text style={[S.h2, GROUP]}>رسايلك</Text>
          <View style={S.list}>
            {tickets.map((t, i) => {
              const [say, color] = isNew(t, seen) ? ['رد جديد', C.brand] : STATUS[t.status]();
              return (
                <Pressable key={t.id} accessibilityRole="button" onPress={() => setOpen(t.id)} style={({ pressed }) => [styles.line, i > 0 && styles.next, pressed && { opacity: 0.6 }]}>
                  <View style={{ flex: 1 }}>
                    <Text style={S.text} numberOfLines={1}>{t.messages[0].body}</Text>
                    <Text style={S.sub}>{`${kindLabel(t.kind)} · ${formatWhen(t.at)}`}</Text>
                  </View>
                  <Text style={[S.sub, { color, fontWeight: '600' }]}>{say}</Text>
                </Pressable>
              );
            })}
          </View>
        </>
      )}

      <ClosedPlaces />
      <Text style={S.sub}>محل مقفل؟ بلّغ عنه من كرته بعد «اذهب».</Text>

      {writing && <WriteSheet onClose={() => setWriting(false)} onSent={(id) => { setWriting(false); setOpen(id); }} />}
    </ScrollView>
  );
}

/** دوال عشان اللون يتبع الوضع الداكن */
const STATUS: Record<Ticket['status'], () => [string, string]> = {
  wait: () => ['عند الدعم', C.warn],
  answered: () => ['انرد عليها', C.sub],
  done: () => ['خلصت', C.sub],
};

function WriteSheet({ onClose, onSent }: { onClose: () => void; onSent: (id: string) => void }) {
  useBack(onClose);
  const [kind, setKind] = useState<TicketKind>('question');
  const [body, setBody] = useState('');
  const send = useSend(() => outgoing(kind));
  const go = async () => {
    const id = await send.go({ kind, body });
    if (id) onSent(id);
  };
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="إغلاق" />
        <View style={styles.sheet}>
          <View style={styles.handle} />
          <Text style={[S.h2, { fontSize: 21, lineHeight: 30 }]}>اكتب للدعم</Text>
          <Chips>{TICKET_KINDS.map(([id, label]) => <Chip key={id} label={label} on={id === kind} onPress={() => setKind(id)} />)}</Chips>
          <TextInput
            style={[S.input, styles.box, { minHeight: 120 }]} value={body} onChangeText={setBody} multiline maxLength={MESSAGE_MAX}
            placeholder={HINT[kind]} placeholderTextColor={C.sub} accessibilityLabel="رسالتك للدعم"
          />
          {kind === 'problem' && <Text style={S.sub}>نرسل معها نوع جوالك ونسخة التطبيق.</Text>}
          {send.problem && <Text style={[S.sub, { color: C.bad }]} accessibilityRole="alert">{send.problem}</Text>}
          <View style={S.row}>
            <Btn title={send.busy ? 'لحظة…' : 'أرسل'} kind="primary" locked={!body.trim()} disabled={send.busy} flex onPress={() => void go()} />
            <Btn title="رجوع" flex onPress={onClose} />
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const HINT: Record<TicketKind, string> = {
  question: 'وش سؤالك؟', problem: 'وش اللي صار، ومتى؟', idea: 'وش تقترح؟', other: 'اكتب رسالتك',
};

/** إرسال مرة وحدة لين يخلص، وبنفس رقم الرسالة لو أعاد بعد ما انقطع النت */
function useSend(make: () => ReturnType<typeof outgoing>) {
  const next = useRef<ReturnType<typeof outgoing> | null>(null);
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const go = async (what: { kind?: TicketKind; body: string }): Promise<string | null> => {
    const body = what.body.trim();
    if (running.current) return null;
    if (!body) { setProblem('اكتب رسالتك أول.'); return null; }
    running.current = true;
    setBusy(true);
    setProblem(null);
    // غيّر كلامه بعد ما فشلت: رسالة ثانية، لأن الأولى ممكن وصلت
    if (next.current?.body !== body) next.current = null;
    next.current = { ...(next.current ?? make()), ...what, body };
    const r = await sendSupport(next.current);
    running.current = false;
    setBusy(false);
    if ('problem' in r) { setProblem(r.problem); return null; }
    next.current = null;
    return r.ticket;
  };
  return { go, busy, problem };
}

function Chat({ ticket: t, onBack }: { ticket: Ticket; onBack: () => void }) {
  const [body, setBody] = useState('');
  const [sure, setSure] = useState(false);
  const send = useSend(() => outgoing(t.kind, t.id));
  const list = useRef<ScrollView>(null);
  useEffect(() => { seeTicket(t.id); }, [t]);
  useEffect(() => {
    const timer = setInterval(() => void askSupport(LIVE_MS - 1_000), LIVE_MS);
    return () => clearInterval(timer);
  }, []);
  const go = async () => { if (await send.go({ body })) setBody(''); };
  const drop = async () => {
    setSure(false);
    if (await dropTicket(t.id)) onBack();
    else showNotice('ما انحذفت', 'شيّك على النت وجرّب.');
  };
  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView ref={list} contentContainerStyle={S.scroll} onContentSizeChange={() => list.current?.scrollToEnd({ animated: false })}>
        <ScreenHeader title={kindLabel(t.kind)} onBack={onBack} />
        <View style={S.list}>
          {t.messages.map((m, i) => (
            <View key={`${m.at}${i}`} style={[{ paddingVertical: 12, gap: 2 }, i > 0 && styles.next]}>
              <Text style={[S.sub, m.support && { color: C.brand, fontWeight: '700' }]}>{`${m.support ? 'الدعم' : 'أنت'} · ${formatWhen(m.at)}`}</Text>
              <Text style={S.text} selectable>{m.body}</Text>
            </View>
          ))}
        </View>
        {t.status !== 'answered' && <Text style={S.sub}>{t.status === 'wait' ? 'عند الدعم. الرد يطلع لك هنا وفي «مذكرة».' : 'الدعم قفلها. اكتب لو باقي شي.'}</Text>}
        <TextInput
          style={[S.input, styles.box]} value={body} onChangeText={setBody} multiline maxLength={MESSAGE_MAX}
          placeholder="اكتب" placeholderTextColor={C.sub} accessibilityLabel="رسالتك للدعم"
        />
        {send.problem && <Text style={[S.sub, { color: C.bad }]} accessibilityRole="alert">{send.problem}</Text>}
        <Btn title={send.busy ? 'لحظة…' : 'أرسل'} kind="primary" locked={!body.trim()} disabled={send.busy} onPress={() => void go()} />
        <DangerLink title="احذف المحادثة" onPress={() => setSure(true)} />
      </ScrollView>
      {sure && <ConfirmBox title="نحذف المحادثة؟" note="من عندك ومن عند الدعم." action="احذف" onCancel={() => setSure(false)} onConfirm={() => void drop()} />}
    </KeyboardAvoidingView>
  );
}

/** بلاغات «مقفل نهائيًا» ورد الدعم عليها (`services/closedPlaces.ts`)، ويسحبها لو غلط */
function ClosedPlaces() {
  const mine = useMyClosed();
  const list = useMemo(() => Object.entries(mine).sort((a, b) => b[1].at - a[1].at), [mine]);
  if (!list.length) return null;
  return (
    <>
      <View style={[GROUP, { gap: 2 }]}>
        <Text style={S.h2}>محلات بلّغت عنها</Text>
        <Text style={S.sub}>المحل يبقى لين يتأكد الدعم.</Text>
      </View>
      <View style={[S.list, { paddingVertical: 14, gap: 12 }]}>
        {list.map(([id, r]) => {
          const name = savedName(r.title ?? r.name);
          const [say, color] = !r.sent ? ['ما انرسل بعد', C.sub] : ANSWER[r.status]();
          return (
            <View key={id} style={[S.row, { gap: 12 }]}>
              <Text style={[S.text, { flex: 1 }]}>{name}</Text>
              <Text style={[S.sub, { color, fontWeight: '600' }]}>{say}</Text>
              <Pressable accessibilityRole="button" accessibilityLabel={r.status === 'wait' ? `اسحب بلاغ ${name}` : `شيل ${name} من القائمة`} hitSlop={10} onPress={() => undoClosed(id)}>
                <Text style={{ color: C.sub, fontSize: 18, fontWeight: '700' }}>✕</Text>
              </Pressable>
            </View>
          );
        })}
      </View>
    </>
  );
}

/** رد الدعم بكلمة. دوال عشان اللون يتبع الوضع الداكن */
const ANSWER: Record<ReportStatus, () => [string, string]> = {
  wait: () => ['عند الدعم', C.warn],
  closed: () => ['مقفل، انشال', C.brand],
  open: () => ['فاتح، باقي', C.brand],
};

const styles = sheet(() => ({
  line: { flexDirection: ROW, alignItems: 'center', gap: 12, paddingVertical: 12 },
  next: { borderTopWidth: 1, borderTopColor: C.line },
  backdrop: { flex: 1, backgroundColor: C.shade },
  sheet: {
    backgroundColor: C.sheet, borderTopLeftRadius: 22, borderTopRightRadius: 22,
    paddingHorizontal: 16, paddingTop: 10, paddingBottom: 28, gap: 12,
  },
  handle: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: C.line, marginBottom: 4 },
  box: { minHeight: 76, textAlignVertical: 'top' },
}));
