import { useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, View } from 'react-native';
import { cityOf } from '../../../src/core/cities';
import type { LatLon } from '../../../src/core/geo';
import type { MapPlace } from '../../../src/core/mapPlaces';
import { dots, tellApart } from '../../../src/core/readableName';
import { useBack } from '../services/back';
import { engine } from '../services/engine';
import { placesIn } from '../services/mapPlaces';
import { searchPoint, type PlanPoint } from '../services/planner';
import { Btn } from './parts';
import { PickMap } from './PickMap';
import type { PickMapEvent } from './pickMapHtml';
import { Text, TextInput } from './Text';
import { C, ROW, S, sheet } from './theme';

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
  useBack(onClose);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [pins, setPins] = useState<PlanPoint[]>([]);
  const [searches, setSearches] = useState(0);
  const [note, setNote] = useState<string | null>(null);
  const [picked, setPicked] = useState<PlanPoint | null>(null);
  const [places, setPlaces] = useState<MapPlace[]>([]);
  /** وش نقول عن المحلات: `far` = قرّب، و`off` = ما وصلت */
  const [shops, setShops] = useState<'loading' | 'ok' | 'far' | 'off'>('loading');
  const [failed, setFailed] = useState(false);
  const turn = useRef(0);
  const [center] = useState(() => near ?? engine.position ?? RIYADH);
  const seen = useRef<LatLon>(center);

  const data = useMemo(() => ({
    center: [center.lat, center.lon] as [number, number],
    me: engine.position ? [engine.position.lat, engine.position.lon] as [number, number] : null,
    places,
    pins: pins.map((p) => ({ lat: p.lat, lon: p.lon, name: p.name })),
    chosen: picked ? pins.indexOf(picked) : -1,
    picked: picked && !pins.includes(picked) ? [picked.lat, picked.lon] as [number, number] : null,
  }), [center, places, pins, picked]);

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
    if (e.type === 'failed') { setFailed(true); return; }
    if (e.type === 'view') {
      const v = e.view;
      seen.current = { lat: (v.south + v.north) / 2, lon: (v.west + v.east) / 2 };
      const mine = ++turn.current;
      void placesIn(v).then((list) => {
        if (mine !== turn.current) return;
        if (list) setPlaces(list);
        setShops(!list ? 'off' : list.length ? 'ok' : v.zoom < 15 ? 'far' : 'ok');
      });
      return;
    }
    setNote(null);
    if (e.type === 'pin') { setPicked(pins[e.i] ?? null); return; }
    const p = { lat: e.lat, lon: e.lon };
    const city = cityOf(p) ?? '';
    if (e.type === 'place') setPicked({ ...p, name: e.name, sub: [e.kind, city].filter(Boolean).join(' · ') });
    else setPicked({ ...p, name: 'نقطة على الخريطة', sub: city });
  };

  const hint = pins.length ? 'اضغط على واحد من النتايج في الخريطة.'
    : shops === 'far' ? 'قرّب الخريطة عشان تطلع المحلات.'
      : shops === 'off' ? 'أسماء المحلات ما وصلت. ابحث فوق، أو اضغط على المكان.'
        : 'اضغط على محل أو معلم في الخريطة، أو ابحث عنه فوق.';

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
          {onHere && !picked && <View style={styles.here}><Btn title="◎ موقعي الحالي" onPress={onHere} /></View>}
          {note && <Text style={S.note} accessibilityRole="alert">{note}</Text>}
          {failed && <Text style={S.note} accessibilityRole="alert">الخريطة ما فتحت. تأكد من النت، أو ابحث بالاسم فوق.</Text>}
        </View>

        {shops === 'loading' && !failed && <ActivityIndicator color={C.brand} size="large" style={styles.wait} />}

        <View style={styles.bottom}>
          {picked ? (
            <>
              <View>
                <Text style={S.h2} numberOfLines={2}>{picked.name}</Text>
                {!!picked.sub && <Text style={S.sub} numberOfLines={1}>{picked.sub}</Text>}
              </View>
              <Btn title={action} kind="primary" onPress={() => onPick(picked)} />
            </>
          ) : failed && pins.length ? (
            // بدون خريطة: النتايج قائمة
            tellApart(pins.slice(0, 5).map((p) => dots(p.name, p.sub))).map((name, i) => <Btn key={`${i}-${name}`} title={name} onPress={() => setPicked(pins[i])} />)
          ) : (
            <Text style={S.sub}>{hint}</Text>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = sheet(() => ({
  page: { flex: 1, backgroundColor: C.bg },
  top: { position: 'absolute', top: 0, left: 0, right: 0, padding: 12, paddingTop: 16, gap: 8 },
  search: {
    flexDirection: ROW, alignItems: 'center', backgroundColor: C.card, borderRadius: 14, borderWidth: 1, borderColor: C.line, paddingHorizontal: 6,
    shadowColor: C.shadow, shadowOpacity: 0.15, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, elevation: 4,
  },
  // ١٦ عشان Safari ما يقرّب الصفحة لحاله
  input: { flex: 1, minWidth: 0, fontSize: 16, color: C.ink, paddingVertical: 13, textAlign: 'right', writingDirection: 'rtl' },
  icon: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  // فوق الخريطة: بدون لون كان كلامه يضيع مع أسماء الشوارع
  here: { alignSelf: 'flex-end', backgroundColor: C.card, borderRadius: 10 },
  iconText: { fontSize: 18, color: C.ink },
  wait: { position: 'absolute', top: '45%', alignSelf: 'center' },
  bottom: { padding: 16, paddingBottom: 28, gap: 10, backgroundColor: C.card, borderTopWidth: 1, borderTopColor: C.line },
}));
