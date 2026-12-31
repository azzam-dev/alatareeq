import { useEffect, useState, type ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { account } from '../services/account';
import { copyLink } from '../services/device';
import { family, useFamily, type Joined } from '../services/family';
import { offline, type FamilyPage } from './FamilyNotes';
import { Btn, ConfirmBox, DangerLink, LinkBtn, NavRow, Panel, ScreenHeader, ToggleRow } from './parts';
import { Text, TextInput } from './Text';
import { C, S, sheet } from './theme';

/** ينقال قبل ما يسوي عائلة أو يدخلها: أسماؤهم تبان لبعض (قرار صاحب المشروع)، ومكانهم لا */
const SEEN = 'أهلك يشوفون إذا رحت تجيب غرض وإذا جبته. ما يشوفون مكانك.';
const WHY: Record<Exclude<Joined, 'ok' | 'down'>, string> = {
  wrong: 'الرمز غلط أو انتهى. اطلب منهم رمز جديد.', wait: 'محاولات كثيرة. جرّب بكرة.', full: 'العائلة كاملة، عشرة بالكثير.', have: 'عندك عائلة من قبل.',
};
const digits = (s: string) => s.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660)).replace(/\D/g, '').slice(0, 6);
const spaced = (c: string) => (c.length > 3 ? `${c.slice(0, 3)} ${c.slice(3)}` : c);

/** صفحات العائلة: تسوّيها، ورمزها، والدخول برمز، و«أهل البيت». شي واحد في كل صفحة */
export function FamilyScreen({ page, onPage, onBack }: { page: FamilyPage; onPage: (p: FamilyPage) => void; onBack: () => void }) {
  if (page === 'create') return <Create onBack={onBack} onDone={() => onPage('code')} />;
  if (page === 'join') return <Join onBack={onBack} />;
  if (page === 'code') return <Code onBack={onBack} />;
  return <People onBack={onBack} onCode={() => onPage('code')} />;
}

function Page({ title, onBack, foot, children }: { title: string; onBack: () => void; foot?: ReactNode; children: ReactNode }) {
  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={S.scroll} keyboardShouldPersistTaps="handled">
        <ScreenHeader title={title} onBack={onBack} />
        {children}
      </ScrollView>
      {foot && <View style={styles.foot}>{foot}</View>}
    </KeyboardAvoidingView>
  );
}

function NameField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <>
      <Text style={S.h2}>اسمك عندهم</Text>
      <TextInput style={S.input} value={value} onChangeText={onChange} maxLength={20} accessibilityLabel="اسمك عندهم" placeholder="مثال: سارة" placeholderTextColor={C.sub} />
    </>
  );
}

const myName = () => (account.get().user?.name ?? '').slice(0, 20);

function Create({ onBack, onDone }: { onBack: () => void; onDone: () => void }) {
  const [name, setName] = useState(myName);
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    const ok = await family.create(name.trim());
    setBusy(false);
    if (ok) onDone(); else offline();
  };
  return (
    <Page title="سوّ عائلة" onBack={onBack} foot={<Btn title={busy ? 'لحظة…' : 'سوّها'} kind="primary" disabled={busy || !name.trim()} onPress={() => void go()} />}>
      <NameField value={name} onChange={setName} />
      <Text style={S.sub}>{SEEN}</Text>
    </Page>
  );
}

function Join({ onBack }: { onBack: () => void }) {
  const [code, setCode] = useState('');
  const [name, setName] = useState(myName);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const go = async () => {
    setBusy(true);
    const r = await family.join(code, name.trim());
    setBusy(false);
    if (r === 'ok') onBack();
    else if (r === 'down') offline();
    else setProblem(WHY[r]);
  };
  return (
    <Page title="عندي رمز" onBack={onBack} foot={<Btn title={busy ? 'لحظة…' : 'ادخل'} kind="primary" disabled={busy || code.length < 6 || !name.trim()} onPress={() => void go()} />}>
      <Text style={S.h2}>الرمز</Text>
      <TextInput
        style={[S.input, styles.code]} value={spaced(code)} onChangeText={(v) => { setCode(digits(v)); setProblem(null); }} autoFocus
        inputMode="numeric" keyboardType="number-pad" autoComplete="off" accessibilityLabel="الرمز" placeholder="000 000" placeholderTextColor={C.line}
      />
      {problem && <Text style={S.note} accessibilityRole="alert">{problem}</Text>}
      <NameField value={name} onChange={setName} />
      <Text style={S.sub}>{SEEN}</Text>
    </Page>
  );
}

