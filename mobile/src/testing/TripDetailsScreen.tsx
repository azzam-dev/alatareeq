import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, useWindowDimensions, View } from 'react-native';
import { formatDistance, placeTitle } from '../../../src/core/compose';
import { distanceM } from '../../../src/core/geo';
import type { Settings } from '../../../src/core/types';
import { DOT, dots } from '../../../src/core/readableName';
import { useEngineLive, type EngineStatus } from '../services/engine';
import { candText, fetchTileRows, liveMap, summarize, type TileRow } from './tripDetails';
import { useTripLogs, useTripLogOn, type TripLog } from './tripLog';
import { useStore } from '../state/store';
import { emojiOf } from '../ui/emoji';
import { formatClock, formatWhen, MODE_TEXT } from '../ui/format';
import { Chip, ScreenHeader } from '../ui/parts';
import { Text } from '../ui/Text';
import { C, S } from '../ui/theme';
import { TripMap } from './TripMap';

/** المشوار الحالي والمراقبة شغالة بس ما فيه سجل له (التسجيل تشغّل وسط المشوار) */
const LIVE = '__live';
/** المحرك يحسب بس وأنت أسرع من كذا (م/ث)، مثل `checkPassBy` */
const MIN_SPEED_MS = 3;
/** الخريطة تتحدث مرة كل كذا بالكثير، عشان المشوار التجريبي السريع ما يثقّلها */
const LIVE_EVERY_MS = 800;

/**
 * مؤقت للاختبار: «تفاصيل المشوار» و«الخريطة الحية». وأنت تسوق تعرض حساب المحرك نفسه على الخريطة: موقعك، الدائرة والزاوية
 * اللي يحسب فيها، ولون كل محل حسب حالته الحين، وتحتها «يحسب الحين». والمشاوير اللي خلصت (آخر ١٠) تنعرض بشريط الوقت.
 */
