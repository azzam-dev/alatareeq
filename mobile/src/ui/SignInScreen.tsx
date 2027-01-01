import { StatusBar } from 'expo-status-bar';
import { useState, type ReactNode } from 'react';
import { Image, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { openLink, PRIVACY_URL, TERMS_URL } from '../links';
import { account, useAccount } from '../services/account';
import { useBack } from '../services/back';
import { BY_EMAIL, BY_GOOGLE, MUST_SIGN_IN } from '../services/signInWays';
import { useStore } from '../state/store';
import { Board, Later, SAY } from './Board';
import { Btn, LinkBtn, ScreenHeader, useCalm } from './parts';
import { Logo } from './Road';
import { Text, TextInput } from './Text';
import { C, isDark, ROW, S, sheet } from './theme';

const EMAIL = 'ادخل بالإيميل';

/**
 * أول شاشة في التطبيق (صاحب المشروع ٣١ ديسمبر: «ابيه يكون على شكل برنامج من تسجيل دخول وغيره»، ثم «خلى التسجيل اجباري، واللي بدون حساب فقط يشوف»،
 * و١ يناير: «شاشة دخول محترمه بها اللوقو»). شكلها في `Board`. خطوة وحدة قدامه: الطرق، ثم إيميله، ثم الرمز.
 */
export function SignInScreen() {
  const { busy, problem, mail } = useAccount();
  const [step, setStep] = useState<'ways' | 'mail' | 'code'>(mail ? 'mail' : 'ways');
  const [email, setEmail] = useState('');
  // عنده أغراض من قبل التسجيل: يتطمن إنها باقية
  const mine = useStore((s) => s.reminders.some((r) => r.status === 'active'));
  const calm = useCalm(step);
  const going = busy === 'in';
  useBack(() => setStep('ways'), step !== 'ways');
  useBack(() => setStep('mail'), step === 'code');

  if (step === 'mail') return <MailStep email={email} onChange={setEmail} onBack={() => setStep('ways')} onSent={() => setStep('code')} />;
  if (step === 'code') return <CodeStep email={email.trim()} onBack={() => setStep('mail')} />;
  return (
    <Board
      title="عالطريق"
      say={mine && !problem ? 'أغراضك باقية. ادخل وتلقاها في حسابك.' : SAY}
      foot={
        <>
          {problem && <Text style={[styles.problem, { color: C.onRoad }]} accessibilityRole="alert">{problem}</Text>}
          {BY_GOOGLE && <GoogleBtn busy={going} onPress={calm(account.google)} />}
          {BY_EMAIL && <Later title={EMAIL} onPress={calm(() => setStep('mail'))} />}
          <Later title={MUST_SIGN_IN ? 'تصفّح بدون حساب' : 'دخول بدون حساب'} onPress={calm(account.withoutAccount)} />
        </>
      }
      legal={<Agree color={C.onRoadSub} />}
    />
  );
}

/** ألوانه وشعاره من دليل Google (`branding-guidelines`): الحرف بألوانه، على أبيض أو أسود بس */
function GoogleBtn({ busy, onPress }: { busy: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" disabled={busy} onPress={onPress} style={({ pressed }) => [styles.google, (pressed || busy) && { opacity: 0.8 }]}>
      <Image source={require('../../assets/google-g.png')} style={{ width: 20, height: 20 }} alt="" />
      <Text style={styles.googleText}>{busy ? 'لحظة…' : 'ادخل بحساب Google'}</Text>
    </Pressable>
  );
}

/** الزائر ضغط شي يحتاج حساب */
export function JoinSheet({ onClose }: { onClose: () => void }) {
  useBack(onClose);
  const calm = useCalm('join');
  const { busy } = useAccount();
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="إغلاق" />
      <View style={styles.sheet} accessibilityViewIsModal>
        <View style={{ alignItems: 'center', gap: 4, marginBottom: 8 }}>
          <Logo size={60} />
          <Text style={[S.h2, { fontSize: 21, lineHeight: 30, textAlign: 'center', marginTop: 10 }]}>ادخل عشان تضيف أغراضك</Text>
          <Text style={[S.sub, { textAlign: 'center' }]}>وتلقاها في أي جوال تدخل منه.</Text>
        </View>
        {BY_GOOGLE && <GoogleBtn busy={busy === 'in'} onPress={calm(account.google)} />}
        {BY_EMAIL && <Btn title={EMAIL} kind={BY_GOOGLE ? 'normal' : 'primary'} onPress={calm(() => account.openSignIn(true))} />}
        <Btn title="مو الحين" kind="ghost" onPress={calm(onClose)} />
        <Agree color={C.sub} />
      </View>
    </Modal>
  );
}

function Agree({ color }: { color: string }) {
  const small = [styles.small, { color }];
  const link = (title: string, url: string) => (
    <Pressable accessibilityRole="link" onPress={() => openLink(url)} hitSlop={10}>
      <Text style={[small, { textDecorationLine: 'underline' }]}>{title}</Text>
    </Pressable>
  );
  return (
    <View style={styles.legal}>
      <Text style={small}>بدخولك توافق على</Text>
      {link('القوانين', TERMS_URL)}
      <Text style={small}>و</Text>
      {link('سياسة الخصوصية', PRIVACY_URL)}
    </View>
  );
}

/** لوحة المفاتيح في المتصفح تطلع بأرقام عربية */
const digits = (s: string) => s.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660)).replace(/\D/g, '');
const CODE = 6;

