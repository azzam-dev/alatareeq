import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, View } from 'react-native';
import type { ReportStatus } from '../../../src/core/closedReports';
import { answerFor, faqs, FRONT, HELLO, smallTalk } from '../../../src/core/faq';
import { savedName } from '../../../src/core/readableName';
import {
  chatItems, isNew, kindLabel, MESSAGE_MAX, openTicket, replyingTo, TICKET_KINDS, type Asked, type ChatItem, type TicketKind,
} from '../../../src/core/supportChat';
import { useBack } from '../services/back';
import { askAnswers, undoClosed, useMyClosed } from '../services/closedPlaces';
import { showNotice } from '../services/device';
import { LOCKED_ALERTS } from '../services/driveLocation';
import { CAN_SIGN_IN } from '../services/signInWays';
import { askSupport, dropAll, outgoing, seeAll, sendSupport, useSupport } from '../services/supportChat';
import { TEST_TOOLS } from '../testing/tools';
import { formatClock, formatWhen } from './format';
import { Icon } from './Icon';
import { Btn, ConfirmBox, IconBtn, LinkBtn, OpenRow, ScreenHeader } from './parts';
import { Text, TextInput } from './Text';
import { C, isDark, ROW, S, sheet } from './theme';

/** والمحادثة مفتوحة: يمكن الدعم يرد الحين */
const LIVE_MS = 20_000;
const FAQS = faqs(LOCKED_ALERTS, TEST_TOOLS, CAN_SIGN_IN);
const CHAT = 'محادثة مع الدعم';
type Page = 'home' | 'chat' | Exclude<TicketKind, 'question'>;

/**
 * «الدعم» بترتيب صاحب المشروع (٣١ ديسمبر ٢٠٢٦): الأنواع فوق، ثم أكثر الأسئلة وجوابها قدامه، ثم زر المحادثة. «أهم شي لا تكثّر عليه»: أي شي
 * جديد يدخل المحادثة مو أول صفحة. `chat`: جاي من «الدعم رد عليك»، فتنفتح المحادثة على طول ورجوعها يطلعه.
 */
export function SupportScreen({ onBack, chat }: { onBack: () => void; chat?: boolean }) {
  const [page, setPage] = useState<Page>(chat ? 'chat' : 'home');
  // هنا مو في المحادثة: لو رجع وفتحها يلقى سؤاله وجوابه
  const [asked, setAsked] = useState<Asked[]>([]);
  useEffect(() => { void askSupport(5_000); void askAnswers(); }, []);
  const home = () => setPage('home');
  useBack(home, page !== 'home' && !(chat && page === 'chat'));
  if (page === 'chat') return <Chat onBack={chat ? onBack : home} asked={asked} setAsked={setAsked} />;
  if (page !== 'home') return <Write kind={page} onBack={home} onSent={() => setPage('chat')} />;
  return <Home onBack={onBack} onOpen={setPage} />;
}

