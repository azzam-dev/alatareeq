import { useState } from 'react';
import { Pressable } from 'react-native';
import { CAN_NOTIFY, requestNotifications } from '../services/device';
import { engine } from '../services/engine';
import { LOCKED_ALERTS } from '../services/driveLocation';
import { openLink, PRIVACY_URL } from '../links';
import { store } from '../state/store';
import { board, Board, Go, Later, SAY } from './Board';
import { Text } from './Text';

/** الترحيب خطوتين: وش الفكرة، والصلاحيات. وبعده «تبي جولة سريعة؟» (`TourScreen`). `start`: 1 لو شاشة الدخول قالت الفكرة قبلنا */
export function Onboarding({ start = 0 }: { start?: 0 | 1 }) {
  const [step, setStep] = useState<number>(start);

  const finish = () => store.set((s) => ({ ...s, onboarded: true }));

  const askPermissions = async () => {
    if (CAN_NOTIFY) await requestNotifications();
    await engine.startGps();
    finish();
  };

  if (step === 0) return <Board title="عالطريق" say={SAY} foot={<Go title="التالي" onPress={() => setStep(1)} />} />;
  return (
    <Board
      title={CAN_NOTIFY ? 'نحتاج منك شيئين' : 'نحتاج منك شي واحد'}
      onBack={start < 1 ? () => setStep(0) : undefined}
      foot={
        <>
          <Go title={CAN_NOTIFY ? 'اسمح بالصلاحيات' : 'اسمح بالموقع'} onPress={() => void askPermissions()} />
          <Later title="بعدين" onPress={finish} />
        </>
      }
    >
      <Text style={board.strong}>موقعك</Text>
      <Text style={board.say}>{LOCKED_ALERTS ? 'عشان نعرف وش قدامك وأنت تسوق، حتى والشاشة مقفلة.' : 'عشان نعرف وش قدامك، والتطبيق مفتوح بس.'}</Text>
      {CAN_NOTIFY && (
        <>
          <Text style={board.strong}>الإشعارات</Text>
          <Text style={board.say}>عشان يوصلك التنبيه وترد عليه بضغطة.</Text>
        </>
      )}
      {/* نظام حماية البيانات: السياسة قدامه قبل ما نقرا موقعه */}
      <Pressable accessibilityRole="button" onPress={() => openLink(PRIVACY_URL)} hitSlop={10} style={{ marginTop: 6, alignSelf: 'flex-end' }}>
        <Text style={[board.say, { fontSize: 15, textDecorationLine: 'underline' }]}>سياسة الخصوصية</Text>
      </Pressable>
    </Board>
  );
}
