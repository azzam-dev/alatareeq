import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { account, useAccount } from '../services/account';
import { showNotice } from '../services/device';
import { useSupport } from '../services/supportChat';
import { formatWhen } from './format';
import { Btn, ConfirmBox, DangerLink, LinkBtn, Rows, ScreenHeader } from './parts';
import { Text, TextInput } from './Text';
import { C, S } from './theme';

/** `wipe`: يمسح كل شي في الجوال، نفس «احذف كل بياناتي» في الإعدادات */
export function AccountScreen({ onBack, wipe }: { onBack: () => void; wipe: () => void }) {
  const { user, at, pending, busy } = useAccount();
  const { tickets } = useSupport();
  const [sure, setSure] = useState<'leave' | 'chat' | 'delete' | null>(null);
  /** يكتب اسمه. `null` = ما يعدّل */
  const [name, setName] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  if (!user) return null;

  const rename = async () => {
    const next = name?.trim();
    if (!next || saving) return;
    setSaving(true);
    const problem = await account.rename(next);
    setSaving(false);
    if (problem) showNotice('ما انحفظ اسمك', problem); else setName(null);
  };

  const leave = async () => { if (!(await account.leave())) setSure('leave'); };
  /** الخروج يمسح محادثة الدعم: مربوطة بالجوال مو بالحساب، واللي يدخل بعده ما يشوفها */
  const askLeave = () => { if (tickets.length) setSure('chat'); else void leave(); };
  const remove = async () => {
    setSure(null);
    const problem = await account.remove();
    if (problem) showNotice('ما انحذف حسابك', problem);
    else wipe();
  };

  return (
    <ScrollView contentContainerStyle={S.scroll}>
      <ScreenHeader title="حسابك" onBack={onBack} />
      <Rows>
        {name === null ? (
          <View style={[S.row, { justifyContent: 'space-between' }]}>
            <View style={{ flex: 1 }}>
              {user.name !== '' && <Text style={[S.text, { fontWeight: '600' }]}>{user.name}</Text>}
              <Text style={S.sub}>{user.email}</Text>
            </View>
            <LinkBtn title={user.name ? 'غيّر الاسم' : 'اكتب اسمك'} onPress={() => setName(user.name)} />
          </View>
        ) : (
          <View style={{ gap: 10 }}>
            <TextInput style={S.input} value={name} onChangeText={setName} maxLength={40} autoFocus autoComplete="name" placeholder="اسمك" placeholderTextColor={C.sub} accessibilityLabel="اسمك" onSubmitEditing={() => void rename()} />
            <View style={S.row}>
              <Btn title={saving ? 'لحظة…' : 'احفظ'} kind="primary" flex locked={!name.trim()} disabled={saving} onPress={() => void rename()} />
              <Btn title="رجوع" flex onPress={() => setName(null)} />
            </View>
          </View>
        )}
        <>
          <Text style={S.text}>{pending || !at ? 'فيه أغراض ما وصلت حسابك.' : 'أغراضك محفوظة في حسابك.'}</Text>
          {pending || !at
            ? <LinkBtn title="احفظها الحين" onPress={() => void account.syncNow().then((ok) => { if (!ok) showNotice('ما وصلت', 'شيّك على النت وجرّب.'); })} />
            : <Text style={S.sub}>آخر مرة: {formatWhen(at)}</Text>}
        </>
        <LinkBtn title={busy === 'out' ? 'لحظة…' : 'اطلع من حسابك'} onPress={askLeave} />
      </Rows>
      <View style={{ marginTop: 18 }}><DangerLink title={busy === 'delete' ? 'لحظة…' : 'احذف حسابي'} onPress={() => setSure('delete')} /></View>

      {sure === 'leave' && (
        <ConfirmBox
          title="فيه أغراض ما وصلت حسابك" note="لو طلعت الحين تضيع." action="اطلع" onCancel={() => setSure(null)}
          onConfirm={() => { setSure(null); void account.leave(true); }}
        />
      )}
      {sure === 'chat' && (
        <ConfirmBox
          title="تطلع من حسابك؟" note="أغراضك تبقى في حسابك، ومحادثتك مع الدعم تنحذف." action="اطلع" onCancel={() => setSure(null)}
          onConfirm={() => { setSure(null); void leave(); }}
        />
      )}
      {sure === 'delete' && (
        <ConfirmBox
          title="نحذف حسابك وكل أغراضك؟" note="من عندنا ومن هالجوال، وما ترجع." action="احذف" onCancel={() => setSure(null)} onConfirm={() => void remove()}
        />
      )}
    </ScrollView>
  );
}
