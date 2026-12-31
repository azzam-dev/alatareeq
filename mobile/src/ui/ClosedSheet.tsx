import { useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, View } from 'react-native';
import { useBack } from '../services/back';
import { Btn, useCalm } from './parts';
import { Text, TextInput } from './Text';
import { C, S, sheet } from './theme';

const NOTE_MAX = 200;

/** بلاغ «مقفل نهائيًا» للدعم، ومعه ملاحظة لو يبي. المحل يبقى لين يرد الدعم (`services/closedPlaces.ts`) */
export function ClosedSheet({ name, onClose, onSend }: { name: string; onClose: () => void; onSend: (note: string) => void }) {
  useBack(onClose);
  const [note, setNote] = useState('');
  const calm = useCalm(name);
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="إغلاق" />
        <View style={styles.sheet}>
          <View style={styles.handle} />
          <View style={{ gap: 4 }}>
            <Text style={[S.h2, { fontSize: 21, lineHeight: 30 }]}>{`${name} مقفل نهائيًا؟`}</Text>
            <Text style={S.sub}>الدعم يتأكد، وإذا صح يشيله.</Text>
          </View>
          <TextInput
            style={[S.input, styles.note]} value={note} onChangeText={setNote} multiline maxLength={NOTE_MAX}
            placeholder="شي يفيد الدعم؟ (اختياري)" placeholderTextColor={C.sub} accessibilityLabel="ملاحظة للدعم"
          />
          <View style={S.row}>
            <Btn title="أرسل للدعم" kind="primary" flex onPress={calm(() => onSend(note))} />
            <Btn title="رجوع" flex onPress={onClose} />
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = sheet(() => ({
  backdrop: { flex: 1, backgroundColor: C.shade },
  sheet: {
    backgroundColor: C.sheet, borderTopLeftRadius: 22, borderTopRightRadius: 22,
    paddingHorizontal: 16, paddingTop: 10, paddingBottom: 28, gap: 12,
  },
  handle: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: C.line, marginBottom: 4 },
  note: { minHeight: 76, textAlignVertical: 'top' },
}));