function Code({ onBack }: { onBack: () => void }) {
  const f = useFamily();
  const [sent, setSent] = useState<'copied' | 'failed' | null>(null);
  const [failed, setFailed] = useState(false);
  const code = f.code && f.code.until > Date.now() ? f.code.text : null;
  const make = async () => { setFailed(false); if (!(await family.newCode())) setFailed(true); };
  // الرمز ينعرض من الجوال اللي طلّعه. جوال ثاني، أو وقف: رمز جديد
  useEffect(() => { if (!code) void make(); }, []);
  const share = async () => {
    const message = `ادخل معنا مذكرة العائلة في عالطريق: افتح «العائلة» ثم «عندي رمز»، واكتب ${spaced(code!)}`;
    try {
      if (Platform.OS === 'web' && navigator.share) { await navigator.share({ text: message }); return; }
    } catch { return; /* قفل نافذة المشاركة */ }
    setSent((await copyLink(message)) ? 'copied' : 'failed');
  };
  return (
    <Page title="العائلة" onBack={onBack} foot={<Btn title={sent === 'copied' ? '✓ انتسخ' : 'أرسل الرمز'} kind="primary" disabled={!code} onPress={() => void share()} />}>
      <View style={styles.big}>
        <Text style={[S.h2, { textAlign: 'center' }]}>رمز عائلتك</Text>
        {failed && !code ? <Btn title="ما وصلنا. جرّب مرة ثانية" onPress={() => void make()} /> : <Text style={styles.number} selectable>{code ? spaced(code) : '··· ···'}</Text>}
        <Text style={[S.sub, { textAlign: 'center' }]}>أرسله لأهلك، ويكتبونه في التطبيق. يشتغل يوم واحد.</Text>
        {sent === 'failed' && <Text style={[S.sub, { textAlign: 'center' }]}>المتصفح ما سمح بالنسخ. انسخ الرقم من فوق.</Text>}
      </View>
    </Page>
  );
}

function People({ onBack, onCode }: { onBack: () => void; onCode: () => void }) {
  const f = useFamily();
  const [name, setName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [drop, setDrop] = useState<{ id: string; name: string } | null>(null);
  const [leaving, setLeaving] = useState(false);
  // انشال من العائلة والصفحة مفتوحة
  useEffect(() => { if (f.state !== 'in') onBack(); }, [f.state]);
  const run = async (what: () => Promise<boolean>) => { setBusy(true); const ok = await what(); setBusy(false); if (!ok) offline(); return ok; };
  const rename = async () => { if (name?.trim() && await run(() => family.rename(name.trim()))) setName(null); };
  return (
    <Page title="أهل البيت" onBack={onBack}>
      {f.asking.map((a) => (
        <View key={a.id} style={S.card}>
          <Text style={[S.text, { fontWeight: '600' }]}>طلب دخول: {a.name}</Text>
          <Text style={S.sub}>اقبل اللي تعرفه بس.</Text>
          <View style={S.row}>
            <Btn title="اقبل" kind="primary" flex disabled={busy} onPress={() => void run(() => family.accept(a.id))} />
            <Btn title="لا" flex disabled={busy} onPress={() => void run(() => family.drop(a.id))} />
          </View>
        </View>
      ))}
      <Panel>
        {f.members.map((m) => (m.me && name !== null ? (
          <View key={m.id} style={S.row}>
            <TextInput style={[S.input, { flex: 1 }]} value={name} onChangeText={setName} maxLength={20} autoFocus accessibilityLabel="اسمك عندهم" />
            <LinkBtn title="احفظ" onPress={() => void rename()} />
          </View>
        ) : (
          <View key={m.id} style={[S.row, { justifyContent: 'space-between' }]}>
            <Text style={[S.text, { fontWeight: '600', flex: 1 }]}>{m.name}{m.me && <Text style={S.sub}>  أنت</Text>}</Text>
            {m.me ? <LinkBtn title="غيّر" onPress={() => setName(m.name)} /> : f.owner && <DangerLink title="شيل" onPress={() => setDrop(m)} />}
          </View>
        )))}
      </Panel>
      {f.owner && <Panel><NavRow title="أضف واحد" onPress={onCode} /></Panel>}
      <Panel><ToggleRow label="نبهني بالمستعجل" value={f.urgentOn} onChange={family.setUrgentOn} /></Panel>
      <View style={{ marginTop: 18 }}><DangerLink title="اطلع من العائلة" onPress={() => setLeaving(true)} /></View>
      {drop && (
        <ConfirmBox
          title={`تشيل ${drop.name}؟`} note="ما يشوف المذكرة بعدها. واللي كتبه يبقى." action="شيل" onCancel={() => setDrop(null)}
          onConfirm={() => { const { id } = drop; setDrop(null); void run(() => family.drop(id)); }}
        />
      )}
      {leaving && (
        <ConfirmBox
          title="تطلع من العائلة؟" action="اطلع" onCancel={() => setLeaving(false)}
          note={f.members.length < 2 ? 'ما فيها غيرك، فتنحذف المذكرة.' : 'المذكرة تبقى لأهلك، واسمك ينشال منها.'}
          onConfirm={() => { setLeaving(false); void run(family.leave); }}
        />
      )}
    </Page>
  );
}

const styles = sheet(() => ({
  foot: { paddingHorizontal: 16, paddingTop: 10, paddingBottom: 16 },
  code: { fontSize: 26, letterSpacing: 4, textAlign: 'center', writingDirection: 'ltr' },
  big: { alignItems: 'center', gap: 10, paddingTop: 70 },
  number: { fontSize: 46, lineHeight: 60, fontWeight: '700', letterSpacing: 4, color: C.brand, writingDirection: 'ltr' },
}));
