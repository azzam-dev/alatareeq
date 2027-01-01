import { ScrollView } from 'react-native';
import { ASKS_HAIKU } from '../services/itemPlaces';
import { CAN_SIGN_IN } from '../services/signInWays';
import { voiceSupported } from '../services/voiceInput';
import { GOOGLE_PRIVACY_URL, GOOGLE_TERMS_URL, openLink, OSM_URL, PRIVACY_URL, TERMS_URL } from '../links';
import { TEST_SENT } from '../testing/screens';
import { LinkBtn, Rows, ScreenHeader } from './parts';
import { Text } from './Text';
import { S } from './theme';

const GROUP = { marginTop: 18 };

/** «السياسة والقوانين» من الإعدادات (طلب صاحب المشروع ٣١ ديسمبر): المختصر هنا، والكامل في `public/privacy.html` و`public/terms.html` */
export function LegalScreen({ onBack }: { onBack: () => void }) {
  return (
    <ScrollView contentContainerStyle={S.scroll}>
      <ScreenHeader title="السياسة والقوانين" onBack={onBack} />

      <Text style={[S.h2, GROUP]}>وش نرسل من جوالك؟</Text>
      <Rows>
        {[...SENT, ...(voiceSupported ? [SENT_VOICE] : []), ...TEST_SENT].map((line) => <Text key={line} style={S.sub}>{line}</Text>)}
        <LinkBtn title="سياسة الخصوصية كاملة" onPress={() => openLink(PRIVACY_URL)} />
      </Rows>

      <Text style={[S.h2, GROUP]}>قوانين الاستخدام</Text>
      <Rows>
        {RULES.map((line) => <Text key={line} style={S.sub}>{line}</Text>)}
        <LinkBtn title="القوانين كاملة" onPress={() => openLink(TERMS_URL)} />
      </Rows>

      <Text style={[S.h2, GROUP]}>من وين المحلات والخرائط؟</Text>
      <Rows>
        <Text style={S.sub}>المحلات ووقت الطريق من خرائط Google، وتخضع لشروطه وسياسته.</Text>
        <LinkBtn title="شروط خرائط Google" onPress={() => openLink(GOOGLE_TERMS_URL)} />
        <LinkBtn title="سياسة خصوصية Google" onPress={() => openLink(GOOGLE_PRIVACY_URL)} />
        <LinkBtn title="الخرائط والطرق: © OpenStreetMap" onPress={() => openLink(OSM_URL)} />
      </Rows>
    </ScrollView>
  );
}

/** كل اللي يطلع من الجوال، كل حالة بسطر. نفس `privacy.html`، ومعه السيرفرات والمدد والحقوق */
const SENT = [
  ...(CAN_SIGN_IN ? ['حسابك: إيميلك، واسمك لو كتبته، وأغراضك واختياراتك. محفوظة في سيرفرنا في الهند لين تحذف حسابك.', 'وين رحت ومشاويرك ما تدخل حسابك.',
    'لو عندك عائلة: اسمك عندهم، والأغراض اللي تكتبها لهم، وإنك رايح تجيب غرض أو جبته وبأي يوم. أهلك يشوفونها، وما يشوفون مكانك ولا المحل ولا الساعة.'] : []),
  'وأنت تسوق أو تخطط مشوار: منطقتك التقريبية (مربع 1.5 كم) وأنواع المحلات اللي تحتاجها، مو أغراضك.',
  ...(ASKS_HAIKU ? ['لو كتبت غرض ما نعرفه: اسمه بس يروح لـClaude (من Anthropic) عشان نعرف وين ينباع، بدون اسمك ولا حسابك ولا مكانك. والكلمة ومحلها تنحفظ في قاموسنا، بدون مين كتبها.'] : []),
  'لو كتبت اسم محل: اسمه ومنطقتك (مربع 12 كم)، أو موقعك لو ما لقيناه فيها.',
  'لو بحثت في الخريطة: اللي كتبته وموقعك أو المكان اللي تدوّر حوله.',
  'في «رايح لوجهة»: بداية مشوارك ووجهتك ومحلاتك، عشان الطريق ووقته.',
  'لو كتبت للدعم: كلامك ونوعه ووقته، وبصمة من عنوان شبكتك، ومع «مشكلة» نوع جوالك. الدعم ما يعرف مين أنت إلا لو كتبت له.',
  'لو بلّغت الدعم إن محل مقفل: المحل ومكانه، وملاحظتك، وهل كنت عنده، ورقم عشوائي لجوالك، وبصمة من عنوان شبكتك.',
];
const SENT_VOICE = 'لو قلت غرضك بصوتك: متصفح جوالك يحوّله لكلام (ممكن عن طريق Apple أو Google)، وحنا ما نسجّله.';

/** أهم اللي في `terms.html` */
const RULES = [
  ...(CAN_SIGN_IN ? ['حافظ على حسابك: اللي يدخل فيه يشوف أغراضك. وتحذفه متى ما بغيت من الإعدادات.', 'رمز العائلة لأهلك بس، ولا تقبل إلا اللي تعرفه.'] : []),
  'الطريق أول: لا تمسك جوالك وأنت تسوق، والمرور واللوحات قبل أي تنبيه.',
  'التنبيه مساعدة مو ضمان: ممكن يتأخر أو ما يطلع.',
  'المحل ممكن يكون مقفل أو ما عنده غرضك، والدقايق تقديرية.',
  'لا تبلّغ إن محل مقفل نهائيًا إلا لو شفته: لو أكده الدعم ينشال عند الناس كلهم.',
];
