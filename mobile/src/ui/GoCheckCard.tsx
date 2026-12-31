import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { canReport, sharedId } from '../../../src/core/closedReports';
import { reminderItems } from '../../../src/core/items';
import { useMyClosed } from '../services/closedPlaces';
import { engine } from '../services/engine';
import { store, useStore, type PendingGo } from '../state/store';
import { ClosedSheet } from './ClosedSheet';
import { placeWithBranch } from './format';
import { Btn, useCalm } from './parts';
import { Text } from './Text';
import { C, S, sheet } from './theme';

interface Row { key: string; reminderId: string; item: string }

/**
 * بعد «اذهب»: لما يرجع للتطبيق نسأله «خلصت؟» عن كل غرض، حتى لو كانت أغراض داخل تذكير واحد
 * («أشتري خبز وصامولي وزبادي»). اللي ما حصله يرجع للتنبيهات مثل ما كان.
 */
export function GoCheckCard({ pending }: { pending: PendingGo }) {
  const reminders = useStore((s) => s.reminders);
  const rows = useMemo<Row[]>(
    () => reminders
      .filter((r) => pending.reminderIds.includes(r.id) && r.status === 'active')
      .flatMap((r) => reminderItems(r.title).map((item, i) => ({ key: `${r.id}#${i}`, reminderId: r.id, item }))),
    [reminders, pending],
  );
  // يبدأ بدون ولا صح: لو ضغط «حفظ» بسرعة ما ينحسب شيء «حصلته» وهو ما حصله. و«حفظ» بدون ولا صح ما يمشي (طلب صاحب المشروع): اللي ما حصل شي يضغط «لا»
  const [checked, setChecked] = useState<string[]>([]);
  const [hint, setHint] = useState(false);
  const calm = useCalm(pending.alertId);

  // خلّصها كلها يدويًا من القائمة، أو انحذفت: ما فيه شيء نسأل عنه
  useEffect(() => {
    if (!rows.length) store.setPendingGo(null);
  }, [rows.length]);

  /** نافذة البلاغ مفتوحة */
  const [asking, setAsking] = useState(false);
  const mine = useMyClosed();

  if (!rows.length) return null;
  const toggle = (key: string) => {
    setHint(false);
    setChecked((c) => (c.includes(key) ? c.filter((x) => x !== key) : [...c, key]));
  };
  // من الصفوف نفسها مو من عدد `checked`: غرض معلّم ممكن ينحذف من القائمة والكرت مفتوح
  const ready = rows.some((r) => checked.includes(r.key));
  const foundFor = (keys: string[]) => {
    const found: Record<string, string[]> = {};
    for (const r of rows) if (keys.includes(r.key)) (found[r.reminderId] ??= []).push(r.item);
    return found;
  };

  // بلاغه السابق عند الدعم: نقول له، بدل زر ما يسوي شي. ومحل حدده بيده ما فيه أحد يراجعه، فما له بلاغ
  const closedLink = pending.stopped || !sharedId(pending.place.id) ? null : canReport(mine, pending.place.id)
    ? <ClosedLink onPress={calm(() => setAsking(true))} />
    : <Text style={[S.sub, { textAlign: 'center' }]}>بلاغك عند الدعم</Text>;

  // سؤال واحد تحت اسم المحل وبس، بدون سطر فوقه ولا زر «؟» جنبه (صاحب المشروع: «شيل السطر»، و«ما أبي كلام كثير بكل البطاقات»، و«؟ ؟» جنب بعض تلخبط)
  return (
    <View style={styles.card} accessibilityRole="alert">
      <Text style={[S.h2, { fontSize: 21 }]}>{placeWithBranch(pending.place)}</Text>

      {rows.length === 1 ? (
        <>
          <Text style={S.text}>{pending.stopped ? `وقفت عنده، جبت ${rows[0].item}؟` : `حصلت: ${rows[0].item}؟`}</Text>
          <View style={S.row}>
            <Btn title="نعم" kind="primary" flex onPress={calm(() => engine.confirmGo(foundFor([rows[0].key])))} />
            <Btn title="لا" flex onPress={calm(() => engine.confirmGo({}))} />
          </View>
          {closedLink}
        </>
      ) : (
        <>
          <Text style={S.text}>{pending.stopped ? 'وقفت عنده، جبت شي؟' : 'حصلت أحد الأغراض هذي؟'}</Text>
          {/* أغراض كثيرة: تنزل داخل البطاقة، والأزرار تبقى قدامه */}
          <ScrollView style={styles.rows} contentContainerStyle={{ gap: 8 }}>{rows.map((r) => {
            const on = checked.includes(r.key);
            return (
              <Pressable key={r.key} accessibilityRole="checkbox" accessibilityState={{ checked: on }} onPress={() => toggle(r.key)}
                style={[S.row, { paddingVertical: 4 }]}>
                <View style={[styles.check, on && styles.checkOn]}>{on && <Text style={{ color: C.on, fontWeight: '700' }}>✓</Text>}</View>
                <Text style={[S.text, { flex: 1 }]}>{r.item}</Text>
              </Pressable>
            );
          })}</ScrollView>
          <View style={S.row}>
            <Btn title="حفظ" kind="primary" flex locked={!ready} onPress={calm(() => (ready ? engine.confirmGo(foundFor(checked)) : setHint(true)))} />
            <Btn title="لا" flex onPress={calm(() => engine.confirmGo({}))} />
          </View>
          {hint && !ready && (
            <Text accessibilityLiveRegion="polite" style={[S.sub, { color: C.warn, fontWeight: '600', textAlign: 'center' }]}>اختر اللي جبته أول</Text>
          )}
          {closedLink}
        </>
      )}
      {asking && (
        <ClosedSheet name={placeWithBranch(pending.place)} onClose={() => setAsking(false)} onSend={(note) => engine.confirmGo({}, true, note)} />
      )}
    </View>
  );
}

/** لقى المحل مسكّر نهائيًا: بلاغ للدعم، والأغراض تبقى وتنبه عند غيره */
function ClosedLink({ onPress }: { onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" hitSlop={8} onPress={onPress} style={{ alignSelf: 'center', paddingTop: 2 }}>
      <Text style={[S.sub, { textDecorationLine: 'underline' }]}>مقفل نهائيًا</Text>
    </Pressable>
  );
}

const styles = sheet(() => ({
  card: {
    backgroundColor: C.card, borderRadius: 14, borderWidth: 2, borderColor: C.brand, padding: 14, gap: 8,
    boxShadow: C.cardShadow,
  },
  rows: { maxHeight: 230, flexGrow: 0 },
  check: { width: 26, height: 26, borderRadius: 7, borderWidth: 2, borderColor: C.line, alignItems: 'center', justifyContent: 'center' },
  checkOn: { backgroundColor: C.brandFill, borderColor: C.brandFill },
}));
