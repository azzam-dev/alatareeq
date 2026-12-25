import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { formatDetour, formatDistance, formatMinutes, itemsText, placeTitle, targetLabel } from '../../../src/core/compose';
import { ENOUGH_OPTIONS, MAX_STOPS_BROWSER, type Ahead } from '../../../src/core/tripPlan';
import type { Place } from '../../../src/core/types';
import { copyLink, openRoute } from '../services/device';
import { planner, usePlan, type NeedOptions, type PlanState } from '../services/planner';
import { emojiOf } from '../services/tripDetails';
import { useStore } from '../state/store';
import { Btn, ScreenHeader } from './parts';
import { PlanMap } from './PlanMap';
import type { PlanMapData } from './planMapHtml';
import { PointSheet } from './PointSheet';
import { C, ROW, S } from './theme';

const nameOf = (p: Place) => (p.branch ? `${placeTitle(p)} · ${p.branch}` : placeTitle(p));

/** «رايح لوجهة»: وين رايح ← المحلات اللي على الطريق لكل نوع ← الخط ← خرائط Google بنقاط التوقف */
export function PlanScreen({ onBack }: { onBack: () => void }) {
  const plan = usePlan();
  const reminders = useStore((s) => s.reminders);
  const [picking, setPicking] = useState<'dest' | 'from' | null>(null);

  // تذكير انضاف أو خلص والشاشة مفتوحة: نحسب من جديد (بعد ما يخلص الحساب اللي شغال)
  useEffect(() => { void planner.refresh(); }, [reminders, plan.busy]);

  const map = useMemo(() => mapData(plan), [plan.base, plan.via, plan.needs, plan.stops, plan.origin, plan.dest]);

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

        {plan.error && <Text style={S.note} accessibilityRole="alert">{plan.error}</Text>}
        {plan.error && plan.dest && !plan.base && !plan.busy && (
          <View style={S.row}>
            {plan.needFrom && <Btn title="اختر البداية" kind="primary" onPress={() => setPicking('from')} flex />}
            <Btn title="حاول مرة ثانية" onPress={planner.retry} flex />
          </View>
        )}
        {plan.busy === 'route' && <Busy text="نجيب الطريق…" />}

        {plan.base && (
          <>
            <View style={styles.map}>
              <PlanMap data={map} fitKey={`${plan.base.distance}:${plan.dest?.lat}:${plan.dest?.lon}`} />
            </View>
            <Summary plan={plan} />
            {plan.needs.length === 0 && !plan.busy && (
              <Text style={S.sub}>ما عندك تذاكير لها محل. اضغط + وأضف اللي تبي تشتريه، ويطلع هنا وين تلقاه على طريقك.</Text>
            )}
            {plan.needs.map((n) => <NeedCard key={n.need.key} item={n} picked={plan.picks[n.need.key]} busy={plan.busy !== null} />)}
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
          key={picking} title={picking === 'dest' ? 'وين رايح؟' : 'من وين بتمشي؟'}
          near={picking === 'dest' ? plan.origin : plan.dest}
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
    rough: !!plan.via?.rough,
    from: plan.origin && [plan.origin.lat, plan.origin.lon],
    to: plan.dest && [plan.dest.lat, plan.dest.lon],
    places: [...places.values()],
    tap: false,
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

/** «24 دقيقة · 18 كم»، ومع المحلات كم زادت فعلًا */
function Summary({ plan }: { plan: PlanState }) {
  const base = plan.base!;
  if (!plan.stops.length) return <Text style={S.text}>الطريق {formatMinutes(base.duration)} · {formatDistance(base.distance)}، بدون زحمة.</Text>;
  const extra = plan.via && !plan.via.rough ? Math.max(0, plan.via.duration - base.duration) : null;
  return (
    <View style={{ gap: 2 }}>
      <Text style={[S.text, { fontWeight: '700' }]}>
        {!plan.via ? 'نحسب الطريق مع محلاتك…'
          : extra === null ? 'ما قدرنا نحسب الوقت. الخط تقريبي، والرابط يشتغل.'
            : `الطريق ${formatMinutes(plan.via.duration)} · ${formatDistance(plan.via.distance)} (${formatDetour(extra)} عشان المحلات)`}
      </Text>
      {plan.via?.turnsBack && <Text style={S.note}>فيه لفّة بين محلاتك. بدّل واحد منها عشان يكون الطريق كله قدامك.</Text>}
      <Text style={S.sub}>{plan.stops.map((s, i) => `${i + 1}. ${placeTitle(s.place)}`).join('  ←  ')}  ←  وجهتك</Text>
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
      ) : shown.map((o) => (
        <OptionRow key={o.place.id} option={o} on={picked?.id === o.place.id} onPress={() => planner.toggle(need.key, o.place)} />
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
        <Text key={o.place.id} style={S.sub}>• {nameOf(o.place)}: {o.outside ? 'وراك أو بعد وجهتك' : o.drive.turnsBack ? `يبي ديورة أو رجعة (${formatDetour(o.drive.extraSec)})` : `يزيد ${formatDetour(o.drive.extraSec)}، أكثر من حدك في الإعدادات`}</Text>
      ))}
    </View>
  );
}

function OptionRow({ option: o, on, onPress }: { option: Ahead; on: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={nameOf(o.place)} onPress={onPress}
      style={({ pressed }) => [styles.option, on && styles.optionOn, pressed && { opacity: 0.7 }]}
    >
      <View style={[styles.radio, on && styles.radioOn]}>{on && <Text style={styles.tick}>✓</Text>}</View>
      <View style={{ flex: 1 }}>
        <Text style={[S.text, { fontWeight: '600' }]} numberOfLines={1}>{nameOf(o.place)}</Text>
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
      {n > MAX_STOPS_BROWSER && (
        <Text style={S.sub}>لازم تطبيق Google Maps يكون في جوالك: المتصفح ياخذ {MAX_STOPS_BROWSER} محلات بس.</Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  sep: { height: 1, backgroundColor: C.line },
  change: { color: C.brand, fontWeight: '700', fontSize: 14, textAlign: 'right', writingDirection: 'rtl' },
  map: { height: 280, borderRadius: 14, overflow: 'hidden', borderWidth: 1, borderColor: C.line },
  option: { flexDirection: ROW, alignItems: 'center', gap: 10, padding: 10, borderRadius: 12, borderWidth: 1, borderColor: C.line },
  optionOn: { borderColor: C.brand, backgroundColor: C.brandSoft },
  radio: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: C.line, alignItems: 'center', justifyContent: 'center' },
  radioOn: { borderColor: C.brand, backgroundColor: C.brand },
  tick: { color: '#FFFFFF', fontWeight: '700', fontSize: 14, lineHeight: 18 },
  // فوقه زر + المرفوع عن الشريط
  bar: { paddingHorizontal: 16, paddingTop: 10, paddingBottom: 32, gap: 6, backgroundColor: C.card, borderTopWidth: 1, borderTopColor: C.line },
});
