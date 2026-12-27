import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { formatDetour, formatDistance, formatMinutes, itemsText, placeTitle, targetLabel } from '../../../src/core/compose';
import { ENOUGH_OPTIONS, MAX_STOPS_BROWSER, type Ahead } from '../../../src/core/tripPlan';
import type { RouteTime } from '../../../src/core/googleRoutes';
import type { Place } from '../../../src/core/types';
import { dots, tellApart } from '../../../src/core/readableName';
import { copyLink, openRoute } from '../services/device';
import { planner, usePlan, type NeedOptions, type PlanState, type RouteChoice } from '../services/planner';
import { emojiOf } from '../services/tripDetails';
import { useStore } from '../state/store';
import { Btn, ScreenHeader, Seg } from './parts';
import { PlanMap } from './PlanMap';
import type { PlanMapData } from './planMapHtml';
import { PointSheet } from './PointSheet';
import { Text } from './Text';
import { C, ROW, S } from './theme';

const nameOf = (p: Place) => dots(placeTitle(p), p.branch);

/**
 * «رايح لوجهة»: وين رايح ← «الطرق» (كل طريق ووقته ومحلاته، ويختار واحد) و«المحلات والخريطة» (يعدّل محلات طريقه) ← خرائط Google بنقاط
 * التوقف. وقت Google ما ينعرض مع خريطة OpenStreetMap (شروط Google)، فهو في «الطرق» بس.
 */
export function PlanScreen({ onBack }: { onBack: () => void }) {
  const plan = usePlan();
  const reminders = useStore((s) => s.reminders);
  const [picking, setPicking] = useState<'dest' | 'from' | null>(null);
  const [view, setView] = useState<'routes' | 'map'>('routes');

  // كل ما يفتحها تبدأ فاضية، وآخر وجهة اقتراح تحت
  useEffect(() => () => planner.leave(), []);

  // تذكير انضاف أو خلص والشاشة مفتوحة: نحسب من جديد (بعد ما يخلص الحساب اللي شغال)
  useEffect(() => { void planner.refresh(); }, [reminders, plan.busy]);

  const map = useMemo(() => mapData(plan), [plan.base, plan.via, plan.needs, plan.stops, plan.origin, plan.dest, plan.active, plan.routes.length]);

  return (
    <View style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={S.scroll}>
        <ScreenHeader title="رايح لوجهة" onBack={onBack} />

        <View style={[S.card, { gap: 4 }]}>
          <PointRow label="من" value={plan.from?.name ?? 'موقعي الحالي'} onPress={() => setPicking('from')} />
          <View style={styles.sep} />
          <PointRow label="إلى" value={plan.dest?.name} onPress={() => setPicking('dest')} />
        </View>

        {!plan.dest && <Btn title="وين رايح؟" kind="primary" onPress={() => setPicking('dest')} />}
        {!plan.dest && plan.last && (
          <Pressable
            accessibilityRole="button" accessibilityLabel={`آخر وجهة: ${plan.last.dest.name}`} onPress={planner.resume}
            style={({ pressed }) => [S.row, styles.last, pressed && { opacity: 0.6 }]}
          >
            <Text style={S.sub}>آخر وجهة</Text>
            <Text style={[S.text, { flex: 1, fontWeight: '600' }]} numberOfLines={1}>{plan.last.dest.name}</Text>
            <Text style={styles.change}>اخترها</Text>
          </Pressable>
        )}

        {plan.error && <Text style={S.note} accessibilityRole="alert">{plan.error}</Text>}
        {plan.error && plan.dest && !plan.base && !plan.busy && (
          <View style={S.row}>
            {plan.needFrom && <Btn title="اختر البداية" kind="primary" onPress={() => setPicking('from')} flex />}
            <Btn title="حاول مرة ثانية" onPress={planner.retry} flex />
          </View>
        )}
        {plan.busy === 'route' && <Busy text="نجيب الطريق…" />}

        {plan.base && (
          <Seg<'routes' | 'map'> options={[['routes', 'الطرق'], ['map', 'المحلات والخريطة']]} value={view} onChange={setView} />
        )}
        {plan.base && view === 'routes' && <Routes plan={plan} onEdit={() => setView('map')} />}

        {plan.base && view === 'map' && (
          <>
            <View style={styles.map}>
              <PlanMap data={map} fitKey={`${plan.active}:${plan.base.distance}:${plan.dest?.lat}:${plan.dest?.lon}`} />
            </View>
            <Summary plan={plan} />
            {plan.needs.length === 0 && !plan.busy && (
              <Text style={S.sub}>ما عندك تذاكير لها محل. اضغط + وأضف اللي تبي تشتريه، ويطلع هنا وين تلقاه على طريقك.</Text>
            )}
            {plan.needs.map((n) => <NeedCard key={`${plan.active}:${n.need.key}`} item={n} picked={plan.picks[n.need.key]} busy={plan.busy !== null} />)}
            {plan.busy === 'places' && <Busy text="ندوّر المحلات اللي على طريقك…" />}
            {plan.quotaOut && (
              <Text style={S.note}>خلصت طلبات Google لليوم، فاللي يطلع من المحفوظ بس. جرّب بكرة لباقي الطريق.</Text>
            )}
            {!plan.busy && !plan.quotaOut && plan.canAskMore && plan.needs.some((n) => n.need.searchable) && (
              <View style={{ gap: 4 }}>
                <Btn title="دوّر في باقي الطريق" onPress={planner.more} />
                <Text style={S.sub}>باقي أجزاء من الطريق ما فحصناها. كل ضغطة تصرف 8 طلبات بالكثير من حد Google اليومي (100).</Text>
              </View>
            )}
          </>
        )}
      </ScrollView>

      {plan.base && <GoBar plan={plan} />}

      {picking && (
        <PointSheet
          key={picking} title={picking === 'dest' ? 'وين رايح؟ ابحث عن محل أو حي' : 'من وين بتمشي؟ ابحث عن محل أو حي'}
          action={picking === 'dest' ? 'هذي وجهتي' : 'ابدأ من هنا'}
          near={plan.origin ?? plan.from ?? plan.dest ?? plan.last?.dest ?? null}
          onPick={(p) => { setPicking(null); if (picking === 'dest') planner.setDest(p); else planner.setFrom(p); }}
          onHere={picking === 'from' ? () => { setPicking(null); planner.setFrom(null); } : undefined}
          onClose={() => setPicking(null)}
        />
      )}
    </View>
  );
}

