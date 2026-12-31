import { useState } from 'react';
import { ScrollView } from 'react-native';
import { account, useAccount } from '../services/account';
import { showNotice } from '../services/device';
import { formatWhen } from './format';
import { ConfirmBox, DangerLink, LinkBtn, Rows, ScreenHeader } from './parts';
import { Text } from './Text';
import { S } from './theme';

/** `wipe`: يمسح كل شي في الجوال، نفس «احذف كل بياناتي» في الإعدادات */
export function AccountScreen({ onBack, wipe }: { onBack: () => void; wipe: () => void }) {
  const { user, at, pending, busy } = useAccount();
  const [sure, setSure] = useState<'leave' | 'delete' | null>(null);
  if (!user) return null;

  const leave = async () => { if (!(await account.leave())) setSure('leave'); };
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
        <>
          {user.name !== '' && <Text style={[S.text, { fontWeight: '600' }]}>{user.name}</Text>}
          <Text style={S.sub}>{user.email}</Text>
        </>
        <>
          <Text style={S.text}>{pending || !at ? 'فيه أغراض ما وصلت حسابك.' : 'أغراضك محفوظة في حسابك.'}</Text>
          {pending || !at
            ? <LinkBtn title="احفظها الحين" onPress={() => void account.syncNow().then((ok) => { if (!ok) showNotice('ما وصلت', 'شيّك على النت وجرّب.'); })} />
            : <Text style={S.sub}>آخر مرة: {formatWhen(at)}</Text>}
        </>
        <LinkBtn title={busy === 'out' ? 'لحظة…' : 'اطلع من حسابك'} onPress={() => void leave()} />
        <DangerLink title={busy === 'delete' ? 'لحظة…' : 'احذف حسابي'} onPress={() => setSure('delete')} />
      </Rows>

      {sure === 'leave' && (
        <ConfirmBox
          title="فيه أغراض ما وصلت حسابك" note="لو طلعت الحين تضيع." action="اطلع" onCancel={() => setSure(null)}
          onConfirm={() => { setSure(null); void account.leave(true); }}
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
