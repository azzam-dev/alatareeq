import { Pressable, View } from 'react-native';
import { openLink, PRIVACY_URL, TERMS_URL } from '../links';
import { account, useAccount } from '../services/account';
import { board, Board, Go, Later, Pitch } from './Board';
import { useCalm } from './parts';
import { Text } from './Text';
import { C, ROW, sheet } from './theme';

/**
 * أول شاشة في التطبيق (طلب صاحب المشروع ٣١ ديسمبر: «ابيه يكون على شكل برنامج من تسجيل دخول وغيره»). الدخول اختياري: أبل ترفض تطبيق يجبر على
 * حساب وهو ما يحتاجه (5.1.1). زر Google تبيه Google بشعارها الرسمي من ملفها (`branding-guidelines`)، ينضاف قبل الرفع على الموقع الرسمي.
 */
export function SignInScreen() {
  const { busy, problem } = useAccount();
  const calm = useCalm('signin');
  const going = busy === 'in';
  return (
    <Board
      foot={
        <>
          {problem && <Text style={styles.problem} accessibilityRole="alert">{problem}</Text>}
          <Go title={going ? 'لحظة…' : 'الدخول بحساب Google'} busy={going} onPress={calm(account.google)} />
          <Later title="دخول بدون حساب" onPress={calm(account.withoutAccount)} />
          <View style={styles.legal}>
            <Text style={styles.small}>بدخولك توافق على</Text>
            <SmallLink title="القوانين" url={TERMS_URL} />
            <Text style={styles.small}>و</Text>
            <SmallLink title="سياسة الخصوصية" url={PRIVACY_URL} />
          </View>
        </>
      }
    >
      <Pitch />
      <Text style={[board.say, { color: C.sand }]}>وبحسابك تلقاها لو غيّرت جوالك.</Text>
    </Board>
  );
}

function SmallLink({ title, url }: { title: string; url: string }) {
  return (
    <Pressable accessibilityRole="link" onPress={() => openLink(url)} hitSlop={10}>
      <Text style={[styles.small, { textDecorationLine: 'underline' }]}>{title}</Text>
    </Pressable>
  );
}

const styles = sheet(() => ({
  problem: { color: C.on, fontSize: 16, lineHeight: 26, fontWeight: '600', textAlign: 'center', writingDirection: 'rtl', marginBottom: 10 },
  legal: { flexDirection: ROW, flexWrap: 'wrap', justifyContent: 'center', gap: 4, marginTop: 14 },
  small: { color: C.on, fontSize: 13, lineHeight: 22, writingDirection: 'rtl' },
}));
