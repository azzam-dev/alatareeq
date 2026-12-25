import { useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { cityOf } from '../../../src/core/cities';
import type { LatLon } from '../../../src/core/geo';
import { engine } from '../services/engine';
import { searchPoint, type PlanPoint } from '../services/planner';
import { Btn } from './parts';
import { PickMap, type PickMapEvent } from './PickMap';
import { C, ROW, S } from './theme';

const RIYADH: LatLon = { lat: 24.7136, lon: 46.6753 };

/**
 * اختيار نقطة (الوجهة أو البداية): خريطة بس، عليها المحلات والمعالم، والبحث داخلها (طلب صاحب المشروع ٢٥ ديسمبر ٢٠٢٦). تضغط على محل
 * في الخريطة أو على نتيجة بحث، ثم تأكد. البحث بزر مو مع كل حرف: يصرف طلب Google واحد بالكثير.
 */
export function PointSheet({ title, action, near, onPick, onHere, onClose }: {
  title: string;
  /** زر التأكيد: «هذي وجهتي» */
  action: string;
  near: LatLon | null;
  onPick: (p: PlanPoint) => void;
  /** «موقعي الحالي» للبداية */
  onHere?: () => void;
  onClose: () => void;
}) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [pins, setPins] = useState<PlanPoint[]>([]);
  const [searches, setSearches] = useState(0);
  const [note, setNote] = useState<string | null>(null);
  const [picked, setPicked] = useState<PlanPoint | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [center] = useState(() => near ?? engine.position ?? RIYADH);
  const seen = useRef<LatLon>(center);

  const data = useMemo(() => ({
    center: [center.lat, center.lon] as [number, number],
    me: engine.position ? [engine.position.lat, engine.position.lon] as [number, number] : null,
    pins: pins.map((p) => ({ lat: p.lat, lon: p.lon, name: p.name })),
    picked: picked && !pins.includes(picked) ? [picked.lat, picked.lon] as [number, number] : null,
  }), [center, pins, picked]);

  const search = async () => {
    const q = text.trim();
    if (q.length < 2 || busy) return;
    setBusy(true);
    setNote(null);
    setPicked(null);
    const list = await searchPoint(q, seen.current);
    setBusy(false);
    if (!list) { setNote('ما قدرنا نبحث الحين. حرّك الخريطة واضغط على المكان.'); return; }
    if (!list.length) { setPins([]); setNote('ما لقيناه. اكتبه بشكل ثاني، أو اضغط عليه في الخريطة.'); return; }
    setPins(list);
    setSearches((n) => n + 1);
    if (list.length === 1) setPicked(list[0]);
  };

  const onEvent = (e: PickMapEvent) => {
    if (e.type === 'ready' || e.type === 'failed') setState(e.type);
    else if (e.type === 'moved') seen.current = { lat: e.lat, lon: e.lon };
    else if (e.type === 'pin') { setNote(null); setPicked(pins[e.i] ?? null); }
    else if (e.type === 'tap') {
      setNote(null);
      const p = { lat: e.lat, lon: e.lon };
      const city = cityOf(p) ?? undefined;
      setPicked({ ...p, name: e.name ?? 'نقطة على الخريطة', sub: city });
    }
  };

  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <View style={styles.page}>
        <PickMap data={data} fitKey={String(searches)} onEvent={onEvent} />

        <View style={styles.top} pointerEvents="box-none">
          <View style={styles.search}>
            <Pressable accessibilityRole="button" accessibilityLabel="إغلاق" onPress={onClose} hitSlop={10} style={styles.icon}><Text style={styles.iconText}>→</Text></Pressable>
            <TextInput
              style={styles.input} value={text} onChangeText={setText} onSubmitEditing={() => void search()} returnKeyType="search"
              placeholder={title} placeholderTextColor={C.sub} accessibilityLabel="بحث في الخريطة"
            />
            <Pressable accessibilityRole="button" accessibilityLabel="دوّر" onPress={() => void search()} disabled={busy} hitSlop={10} style={styles.icon}>
              {busy ? <ActivityIndicator color={C.brand} /> : <Text style={styles.iconText}>🔍</Text>}
            </Pressable>
          </View>
          {onHere && !picked && <View style={{ alignSelf: 'flex-end' }}><Btn title="◎ موقعي الحالي" onPress={onHere} /></View>}
          {note && <Text style={S.note} accessibilityRole="alert">{note}</Text>}
          {state === 'failed' && <Text style={S.note} accessibilityRole="alert">الخريطة ما فتحت. تأكد من النت، أو ابحث بالاسم فوق.</Text>}
        </View>

        {state === 'loading' && <ActivityIndicator color={C.brand} size="large" style={styles.wait} />}

        <View style={styles.bottom}>
          {picked ? (
            <>
              <View>
                <Text style={S.h2} numberOfLines={2}>{picked.name}</Text>
                {!!picked.sub && <Text style={S.sub} numberOfLines={1}>{picked.sub}</Text>}
              </View>
              <Btn title={action} kind="primary" onPress={() => onPick(picked)} />
            </>
          ) : state === 'failed' && pins.length ? (
            // بدون خريطة: النتايج قائمة
            pins.slice(0, 5).map((p, i) => <Btn key={`${p.lat},${p.lon},${i}`} title={p.sub ? `${p.name} · ${p.sub}` : p.name} onPress={() => setPicked(p)} />)
          ) : (
            <Text style={S.sub}>{pins.length ? 'اضغط على واحد من النتايج في الخريطة.' : 'اضغط على محل أو معلم في الخريطة، أو ابحث عنه فوق. قرّب عشان تطلع محلات أكثر.'}</Text>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: C.bg },
  top: { position: 'absolute', top: 0, left: 0, right: 0, padding: 12, paddingTop: 16, gap: 8 },
  search: {
    flexDirection: ROW, alignItems: 'center', backgroundColor: C.card, borderRadius: 14, borderWidth: 1, borderColor: C.line, paddingHorizontal: 6,
    shadowColor: '#000', shadowOpacity: 0.15, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, elevation: 4,
  },
  // ١٦ عشان Safari ما يقرّب الصفحة لحاله
  input: { flex: 1, minWidth: 0, fontSize: 16, color: C.ink, paddingVertical: 13, textAlign: 'right', writingDirection: 'rtl' },
  icon: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  iconText: { fontSize: 18, color: C.ink },
  wait: { position: 'absolute', top: '45%', alignSelf: 'center' },
  bottom: { padding: 16, paddingBottom: 28, gap: 10, backgroundColor: C.card, borderTopWidth: 1, borderTopColor: C.line },
});