function MailStep({ email, onChange, onBack, onSent }: { email: string; onChange: (v: string) => void; onBack: () => void; onSent: () => void }) {
  const [problem, setProblem] = useState<string | null>(null);
  const { busy } = useAccount();
  const ok = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim());
  const send = async () => {
    if (busy) return;
    if (!ok) { setProblem('اكتب إيميلك كامل، مثل name@example.com'); return; }
    setProblem(null);
    const p = await account.sendCode(email.trim());
    if (p) setProblem(p); else onSent();
  };
  return (
    <Step title="إيميلك" onBack={onBack} foot={<Btn title={busy ? 'لحظة…' : 'أرسل الرمز'} kind="primary" locked={!ok} disabled={!!busy} onPress={() => void send()} />}>
      <TextInput
        style={[S.input, styles.email]} value={email} onChangeText={(v) => { onChange(v); setProblem(null); }} accessibilityLabel="إيميلك" autoFocus
        inputMode="email" keyboardType="email-address" autoComplete="email" autoCapitalize="none" autoCorrect={false} maxLength={200}
        returnKeyType="send" onSubmitEditing={() => void send()}
      />
      {problem ? <Bad text={problem} /> : <Text style={S.sub}>نرسل لك رمز تسجّل فيه. بدون كلمة سر.</Text>}
    </Step>
  );
}

function CodeStep({ email, onBack }: { email: string; onBack: () => void }) {
  const [code, setCode] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [again, setAgain] = useState(false);
  const { busy } = useAccount();
  const write = async (v: string) => {
    const next = digits(v).slice(0, CODE);
    if (busy) return;
    setCode(next);
    setProblem(null);
    if (next.length < CODE) return;
    const p = await account.enterCode(email, next);
    if (p) { setProblem(p); setCode(''); }
  };
  const resend = async () => {
    if (busy) return;
    setProblem(await account.sendCode(email));
    setAgain(true);
  };
  return (
    <Step title="اكتب الرمز" onBack={onBack}>
      <View>
        {/* الخانات رسم، والكتابة في خانة وحدة شفافة فوقها: الجوال يعبّي الرمز كامل بضغطة */}
        <View style={styles.boxes} aria-hidden>
          {Array.from({ length: CODE }, (_, i) => (
            <View key={i} style={[styles.box, i === code.length && !busy && styles.boxOn]}><Text style={styles.digit}>{code[i] ?? ''}</Text></View>
          ))}
        </View>
        <TextInput
          style={styles.hidden} value={code} onChangeText={(v) => void write(v)} accessibilityLabel="الرمز" autoFocus
          inputMode="numeric" keyboardType="number-pad" autoComplete="one-time-code" caretHidden
        />
      </View>
      {problem ? <Bad text={problem} /> : (
        <Text style={S.sub}>{busy ? 'لحظة…' : again ? `أرسلناه مرة ثانية إلى ${email}. شف البريد المزعج بعد.` : `أرسلناه إلى ${email}`}</Text>
      )}
      <LinkBtn title="ما وصلك؟ أرسله مرة ثانية" onPress={() => void resend()} />
    </Step>
  );
}

const Bad = ({ text }: { text: string }) => <Text style={[S.sub, { color: C.bad }]} accessibilityRole="alert">{text}</Text>;

function Step({ title, onBack, foot, children }: { title: string; onBack: () => void; foot?: ReactNode; children: ReactNode }) {
  return (
    <SafeAreaView style={S.screen}>
      <StatusBar style={isDark() ? 'light' : 'dark'} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={S.scroll} keyboardShouldPersistTaps="handled">
          <ScreenHeader title={title} onBack={onBack} />
          {children}
        </ScrollView>
        {foot && <View style={styles.foot}>{foot}</View>}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = sheet(() => ({
  problem: { color: C.on, fontSize: 16, lineHeight: 26, fontWeight: '600', textAlign: 'center', writingDirection: 'rtl', marginBottom: 10 },
  google: { flexDirection: ROW, gap: 12, minHeight: 54, borderRadius: 14, borderWidth: 1, backgroundColor: C.google, borderColor: C.googleLine, alignItems: 'center', justifyContent: 'center' },
  googleText: { color: C.googleText, fontSize: 17, fontWeight: '600' },
  legal: { flexDirection: ROW, flexWrap: 'wrap', justifyContent: 'center', gap: 4, marginTop: 10 },
  small: { fontSize: 13, lineHeight: 22, writingDirection: 'rtl' },
  backdrop: { flex: 1, backgroundColor: C.shade },
  // على الكمبيوتر ما تتمدد
  sheet: { width: '100%', maxWidth: 480, alignSelf: 'center', backgroundColor: C.sheet, borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingHorizontal: 16, paddingTop: 24, paddingBottom: 28, gap: 10 },
  email: { fontSize: 18, minHeight: 54, writingDirection: 'ltr' },
  boxes: { flexDirection: 'row', justifyContent: 'center', gap: 8 },
  box: { width: 48, height: 58, borderRadius: 12, borderWidth: 1, borderColor: C.line, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center' },
  boxOn: { borderWidth: 2, borderColor: C.brand },
  digit: { fontSize: 25, fontWeight: '700', color: C.ink, lineHeight: 38 },
  hidden: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, opacity: 0.02, fontSize: 18 },
  foot: { paddingHorizontal: 16, paddingBottom: 16, paddingTop: 8 },
}));