export function TripDetailsScreen({ onBack }: { onBack: () => void }) {
  const on = useTripLogOn();
  const { current, history } = useTripLogs();
  const status = useThrottled(useEngineLive(), LIVE_EVERY_MS);
  const settings = useStore((s) => s.settings);
  const watching = status.source !== 'none';
  const trips = useMemo(() => (current ? [current, ...history] : history), [current, history]);
  const liveId = current?.id ?? (watching ? LIVE : null);

  const [picked, setPicked] = useState<string | null>(null);
  const valid = picked !== null && (picked === liveId || trips.some((t) => t.id === picked));
  const selId = valid ? picked : (liveId ?? trips[0]?.id ?? null);
  const isLive = selId !== null && selId === liveId;
  const log = trips.find((t) => t.id === selId);

  const [rows, setRows] = useState<TileRow[]>([]);
  // المربعات تزيد وأنت تسوق: نجيب أماكنها من جديد لما تتغير (قراءة من الجدول، ما تصرف من طلبات Google)
  const keys = log ? Object.keys(log.tiles).sort().join(',') : '';
  useEffect(() => {
    if (!log) { setRows([]); return; }
    let alive = true;
    void fetchTileRows(keys ? keys.split(',') : []).then((r) => { if (alive) setRows(r); });
    return () => { alive = false; };
  }, [log?.id, keys]);

  const view = useMemo(() => (log ? summarize(log, rows, isLive) : null), [log, rows, isLive]);
  const alertedIds = useMemo(
    // كل محل نبهناك عنه بهالمشوار (`notified` ينفضى لما تتجاوز المحل)
    () => new Set([...Object.keys(status.trip?.placeNames ?? {}), ...(log?.alerts.map((a) => a.placeId) ?? [])]),
    [status.trip, log],
  );
  const map = useMemo(
    () => (isLive ? liveMap(view?.map ?? null, status, settings, alertedIds) : view?.map ?? null),
    [isLive, view, status, settings, alertedIds],
  );

  const [focus, setFocus] = useState<{ lat: number; lon: number; n: number } | null>(null);
  const goTo = (placeId: string) => {
    const p = map?.places.find((x) => x.id === placeId);
    if (p) setFocus({ lat: p.lat, lon: p.lon, n: Date.now() });
  };
  const { height } = useWindowDimensions();

  const chips = [
    ...(liveId === LIVE ? [{ id: LIVE, label: '● الحالي' }] : []),
    ...trips.map((t) => ({ id: t.id, label: t.id === current?.id ? '● الحالي' : formatWhen(t.startedAt) })),
  ];

  return (
    <View style={{ flex: 1 }}>
      <View style={{ padding: 16, paddingBottom: 8, gap: 8 }}>
        <ScreenHeader title={isLive ? 'الخريطة الحية' : 'تفاصيل المشوار'} onBack={onBack} />
        {chips.length > 1 && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, flexDirection: 'row-reverse' }}>
            {chips.map((c) => <Chip key={c.id} label={c.label} on={c.id === selId} onPress={() => setPicked(c.id)} />)}
          </ScrollView>
        )}
        {isLive && <LiveStrip st={status} settings={settings} />}
      </View>

      {!map ? (
        <View style={{ padding: 16 }}>
          <Text style={S.empty}>{on ? 'ما سجّلنا لك مشوار للحين.' : 'التسجيل مطفي.'}</Text>
          <Text style={S.emptySub}>{on ? 'سُق والتطبيق مفتوح، ويطلع مشوارك هنا.' : 'شغّل «سجّل مشاويري» من الإعدادات وسُق.'}</Text>
        </View>
      ) : (
        <>
          <View style={{ height: Math.round(height * (isLive ? 0.5 : 0.45)), borderTopWidth: 1, borderBottomWidth: 1, borderColor: C.line }}>
            <TripMap data={map} fitKey={isLive ? 'live' : selId ?? ''} focus={focus} />
          </View>
          <ScrollView contentContainerStyle={S.scroll}>
            {isLive && <LiveList st={status} settings={settings} alertedIds={alertedIds} onPick={goTo} />}
            {isLive && !log && status.trip && (
              <Text style={S.sub}>مسارك ومربعات الأماكن تبان من المشوار الجاي (التسجيل تشغّل وسط هالمشوار).</Text>
            )}

            {log && view && (
              <>
                <View style={S.card}>
                  <Text style={S.h2}>{isLive ? 'المشوار الحالي' : formatWhen(log.startedAt)}{log.source === 'test' ? ' · تجريبي' : ''}</Text>
                  <Line label="المدة والمسافة" value={`${minutes(view.durationMs)} · ${km(view.distanceM)}`} />
                  <Line label="التكلفة" value={`${view.fresh} مربع جديد من Google`} />
                  <Line label="المحلات" value={`${view.placesTotal} في المنطقة · ${view.placesNew} جديدة · ${view.placesMatched} تناسب تذاكيرك`} />
                  {(view.gaps.length > 0 || view.cut) && (
                    <Text style={[S.sub, { color: C.warn }]}>
                      {[
                        ...view.gaps.map((g) => `الموقع انقطع ${seconds(g.ms)} الساعة ${formatClock(g.t)}`),
                        ...(view.cut ? ['التطبيق انقفل قبل نهاية المشوار'] : []),
                      ].join('\n')}
                    </Text>
                  )}
                </View>

                <Text style={S.h2}>التنبيهات ({view.alerts.length})</Text>
                <View style={S.card}>
                  {view.alerts.length === 0 ? <Text style={S.sub}>ما جاك تنبيه.</Text> : view.alerts.map((a) => (
                    <Pressable key={a.t} accessibilityRole="button" onPress={() => goTo(a.placeId)} style={{ gap: 2 }}>
                      <Text style={S.text}><Text style={{ fontWeight: '700' }}>{formatClock(a.t)} {a.title}</Text>{DOT}{a.items}</Text>
                      <Text style={S.sub}>ردك: {a.answer}</Text>
                    </Pressable>
                  ))}
                </View>

                <Text style={S.h2}>ما نبّهناك وليش</Text>
                <View style={S.card}>
                  {view.skipped.length === 0 ? <Text style={S.sub}>ما فيه.</Text> : view.skipped.map((s) => (
                    <Pressable key={s.placeId} accessibilityRole="button" onPress={() => goTo(s.placeId)} style={{ gap: 2 }}>
                      <Text style={[S.text, { fontWeight: '700' }]}>{s.name}</Text>
                      <Text style={S.sub}>{s.why}</Text>
                    </Pressable>
                  ))}
                </View>
              </>
            )}
          </ScrollView>
        </>
      )}
    </View>
  );
}

