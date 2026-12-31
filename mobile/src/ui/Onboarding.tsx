import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { CAN_NOTIFY, requestNotifications } from '../services/device';
import { engine } from '../services/engine';
import { LOCKED_ALERTS } from '../services/driveLocation';
import { openLink, PRIVACY_URL } from '../links';
import { store } from '../state/store';
import { board, Board, Go, Later, Pitch } from './Board';
import { Text } from './Text';

/** الترحيب لوحة طريق وحدة، خطوتين: وش الفكرة، والصلاحيات. وبعده «تبي جولة سريعة؟» (`TourScreen`). `start`: 1 لو شاشة التسجيل قالت الفكرة قبلنا */
export function Onboarding({ start = 0 }: { start?: 0 | 1 }) {
  const [step, setStep] = useState<number>(start);

  const finish = () => store.set((s) => ({ ...s, onboarded: true }));

  const askPermissions = async () => {
    if (CAN_NOTIFY) await requestNotifications();
    await engine.startGps();
    finish();
  };

  return (
    <Board
      onBack={step > start ? () => setStep(step - 1) : undefined}
      foot={
        <>
          {step === 0 && <Go title="التالي" onPress={() => setStep(1)} />}
          {step === 1 && (
            <>
              <Go title={CAN_NOTIFY ? 'اسمح بالصلاحيات' : 'اسمح بالموقع'} onPress={() => void askPermissions()} />
              <Later title="بعدين" onPress={finish} />
            </>
          )}
        </>
      }
    >
      {step === 0 && <Pitch />}

      {step === 1 && (
        <>
          <Text style={board.head}>{CAN_NOTIFY ? 'نحتاج منك شيئين' : 'نحتاج منك شي واحد'}</Text>
          <View style={board.rule} />
          <Text style={board.strong}>موقعك</Text>
          <Text style={board.say}>{LOCKED_ALERTS ? 'عشان نعرف وش قدامك وأنت تسوق، حتى والشاشة مقفلة.' : 'عشان نعرف وش قدامك، والتطبيق مفتوح بس.'}</Text>
          {CAN_NOTIFY && (
            <>
              <View style={board.rule} />
              <Text style={board.strong}>الإشعارات</Text>
              <Text style={board.say}>عشان يوصلك التنبيه وترد عليه بضغطة.</Text>
            </>
          )}
          {/* نظام حماية البيانات: السياسة قدامه قبل ما نقرا موقعه */}
          <Pressable accessibilityRole="button" onPress={() => openLink(PRIVACY_URL)} hitSlop={10} style={{ marginTop: 10 }}>
            <Text style={[board.say, { textDecorationLine: 'underline' }]}>سياسة الخصوصية</Text>
          </Pressable>
        </>
      )}
    </Board>
  );
}