function mapData(plan: PlanState): PlanMapData {
  const route = plan.via ?? plan.base;
  const order = new Map(plan.stops.map((s, i) => [s.place.id, i + 1]));
  const places = new Map<string, PlanMapData['places'][number]>();
  const add = (p: Place, info: string) => {
    if (places.has(p.id)) return;
    places.set(p.id, { id: p.id, lat: p.lat, lon: p.lon, emoji: emojiOf(p.categories), name: nameOf(p), info, order: order.get(p.id) ?? null });
  };
  plan.stops.forEach((s) => add(s.place, itemsText(s.reminders)));
  // اختيارات النوع اللي ما اخترت له بس، عشان الخريطة ما تزحم
  for (const n of plan.needs) if (!plan.picks[n.need.key]) n.options.slice(0, ENOUGH_OPTIONS).forEach((o) => add(o.place, itemsText(n.need.reminders)));
  return {
    route: route?.coords.map((p) => [p.lat, p.lon]) ?? [],
    others: plan.routes.filter((_, i) => i !== plan.active).map((r) => r.base.coords.map((p) => [p.lat, p.lon])),
    rough: !!plan.via?.rough,
    from: plan.origin && [plan.origin.lat, plan.origin.lon],
    to: plan.dest && [plan.dest.lat, plan.dest.lon],
    places: [...places.values()],
    center: plan.dest ? [plan.dest.lat, plan.dest.lon] : [24.7136, 46.6753],
  };
}