function Home({ onBack, onOpen }: { onBack: () => void; onOpen: (p: Page) => void }) {
  const { tickets, seen } = useSupport();
  const [open, setOpen] = useState<string | null>(null);
  return (
    <View style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={S.scroll}>
        <ScreenHeader title="الدعم" onBack={onBack} />
        {tickets.some((t) => isNew(t, seen)) && (
          <View style={styles.answered}><OpenRow title="الدعم رد عليك." say="شوفه" onPress={() => onOpen('chat')} /></View>
        )}
        <View style={styles.kinds}>
          {TICKET_KINDS.map(([id, label]) => id !== 'question' && (
            <Pressable key={id} accessibilityRole="button" onPress={() => onOpen(id)} style={({ pressed }) => [styles.kind, pressed && { opacity: 0.6 }]}>
              <Text style={styles.kindText}>{label}</Text>
            </Pressable>
          ))}
        </View>
        <Text style={[S.h2, { marginTop: 14 }]}>الأسئلة الشائعة</Text>
        <View style={styles.panel}>
          {FAQS.filter((f) => FRONT.includes(f.id)).map((f, i) => {
            const on = open === f.id;
            return (
              <View key={f.id} style={i > 0 && styles.next}>
                <Pressable accessibilityRole="button" accessibilityState={{ expanded: on }} aria-expanded={on} onPress={() => setOpen(on ? null : f.id)} style={styles.question}>
                  <Text style={[S.text, { flex: 1, fontSize: 16 }, on && { color: C.brand, fontWeight: '700' }]}>{f.q}</Text>
                  <View style={on && { transform: [{ rotate: '180deg' }] }}><Icon name="down" size={18} color={on ? C.brand : C.sub} /></View>
                </Pressable>
                {on && <Text style={styles.answer} selectable>{f.a}</Text>}
              </View>
            );
          })}
        </View>
      </ScrollView>
      <View style={styles.foot}><Btn title={CHAT} kind="primary" onPress={() => onOpen('chat')} /></View>
    </View>
  );
}

/** مشكلة أو اقتراح أو شي ثاني: خانة وزر، وبعدها تنفتح المحادثة وفيها رسالته */
function Write({ kind, onBack, onSent }: { kind: TicketKind; onBack: () => void; onSent: () => void }) {
  const [body, setBody] = useState('');
  const send = useSend();
  const go = async () => { if (await send.go(kind, body)) onSent(); };
  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={S.scroll} keyboardShouldPersistTaps="handled">
        <ScreenHeader title={kindLabel(kind)} onBack={onBack} />
        <TextInput
          style={[S.input, styles.box]} value={body} onChangeText={setBody} multiline maxLength={MESSAGE_MAX}
          placeholder={HINT[kind]} placeholderTextColor={C.sub} accessibilityLabel="رسالتك للدعم"
        />
        {kind === 'problem' && <Text style={S.sub}>نرسل معها نوع جوالك ونسخة التطبيق.</Text>}
        {send.problem && <Text style={[S.sub, { color: C.bad }]} accessibilityRole="alert">{send.problem}</Text>}
      </ScrollView>
      <View style={styles.foot}><Btn title={send.busy ? 'لحظة…' : 'أرسل'} kind="primary" locked={!body.trim()} disabled={send.busy} onPress={() => void go()} /></View>
    </KeyboardAvoidingView>
  );
}

const HINT: Record<TicketKind, string> = {
  question: 'اكتب سؤالك', problem: 'وش اللي صار، ومتى؟', idea: 'وش تقترح؟', other: 'اكتب رسالتك',
};

/** إرسال مرة وحدة لين يخلص، وبنفس رقم الرسالة لو أعاد بعد ما انقطع النت */
function useSend() {
  const next = useRef<ReturnType<typeof outgoing> | null>(null);
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  /** `ticket`: يكمّل محادثة، وإلا وحدة جديدة */
  const go = async (kind: TicketKind, text: string, ticket?: string): Promise<boolean> => {
    const body = text.trim();
    if (running.current) return false;
    if (!body) { setProblem('اكتب رسالتك أول.'); return false; }
    running.current = true;
    setBusy(true);
    setProblem(null);
    // غيّر كلامه بعد ما فشلت: رسالة ثانية، لأن الأولى ممكن وصلت
    if (next.current?.body !== body) next.current = { ...outgoing(kind, ticket), body };
    const r = await sendSupport(next.current);
    running.current = false;
    setBusy(false);
    if ('problem' in r) {
      setProblem(r.problem);
      if (r.gone) next.current = null;
      return false;
    }
    next.current = null;
    return true;
  };
  return { go, busy, problem, clear: () => setProblem(null) };
}