/** فوق الخريطة: حالة المحرك، وهل يحسب الحين ولا لا وليش */
function LiveStrip({ st, settings }: { st: EngineStatus; settings: Settings }) {
  const head = `● ${st.source === 'test' ? 'مشوار تجريبي · ' : ''}${st.waitingFix ? 'ننتظر موقعك' : MODE_TEXT[st.mode]} · ${Math.round(st.speed * 3.6)} كم/س`;
  const planning = useStore((s) => s.tripMode) === 'plan' && st.source !== 'test';
  const why = planning ? 'أنت على «رايح لوجهة»، فالتنبيهات موقفة. ترجّعها من «مذكرة».'
    : !st.trip ? 'المشوار ما بدأ: يبدأ لما تتحرك وعندك تذكير له محل.'
    : st.speed < MIN_SPEED_MS || st.position?.heading == null
      ? `واقف أو بطيء: ما يحسب المحلات لين تمشي أسرع من ${Math.round(MIN_SPEED_MS * 3.6)} كم/س.`
      : `يحسب اللي قدامك (${settings.aheadAngleDeg}° يمين ويسار) وأقرب من ${formatDistance(settings.outerRingM)}.`;
  return (
    <View style={{ gap: 2 }}>
      <Text style={[S.sub, { color: C.brand, fontWeight: '600' }]}>{head}</Text>
      <Text style={S.sub}>
        {why}{st.trip ? ` التنبيهات ${st.trip.alerts} من ${st.trip.limit ?? settings.maxAlertsPerTrip}.` : ''}
      </Text>
      {st.gpsError && <Text style={S.note}>{st.gpsError}</Text>}
    </View>
  );
}

/** «يحسب الحين»: المحلات اللي دخلت حساب المحرك، الأقرب أول */
function LiveList({ st, settings, alertedIds, onPick }: {
  st: EngineStatus; settings: Settings; alertedIds: Set<string>; onPick: (id: string) => void;
}) {
  const cands = st.candidates.filter((c) => c.status !== 'passed').slice(0, 6);
  const me = st.position;
  const nearest = me && st.nearbyPlaces.length
    ? st.nearbyPlaces.reduce((a, b) => (distanceM(me, a) <= distanceM(me, b) ? a : b))
    : null;
  return (
    <>
      <Text style={S.h2}>يحسب الحين</Text>
      <View style={S.card}>
        {cands.length === 0 ? (
          <Text style={S.sub}>
            {`ما فيه محل يناسبك قدامك وأقرب من ${formatDistance(settings.outerRingM)}.`}
            {nearest && me ? ` أقرب واحد حولك: ${dots(placeTitle(nearest), formatDistance(distanceM(me, nearest)))}.` : ' وما فيه محل يناسب تذاكيرك حولك (4 كم).'}
          </Text>
        ) : cands.map((c) => {
          const alerted = alertedIds.has(c.id) || c.status === 'alerted';
          const color = alerted ? C.good : c.status === 'pending' ? C.warn : C.bad;
          return (
            <Pressable key={c.id} accessibilityRole="button" onPress={() => onPick(c.id)} style={{ gap: 2 }}>
              <Text style={S.text}>
                <Text style={{ fontWeight: '700' }}>{emojiOf(c.categories)} {c.name}</Text>{DOT}{formatDistance(c.distance)}
              </Text>
              <Text style={[S.sub, { color }]}>{candText(c, alerted)}</Text>
              {c.titles.length > 0 && <Text style={S.sub}>عندك: {c.titles.join('، ')}</Text>}
            </Pressable>
          );
        })}
      </View>
    </>
  );
}

/** آخر قيمة، مرة كل `ms` بالكثير */
function useThrottled<T>(value: T, ms: number): T {
  const [shown, setShown] = useState(value);
  const last = useRef(0);
  useEffect(() => {
    const wait = last.current + ms - Date.now();
    if (wait <= 0) {
      last.current = Date.now();
      setShown(value);
      return;
    }
    const t = setTimeout(() => { last.current = Date.now(); setShown(value); }, wait);
    return () => clearTimeout(t);
  }, [value, ms]);
  return shown;
}

function Line({ label, value }: { label: string; value: string }) {
  return <Text style={S.text}><Text style={{ color: C.sub }}>{label}: </Text>{value}</Text>;
}

function minutes(ms: number): string {
  const m = Math.round(ms / 60_000);
  return m < 1 ? 'أقل من دقيقة' : `${m} د`;
}

function seconds(ms: number): string {
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s} ث` : `${Math.round(s / 60)} د`;
}

function km(m: number): string {
  return m < 1000 ? `${Math.round(m)} م` : `${(m / 1000).toFixed(1)} كم`;
}