function PointRow({ label, value, onPress }: { label: string; value?: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${label}: ${value ?? 'اختر'}`} onPress={onPress} style={[S.row, { paddingVertical: 6 }]}>
      <Text style={[S.sub, { width: 28 }]}>{label}</Text>
      <Text style={[S.text, { flex: 1, fontWeight: '600' }, !value && { color: C.sub }]} numberOfLines={1}>{value ?? 'اختر وجهتك'}</Text>
      <Text style={styles.change}>{value ? 'تغيير' : 'اختر'}</Text>
    </Pressable>
  );
}

function Busy({ text }: { text: string }) {
  return (
    <View style={S.row}>
      <ActivityIndicator color={C.brand} />
      <Text style={S.sub}>{text}</Text>
    </View>
  );
}

const roadName = (r: RouteChoice, i: number) => (r.roads.length ? r.roads.join(' ثم ') : `طريق ${i + 1}`);
const countStops = (n: number) => (n === 0 ? 'بدون محلات' : n === 1 ? 'محل واحد' : n === 2 ? 'محلين' : n <= 10 ? `${n} محلات` : `${n} محل`);
const clock = (at: number) => new Date(at).toLocaleTimeString('ar-SA-u-nu-latn', { hour: 'numeric', minute: '2-digit' });

/** الطرق اللي يختار بينها. بدون خريطة عن قصد: وقت Google ما ينعرض مع خريطة غيره */
function Routes({ plan, onEdit }: { plan: PlanState; onEdit: () => void }) {
  const { routes, times } = plan;
  const settling = plan.busy === 'places';
  const old = routes.some((r) => !r.time || r.stale);
  // الأسرع بوقت Google لو وصل لكل الطرق، ولو ما وصل ما نقول «الأسرع»
  const secs = routes.map((r) => (r.time && !r.stale ? r.time.sec : null));
  const best = secs.every((s) => s !== null) ? Math.min(...(secs as number[])) : -1;
  // ونفس الدقايق المكتوبة (8 و8) ما نقول واحد منها أسرع
  const fastest = routes.length > 1 && secs.filter((s) => s !== null && formatMinutes(s) === formatMinutes(best)).length === 1 ? secs.indexOf(best) : -1;
  const most = Math.max(...routes.map((r) => r.stops.length));
  const onlyMost = routes.filter((r) => r.stops.length === most).length === 1;
  return (
    <>
      <Text style={S.sub}>
        {routes.length > 1 ? 'اختر الطريق اللي يناسبك، وكل طريق محلاته قدامك.' : settling ? 'ندوّر محلاتك على الطريق…' : 'ما لقينا إلا طريق واحد يناسب لهالوجهة.'}
      </Text>
      {routes.map((r, i) => (
        <RouteCard
          key={i} route={r} name={roadName(r, i)} on={i === plan.active} settling={settling} asking={times.busy} direct={times.direct}
          fastestSec={Math.min(...routes.map((x) => x.base.duration))}
          tag={[i === fastest && 'الأسرع', routes.length > 1 && !settling && most > 0 && onlyMost && r.stops.length === most && 'محلات أكثر'].filter(Boolean).join(' · ')}
          onPress={() => planner.choose(i)}
        />
      ))}
      {settling && <Busy text="ندوّر المحلات اللي على كل طريق…" />}
      {!settling && times.error && (
        <Text style={S.note} accessibilityRole="alert">
          {times.error === 'quota' ? 'خلصت طلبات الوقت من Google لليوم.' : 'ما وصل الوقت من Google لكل الطرق.'} الوقت اللي مكتوب عليه «بدون زحمة» تقديري.
        </Text>
      )}
      {!settling && !times.busy && old && (
        <Btn title={routes.some((r) => r.time) ? 'حدّث الوقت من Google' : 'جيب الوقت من Google'} onPress={planner.times} />
      )}
      {!times.busy && times.at > 0 && routes.some((r) => r.time) && (
        <Text style={S.sub}>
          الوقت من Google Maps {times.traffic ? 'مع زحمة الحين' : '(ما بان فيه فرق للزحمة)'}، الساعة {clock(times.at)}، وما يشمل وقوفك. الدقايق بين قوسين تقدير للمحل لحاله بدون زحمة.
        </Text>
      )}
      <Btn title="شف الخريطة وعدّل المحلات" onPress={onEdit} />
    </>
  );
}

function RouteCard({ route: r, name, on, settling, asking, direct, fastestSec, tag, onPress }: {
  route: RouteChoice; name: string; on: boolean; settling: boolean; asking: boolean; direct: RouteTime | null; fastestSec: number; tag: string;
  onPress: () => void;
}) {
  const google = r.time && !r.stale ? r.time : null;
  const own = r.via && !r.via.rough ? r.via : r.stops.length ? null : r.base;
  const meters = google?.meters || own?.distance || r.base.distance;
  const more = google ? (direct ? google.sec - direct.sec : null) : own ? own.duration - fastestSec : null;
  return (
    <Pressable
      accessibilityRole="radio" aria-checked={on} accessibilityLabel={name} onPress={onPress}
      style={({ pressed }) => [S.card, { gap: 6 }, on && styles.optionOn, pressed && { opacity: 0.8 }]}
    >
      <View style={S.row}>
        <View style={[styles.radio, on && styles.radioOn]}>{on && <Text style={styles.tick}>✓</Text>}</View>
        <View style={{ flex: 1 }}>
          <Text style={S.h2} numberOfLines={2}>{name}</Text>
          {!!tag && <Text style={styles.change}>{tag}</Text>}
        </View>
        <View>
          <Text style={styles.time}>{google ? formatMinutes(google.sec) : asking || settling ? '…' : own ? formatMinutes(own.duration) : '؟'}</Text>
          {!google && !asking && !settling && own && <Text style={S.sub}>بدون زحمة</Text>}
        </View>
      </View>
      <Text style={S.sub}>
        {formatDistance(meters)}
        {!settling && more !== null && !(asking && !google) && ` · ${more < 45 ? 'نفس وقت الطريق المباشر تقريبًا' : `${formatDetour(more)} عن أسرع طريق بدون محلات`}`}
      </Text>
      {!settling && (
        <>
          <Text style={[S.text, { fontWeight: '700' }]}>{countStops(r.stops.length)}</Text>
          {r.stops.map((s, i) => (
            <Text key={s.place.id} style={S.text}>
              {i + 1}. <Text style={{ fontWeight: '600' }}>{nameOf(s.place)}</Text>: {itemsText(s.reminders)}
              {(r.extra[s.place.id] ?? 0) >= 45 && <Text style={{ color: C.sub }}> ({formatDetour(r.extra[s.place.id])})</Text>}
            </Text>
          ))}
          {r.missed.length > 0 && <Text style={styles.missed}>ما فيه محل قدامك لـ: {r.missed.map((n) => itemsText(n.reminders)).join('، ')}</Text>}
          {r.open.length > 0 && <Text style={S.sub}>بدون محل: {r.open.map((n) => itemsText(n.reminders)).join('، ')}. تقدر تختار له من «المحلات والخريطة»</Text>}
          {r.via?.turnsBack && <Text style={S.note}>فيه لفّة بين محلاته. بدّل واحد منها من «المحلات والخريطة».</Text>}
        </>
      )}
    </Pressable>
  );
}

/** ملخص الطريق المختار تحت الخريطة. الوقت في «الطرق» */
function Summary({ plan }: { plan: PlanState }) {
  const r = plan.routes[plan.active];
  if (!r) return null;
  return (
    <View style={{ gap: 2 }}>
      <Text style={[S.text, { fontWeight: '700' }]}>{roadName(r, plan.active)} · {formatDistance((plan.via && !plan.via.rough ? plan.via : plan.base!).distance)}</Text>
      {plan.via?.rough && <Text style={S.sub}>الخط تقريبي، والرابط يشتغل.</Text>}
      {plan.via?.turnsBack && <Text style={S.note}>فيه لفّة بين محلاتك. بدّل واحد منها عشان يكون الطريق كله قدامك.</Text>}
      {plan.stops.length > 0 && <Text style={S.sub}>{plan.stops.map((s, i) => `${i + 1}. ${placeTitle(s.place)}`).join(' \u200F ←  ')}{' \u200F ←  '}وجهتك</Text>}
      <Text style={S.sub}>الدقايق جنب كل محل: كم يزيد لحاله، بدون زحمة.</Text>
    </View>
  );
}

function NeedCard({ item, picked, busy }: { item: NeedOptions; picked?: Place; busy: boolean }) {
  const [all, setAll] = useState(false);
  const [why, setWhy] = useState(false);
  const { need, options, out } = item;
  const first = all ? options.slice(0, 12) : options.slice(0, ENOUGH_OPTIONS);
  // المختار يبقى ظاهر حتى لو ترتيبه صار بعيد
  const chosen = picked && options.find((o) => o.place.id === picked.id);
  const shown = chosen && !first.includes(chosen) ? [chosen, ...first] : first;
  // بقالتين اسمهم ما ينقرا: «بقالة (1)» و«بقالة (2)»
  const names = tellApart(shown.map((o) => nameOf(o.place)));
  return (
    <View style={S.card}>
      <View>
        <Text style={S.h2}>{itemsText(need.reminders, 4)}</Text>
        <Text style={S.sub}>{targetLabel(need.target)}</Text>
      </View>
      {!need.searchable ? (
        <Text style={S.sub}>هالنوع من المحلات ما له بيانات عندنا للحين.</Text>
      ) : shown.length === 0 ? (
        <Text style={S.sub}>{busy ? 'ندوّر…'
          : out.length ? 'ما فيه محل قدامك بدون ديورة وبدون تأخير واجد.'
            : 'ما لقينا محل قدامك على الطريق في اللي فحصناه.'}</Text>
      ) : shown.map((o, i) => (
        <OptionRow key={o.place.id} option={o} name={names[i]} on={picked?.id === o.place.id} onPress={() => planner.toggle(need.key, o.place)} />
      ))}
      {!all && options.length > first.length && (
        <Pressable accessibilityRole="button" onPress={() => setAll(true)} hitSlop={8}>
          <Text style={styles.change}>أكثر ({Math.min(options.length, 12) - first.length})</Text>
        </Pressable>
      )}
      {!busy && out.length > 0 && (
        <Pressable accessibilityRole="button" accessibilityState={{ expanded: why }} onPress={() => setWhy(!why)} hitSlop={8}>
          <Text style={S.sub}>{why ? 'اخفِ اللي ما عرضناها' : `ما عرضنا ${out.length} حول الطريق. ليش؟`}</Text>
        </Pressable>
      )}
      {!busy && why && out.slice(0, 8).map((o) => (
        <Text key={o.place.id} style={S.sub}>• {nameOf(o.place)}: {o.outside ? 'وراك أو بعد وجهتك' : o.drive.turnsBack ? `يبي ديورة أو رجعة (${formatDetour(o.drive.extraSec)})` : `يزيد ${formatDetour(o.drive.extraSec)}، أكثر من اللي نعرضه`}</Text>
      ))}
    </View>
  );
}

function OptionRow({ option: o, name, on, onPress }: { option: Ahead; name: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="radio" aria-checked={on} accessibilityLabel={name} onPress={onPress}
      style={({ pressed }) => [styles.option, on && styles.optionOn, pressed && { opacity: 0.7 }]}
    >
      <View style={[styles.radio, on && styles.radioOn]}>{on && <Text style={styles.tick}>✓</Text>}</View>
      <View style={{ flex: 1 }}>
        <Text style={[S.text, { fontWeight: '600' }]} numberOfLines={1}>{name}</Text>
        <Text style={S.sub}>بعد {formatDistance(o.alongM)} من البداية · {o.drive.extraSec < 45 ? 'على طريقك' : formatDetour(o.drive.extraSec)}{o.drive.turnsBack ? ' · يرجّعك عن طريقك' : ''}</Text>
      </View>
    </Pressable>
  );
}

function GoBar({ plan }: { plan: PlanState }) {
  const [copied, setCopied] = useState<'ok' | 'fail' | null>(null);
  const url = planner.url()!;
  useEffect(() => { setCopied(null); }, [url]);
  const n = plan.stops.length;
  return (
    <View style={styles.bar}>
      <View style={S.row}>
        <Btn title={n ? `افتحه في Google Maps (${n})` : 'افتحه في Google Maps'} kind="primary" onPress={() => openRoute(url)} flex />
        <Btn title={copied === 'ok' ? '✓ انتسخ' : 'انسخ الرابط'} onPress={() => void copyLink(url).then((ok) => setCopied(ok ? 'ok' : 'fail'))} />
      </View>
      {copied === 'fail' && <Text selectable style={S.sub}>المتصفح ما سمح بالنسخ. اضغط على الرابط مطوّل: {url}</Text>}
      {plan.routes[plan.active]?.pass && (
        <Text style={S.sub}>في الرابط نقطة مرور بدون محل، عشان Google يمشي معك على هالطريق. ممكن يقترح غيره وأنت تسوق.</Text>
      )}
      {n + (plan.routes[plan.active]?.pass ? 1 : 0) > MAX_STOPS_BROWSER && (
        <Text style={S.sub}>لازم تطبيق Google Maps يكون في جوالك: المتصفح ياخذ {MAX_STOPS_BROWSER} نقاط بس.</Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  last: { paddingHorizontal: 14, paddingVertical: 10 },
  sep: { height: 1, backgroundColor: C.line },
  change: { color: C.brand, fontWeight: '700', fontSize: 14, textAlign: 'right', writingDirection: 'rtl' },
  map: { height: 280, borderRadius: 12, overflow: 'hidden', borderWidth: 1, borderColor: C.line },
  option: { flexDirection: ROW, alignItems: 'center', gap: 10, padding: 10, borderRadius: 10, borderWidth: 1, borderColor: C.line },
  optionOn: { borderColor: C.brand, backgroundColor: C.brandSoft },
  radio: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: C.line, alignItems: 'center', justifyContent: 'center' },
  radioOn: { borderColor: C.brand, backgroundColor: C.brand },
  tick: { color: C.on, fontWeight: '700', fontSize: 14, lineHeight: 18 },
  time: { color: C.ink, fontWeight: '700', fontSize: 20, textAlign: 'left' },
  missed: { color: C.warn, fontSize: 14, textAlign: 'right', writingDirection: 'rtl' },
  bar: { paddingHorizontal: 16, paddingTop: 10, paddingBottom: 12, gap: 6, backgroundColor: C.card, borderTopWidth: 1, borderTopColor: C.line },
});