/**
 * كل شي بينه وبين الدعم بخط واحد (`chatItems`). سؤال نعرفه يجيه جوابه على طول وفوقه «رد آلي»، واللي ما نعرفه يرسله بزر. ولو الدعم آخر من تكلم،
 * كلامه رد عليه ويروح له على طول.
 */
function Chat({ onBack, asked, setAsked }: { onBack: () => void; asked: Asked[]; setAsked: (fn: (a: Asked[]) => Asked[]) => void }) {
  const { tickets, skew } = useSupport();
  const mine = useMyClosed();
  const [body, setBody] = useState('');
  const [sure, setSure] = useState(false);
  const [sending, setSending] = useState<string | null>(null);
  const send = useSend();
  const list = useRef<ScrollView>(null);
  // نرحب فيه لو ما بينه وبين الدعم كلام مفتوح
  const [hello, setHello] = useState(() => (openTicket(tickets, Date.now() + skew) ? null : asked[0] ? asked[0].at - 1 : Date.now()));
  useEffect(() => { seeAll(); }, [tickets]);
  useEffect(() => {
    const timer = setInterval(() => void askSupport(LIVE_MS / 2), LIVE_MS);
    return () => clearInterval(timer);
  }, []);
  const items = useMemo(
    () => chatItems(
      tickets, asked.map((x) => ({ ...x, at: x.at + skew })), Object.entries(mine).map(([place, r]) => ({ place, at: r.at + skew })),
      (at) => formatWhen(at, false), hello && hello + skew,
    ),
    [tickets, asked, mine, hello, skew],
  );
  const last = items[items.length - 1];
  const reply = replyingTo(tickets, asked.map((x) => ({ ...x, at: x.at + skew })), Date.now() + skew);

  const say = async () => {
    const q = body.trim();
    if (!q || send.busy) return;
    if (reply) {
      setSending(null);
      if (await send.go(reply.kind, q, reply.id)) setBody('');
      return;
    }
    send.clear();
    const talk = smallTalk(q);
    const at = Math.max(Date.now(), (last?.at ?? 0) + 1 - skew);
    setAsked((a) => [...a, { id: `a:${at}`, q, a: talk ?? answerFor(q, FAQS)?.a ?? null, at, talk: talk !== null }]);
    setBody('');
  };
  const pass = async (x: Asked) => {
    if (send.busy) return;
    setSending(x.id);
    const to = openTicket(tickets, Date.now() + skew);
    if (await send.go(to?.kind ?? 'question', x.q, to?.id)) setAsked((a) => a.filter((y) => y.id !== x.id));
  };
  const drop = async () => {
    setSure(false);
    if (await dropAll()) { setAsked(() => []); setHello(Date.now()); }
    else showNotice('ما انحذفت', 'شيّك على النت وجرّب.');
  };

  const row = (x: ChatItem) => {
    switch (x.type) {
      case 'day': return <Text style={styles.event}>{formatWhen(x.at, false)}</Text>;
      case 'hello': return <Bubble dark={isDark()} who="رد آلي" text={HELLO} />;
      case 'message': return <Bubble dark={isDark()} me={!x.support} who={x.support ? 'الدعم' : undefined} kind={x.kind && kindLabel(x.kind)} text={x.body} at={x.at} />;
      case 'state': return x.status === 'done' ? <Text style={styles.event}>خلصت المحادثة.</Text>
        : <Text style={styles.event}>وصل الدعم. الرد يطلع لك هنا.</Text>;
      case 'report': return <Report id={x.place} />;
      case 'asked': {
        const busy = send.busy && sending === x.id;
        const problem = sending === x.id && send.problem && <Text style={[S.sub, { color: C.bad }]} accessibilityRole="alert">{send.problem}</Text>;
        return (
          <View style={{ gap: 10 }}>
            <Bubble dark={isDark()} me text={x.asked.q} at={x.at} />
            <Bubble dark={isDark()} who="رد آلي" text={x.asked.a ?? 'ما عندي جواب لهذا.'}>
              {x.asked.a === null && <View style={{ marginTop: 8, minWidth: 200 }}><Btn title={busy ? 'لحظة…' : 'أرسله للدعم'} kind="primary" disabled={send.busy} onPress={() => void pass(x.asked)} /></View>}
            </Bubble>
            {x.asked.a !== null && !x.asked.talk && <LinkBtn title={busy ? 'لحظة…' : 'ما نفعك؟ أرسله للدعم'} onPress={() => void pass(x.asked)} />}
            {problem}
          </View>
        );
      }
    }
  };

  // المتصفح ما يكبّر الخانة لحاله
  const lines = Math.min(4, body.split('\n').reduce((n, l) => n + 1 + Math.floor(l.length / 30), 0));
  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={styles.head}>
        <ScreenHeader title={CHAT} onBack={onBack} extra={tickets.length > 0 && <IconBtn icon="trash" label="احذف المحادثة" onPress={() => setSure(true)} />} />
      </View>
      <ScrollView ref={list} style={{ flex: 1 }} contentContainerStyle={styles.chat} keyboardShouldPersistTaps="handled" onContentSizeChange={() => list.current?.scrollToEnd({ animated: false })}>
        {items.map((x) => <View key={x.id}>{row(x)}</View>)}
      </ScrollView>
      <View style={styles.composer}>
        {!sending && send.problem && <Text style={[S.sub, { color: C.bad }]} accessibilityRole="alert">{send.problem}</Text>}
        <View style={[S.row, { gap: 8, alignItems: 'flex-end' }]}>
          <TextInput
            style={[S.input, styles.say, { height: 24 * lines + 22 }]} value={body} onChangeText={setBody} multiline maxLength={MESSAGE_MAX}
            placeholder={reply ? 'رد على الدعم' : 'اكتب سؤالك'} placeholderTextColor={C.sub} accessibilityLabel="رسالتك"
          />
          <Pressable
            accessibilityRole="button" disabled={send.busy} onPress={() => void say()}
            style={({ pressed }) => [styles.send, !body.trim() && { backgroundColor: C.brandSoft }, (pressed || send.busy) && { opacity: 0.7 }]}
          >
            <Text style={[styles.sendText, !body.trim() && { color: C.brand }]}>{send.busy && !sending ? 'لحظة…' : 'أرسل'}</Text>
          </Pressable>
        </View>
      </View>
      {sure && <ConfirmBox title="نحذف المحادثة؟" note="من عندك ومن عند الدعم." action="احذف" onCancel={() => setSure(false)} onConfirm={() => void drop()} />}
    </KeyboardAvoidingView>
  );
}

