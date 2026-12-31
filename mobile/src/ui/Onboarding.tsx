import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { CAN_NOTIFY, requestNotifications } from '../services/device';
import { engine } from '../services/engine';
import { LOCKED_ALERTS } from '../services/driveLocation';
import { openLink, PRIVACY_URL } from '../links';
import { store } from '../state/store';
import { DEMO as TRY } from '../testing/screens';
import { AlertCard } from './AlertCard';
import { board, Board, Go, Later, Pitch } from './Board';
import { Text } from './Text';

const DEMO = {
  id: 'demo', kind: 'pass' as const, title: 'صيدلية', distanceText: '700 م',
  sub: 'دواء، شامبو · +2 د', reminderIds: [], createdAt: 0,
};

/** الترحيب لوحة طريق وحدة، ثلاث خطوات: وش الفكرة، والصلاحيتين، والبداية. `start`: 1 لو شاشة الدخول قالت الفكرة قبلنا */
export function Onboarding({ start = 0 }: { start?: 0 | 1 }) {
  const [step, setStep] = useState<number>(start);

  const finish = (samples: boolean) => {
    if (samples && store.get().reminders.length === 0) TRY?.start();
    store.set((s) => ({ ...s, onboarded: true }));
  };

  const askPermissions = async () => {
    if (CAN_NOTIFY) await requestNotifications();
    await engine.startGps();
    setStep(2);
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
              <Later title="بعدين" onPress={() => setStep(2)} />
            </>
          )}
          {step === 2 && (
            <>
              <Go title={TRY?.go ?? 'ابدأ'} onPress={() => finish(true)} />
              {TRY && <Later title={TRY.later} onPress={() => finish(false)} />}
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

      {step === 2 && (
        <>
          <Text style={board.head}>{TRY?.head ?? 'كذا ينبهك'}</Text>
          <Text style={board.say}>{TRY?.say ?? 'لو قرّبت من محل فيه غرضك:'}</Text>
          <View style={{ marginTop: 10, pointerEvents: 'none' }}><AlertCard alert={DEMO} /></View>
        </>
      )}
    </Board>
  );
}
