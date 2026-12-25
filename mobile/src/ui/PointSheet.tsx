import { useMemo, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { cityOf } from '../../../src/core/cities';
import type { LatLon } from '../../../src/core/geo';
import { engine } from '../services/engine';
import { findOnGoogle, findPlace, type PlanPoint } from '../services/planner';
import { Btn } from './parts';
import { PlanMap } from './PlanMap';
import { C, S } from './theme';

const RIYADH: LatLon = { lat: 24.7136, lon: 46.6753 };

/**
 * اختيار نقطة (الوجهة أو البداية): بالبحث، أو بلمسة على الخريطة. البحث بزر مو مع الكتابة: خدمة OpenStreetMap تمنع البحث مع كل حرف،
 * وGoogle يصرف طلب. لو OpenStreetMap ما لقى شي نسأل Google لحالنا.
 */
export function PointSheet({ title, near, onPick, onHere, onClose }: {
  title: string;
  near: LatLon | null;
  onPick: (p: PlanPoint) => void;
  /** «موقعي الحالي» للبداية */
  onHere?: () => void;
  onClose: () => void;
}) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<{ list: PlanPoint[]; google: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [onMap, setOnMap] = useState(false);
  const [tapped, setTapped] = useState<LatLon | null>(null);

  const search = async (google: boolean) => {
    const q = text.trim();
    if (q.length < 2 || busy) return;
    setBusy(true);
    setError(null);
    let list = google ? null : await findPlace(q);
    const osmDown = !google && list === null;
    let fromGoogle = google;
    if (!list?.length) {
      const more = await findOnGoogle(q);
      if (more) { list = more; fromGoogle = true; }
    }
    setBusy(false);
    // Google ما يرجّع الأحياء والشوارع (الدالة تقبل المحلات الشغالة بس)، فـ«ما لقيناه» هنا مو صحيحة
    if (!list || (osmDown && !list.length)) { setResults(null); setError('ما قدرنا نبحث الحين. حدد المكان على الخريطة.'); return; }
    setResults({ list, google: fromGoogle });
  };

  const center = near ?? engine.position ?? RIYADH;
  const map = useMemo(() => ({
    route: [], others: [], rough: false, from: null, to: tapped ? [tapped.lat, tapped.lon] as [number, number] : null, places: [], tap: true,
    center: [center.lat, center.lon] as [number, number],
  }), [tapped, center.lat, center.lon]);

  const useTapped = () => {
    if (!tapped) return;
    const city = cityOf(tapped);
    onPick({ ...tapped, name: city ? `نقطة على الخريطة · ${city}` : 'نقطة على الخريطة' });
  };

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="إغلاق" />
        <View style={styles.sheet}>
          <View style={styles.handle} />
          <Text style={S.h2}>{title}</Text>
          {onMap ? (
            <>
              <Text style={S.sub}>قرّب الخريطة والمس المكان.</Text>
              <View style={styles.map}>
                <PlanMap data={map} fitKey="pick" onTap={setTapped} />
              </View>
              <View style={S.row}>
                <Btn title="هذا المكان" kind="primary" onPress={useTapped} disabled={!tapped} flex />
                <Btn title="رجوع للبحث" onPress={() => setOnMap(false)} flex />
              </View>
            </>
          ) : (
            <>
              <TextInput
                autoFocus style={S.input} value={text} onChangeText={setText} onSubmitEditing={() => void search(false)}
                returnKeyType="search" placeholder="حي النرجس، أو اسم مطعم أو مول" placeholderTextColor={C.sub}
              />
              <View style={S.row}>
                <Btn title="دوّر" kind="primary" onPress={() => void search(false)} disabled={text.trim().length < 2 || busy} flex />
                <Btn title="حدد على الخريطة" onPress={() => setOnMap(true)} flex />
              </View>
              {onHere && <Btn title="◎ موقعي الحالي" onPress={onHere} />}
              {busy && <ActivityIndicator color={C.brand} />}
              {error && <Text style={S.note}>{error}</Text>}
              {results && !busy && (
                <ScrollView style={{ maxHeight: 280 }} keyboardShouldPersistTaps="handled">
                  {results.list.length === 0 && <Text style={S.sub}>ما لقيناه. اكتبه بشكل ثاني، أو حدده على الخريطة.</Text>}
                  {results.list.map((p, i) => (
                    <Pressable
                      key={`${p.lat},${p.lon},${i}`} accessibilityRole="button" onPress={() => onPick(p)}
                      style={({ pressed }) => [styles.result, i > 0 && styles.line, pressed && { opacity: 0.6 }]}
                    >
                      <Text style={[S.text, { fontWeight: '600' }]}>{p.name}</Text>
                      {!!p.sub && <Text style={S.sub} numberOfLines={1}>{p.sub}</Text>}
                    </Pressable>
                  ))}
                </ScrollView>
              )}
              {results && !busy && !results.google && (
                <Btn title="مو موجود؟ دوّر في Google" kind="ghost" onPress={() => void search(true)} />
              )}
            </>
          )}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.3)' },
  sheet: {
    backgroundColor: C.bg, borderTopLeftRadius: 22, borderTopRightRadius: 22,
    paddingHorizontal: 16, paddingTop: 10, paddingBottom: 28, gap: 12,
  },
  handle: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: C.line, marginBottom: 4 },
  map: { height: 380, borderRadius: 14, overflow: 'hidden', borderWidth: 1, borderColor: C.line },
  result: { paddingVertical: 10 },
  line: { borderTopWidth: 1, borderTopColor: C.line },
});