/** `memo`: وهو يكتب ما تنرسم الرسايل كلها مع كل حرف */
const Bubble = memo(function Bubble({ me, who, kind, text, at, children }: { dark: boolean; me?: boolean; who?: string; kind?: string; text: string; at?: number; children?: React.ReactNode }) {
  return (
    <View style={{ gap: 3, alignItems: me ? 'flex-start' : 'flex-end' }}>
      {who && <Text style={[S.sub, styles.who, who === 'الدعم' && { color: C.brand, fontWeight: '700' }]}>{who}</Text>}
      <View style={[styles.bubble, me ? styles.me : styles.them]}>
        {kind && <Text style={[styles.small, { color: C.on, fontWeight: '700' }]}>{kind}</Text>}
        <Text style={[S.text, { fontSize: 16, lineHeight: 25 }, me && { color: C.on }]} selectable>{text}</Text>
        {at !== undefined && <Text style={[styles.small, me && { color: C.on, opacity: 0.8 }]}>{formatClock(at)}</Text>}
        {children}
      </View>
    </View>
  );
});

/** بلاغ «مقفل نهائيًا» ورد الدعم عليه (`services/closedPlaces.ts`)، ويسحبه لو غلط */
function Report({ id }: { id: string }) {
  const r = useMyClosed()[id];
  if (!r) return null;
  const name = savedName(r.title ?? r.name);
  const [say, color] = !r.sent ? ['ما انرسل بعد', C.sub] : ANSWER[r.status]();
  const waits = r.status === 'wait';
  return (
    <View style={styles.report}>
      <Text style={[S.sub, { flexShrink: 1 }]}>بلّغت عن <Text style={[S.sub, { color: C.ink, fontWeight: '700' }]}>{name}</Text> · <Text style={[S.sub, { color, fontWeight: '700' }]}>{say}</Text></Text>
      <Pressable accessibilityRole="button" accessibilityLabel={waits ? `اسحب بلاغ ${name}` : `احذف بلاغ ${name}`} hitSlop={10} onPress={() => undoClosed(id)}>
        <Text style={[S.sub, { color: C.brand, fontWeight: '700' }]}>{waits ? 'اسحبه' : 'احذفه'}</Text>
      </Pressable>
    </View>
  );
}

