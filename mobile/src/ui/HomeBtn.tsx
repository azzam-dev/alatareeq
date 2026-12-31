import { showNotice } from '../services/device';
import { CAN_SIGN_IN } from '../services/googleSignIn';
import { dismissHome, installApp, useHomeScreen } from '../services/homeScreen';
import { LinkBtn } from './parts';

/** Safari ما يسمح نضيفه بزر، فنقول له كيف. والتطبيق على الشاشة له ذاكرة لحاله في iPhone */
const HOW = 'اضغط زر المشاركة في Safari، ثم «إضافة إلى الشاشة الرئيسية».\n';
const THERE = CAN_SIGN_IN ? 'وادخل بحسابك فيه، تلقى أغراضك.' : 'أغراضك اللي هنا ما تنتقل له، فاكتبها فيه.';

export function HomeBtn() {
  const { state } = useHomeScreen();
  if (state === 'prompt') return <LinkBtn title="ثبّته" onPress={() => { dismissHome(); installApp(); }} />;
  return <LinkBtn title="كيف؟" onPress={() => { showNotice('عالطريق على شاشتك', HOW + THERE); dismissHome(); }} />;
}