/** رد الدعم بكلمة. دوال عشان اللون يتبع الوضع الداكن */
const ANSWER: Record<ReportStatus, () => [string, string]> = {
  wait: () => ['عند الدعم', C.warn],
  closed: () => ['مقفل، انشال', C.brand],
  open: () => ['فاتح، باقي', C.brand],
};

const styles = sheet(() => ({
  answered: { paddingHorizontal: 14, paddingVertical: 12, borderRadius: 12, backgroundColor: C.brandSoft },
  kinds: { flexDirection: ROW, gap: 10 },
  kind: { flex: 1, minHeight: 64, alignItems: 'center', justifyContent: 'center', borderRadius: 12, borderWidth: 1, borderColor: C.line, backgroundColor: C.card },
  kindText: { fontSize: 17, fontWeight: '700', color: C.ink, writingDirection: 'rtl' },
  panel: { marginTop: -4, paddingHorizontal: 16, borderRadius: 12, borderWidth: 1, borderColor: C.line, backgroundColor: C.card },
  next: { borderTopWidth: 1, borderTopColor: C.line },
  question: { flexDirection: ROW, alignItems: 'center', gap: 12, minHeight: 52 },
  answer: { ...S.text, color: C.sub, fontSize: 15, lineHeight: 26, paddingBottom: 14 },
  foot: { paddingHorizontal: 16, paddingTop: 10, paddingBottom: 16 },
  box: { minHeight: 190, textAlignVertical: 'top' },
  head: { paddingHorizontal: 16, paddingTop: 16 },
  chat: { flexGrow: 1, padding: 16, gap: 12 },
  event: { ...S.sub, textAlign: 'center', marginVertical: 4 },
  who: { marginHorizontal: 6 },
  bubble: { maxWidth: '84%', paddingHorizontal: 14, paddingTop: 8, paddingBottom: 8, borderRadius: 18 },
  me: { backgroundColor: C.brandFill, borderBottomLeftRadius: 5 },
  them: { backgroundColor: C.card, borderWidth: 1, borderColor: C.line, borderBottomRightRadius: 5 },
  small: { ...S.sub, fontSize: 12, lineHeight: 17 },
  report: { flexDirection: ROW, alignItems: 'center', justifyContent: 'center', gap: 12, marginVertical: 4 },
  composer: { gap: 8, paddingHorizontal: 14, paddingTop: 10, paddingBottom: 12, borderTopWidth: 1, borderTopColor: C.line },
  send: { height: 46, minWidth: 78, paddingHorizontal: 16, borderRadius: 23, alignItems: 'center', justifyContent: 'center', backgroundColor: C.brandFill },
  sendText: { fontSize: 16, fontWeight: '700', color: C.on },
  say: { flex: 1, minHeight: 46, paddingTop: 10, paddingBottom: 10, paddingHorizontal: 16, lineHeight: 24, borderRadius: 23 },
}));
