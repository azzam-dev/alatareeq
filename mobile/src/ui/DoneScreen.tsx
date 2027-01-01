import { memo, useMemo, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { countReminders, expiredReminders, finished, groupDone, groupDoneBy, type DoneGroup, type DoneSort } from '../../../src/core/doneGroups';
import type { Reminder } from '../../../src/core/types';
import { dots, savedName } from '../../../src/core/readableName';
import { useBack } from '../services/back';
import { placeCategories } from '../services/places';
import { store, useStore } from '../state/store';
import { formatClock, formatDeadline, formatWhen, placeWithBranch } from './format';
import { ConfirmBox, IconBtn, ScreenHeader, SectionHead, Seg } from './parts';
import { draftFromReminder, type Draft } from './ReminderEditor';
import { Text } from './Text';
import { C, S, sheet } from './theme';

type SortBy = 'date' | DoneSort;

/**
 * «تمت» بخانتين: «جبتها» مقسّمة «اليوم / أمس» والأقدم بزر، واللي خلص من نفس المكان بنفس الزيارة صف واحد
 * («خبز، صامولي · بنده»)، وتنفرز بالفئة أو بالمكان؛ و«انتهى موعدها وما جبتها» بزر «رجّعها» بالأحدث دائمًا.
 * الحذف كله ورا 🗑 فوق يسار (طلب صاحب المشروع): بعد ما يضغطه بس تصير الدوائر للاختيار، ومكانه زر يحذف المحدد، أو الكل لو ما حدد شي.
 */
export const DoneScreen = memo(function DoneScreen({ tabs, onEdit, onSettings, onMap }: { dark: boolean; tabs?: ReactNode; onEdit: (d: Draft) => void; onSettings: () => void; onMap?: () => void }) {
  const reminders = useStore((s) => s.reminders);
  const [showOlder, setShowOlder] = useState(false);
  // ما ينحفظ: كل ما تفتح «تمت» يبدأ بالتاريخ
  const [sortBy, setSortBy] = useState<SortBy>('date');
  const days = useMemo(() => groupDone(reminders, Date.now()), [reminders]);
  const sections = useMemo(() => (sortBy === 'date' ? [] : groupDoneBy(reminders, sortBy, placeCategories)), [reminders, sortBy]);
  const expired = useMemo(() => expiredReminders(reminders), [reminders]);
  const count = days.today.length + days.yesterday.length + days.older.length;
  const open = (r: Reminder) => onEdit(draftFromReminder(r));

  // `null` = مو في وضع التحديد
  const [picked, setPicked] = useState<ReadonlySet<string> | null>(null);
  const all = useMemo(() => finished(reminders), [reminders]);
  const picking = picked !== null && all.length > 0;
  useBack(() => setPicked(null), picking);
  const chosen = picking ? all.filter((r) => picked.has(r.id)) : [];
  const pick: Picking | undefined = picking ? {
    has: (r) => picked.has(r.id),
    toggle: (r) => {
      const next = new Set(picked);
      if (!next.delete(r.id)) next.add(r.id);
      setPicked(next);
    },
  } : undefined;
  // ينحسب لما يضغط «احذف»: اللي ينحذف هو نفسه اللي مكتوب عدده في التأكيد
  const [asking, setAsking] = useState<{ ids: ReadonlySet<string>; all: boolean } | null>(null);
  const remove = () => setAsking({ ids: new Set((chosen.length ? chosen : all).map((r) => r.id)), all: !chosen.length });

  return (
    <View style={{ flex: 1 }}>
      {/* برا القائمة: زر الحذف يبقى قدامه وهو نازل يحدد */}
      <View style={styles.head}>
        <ScreenHeader
          title="تمت" tabs={picking ? undefined : tabs} onSettings={picking ? undefined : onSettings} onMap={picking ? undefined : onMap}
          extra={picking ? (
            <>
              <Pressable accessibilityRole="button" onPress={() => setPicked(null)} hitSlop={8} style={styles.cancel}>
                <Text style={styles.cancelText}>إلغاء</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button" onPress={remove} hitSlop={4}
                style={({ pressed }) => [styles.remove, chosen.length > 0 && styles.removeOn, pressed && { opacity: 0.7 }]}
              >
                <Text style={[styles.removeText, chosen.length > 0 && { color: C.on }]}>
                  {chosen.length ? `احذف المحدد (${chosen.length})` : 'احذف الكل'}
                </Text>
              </Pressable>
            </>
          ) : all.length > 0 && <IconBtn icon="trash" label="حذف من «تمت»" onPress={() => setPicked(new Set())} />}
        />
      </View>
      <ScrollView contentContainerStyle={[S.scroll, { paddingTop: 14 }]}>
        {/* وهو يحدد كل غرض صف لحاله، فالعدد بالأغراض مو بالزيارات */}
        {all.length > 0 && <SectionHead title="جبتها" count={(picking ? all.length - expired.length : count) || undefined} />}
        {all.length === 0 ? (
          <View>
            <Text style={S.empty}>ما خلّصت شي للحين.</Text>
            <Text style={S.emptySub}>اللي تجيبه ينتقل هنا، ومعه من وين جبته ومتى.</Text>
          </View>
        ) : count === 0 ? (
          <View style={S.card}>
            <Text style={S.sub}>اللي تخلّصه يطلع هنا.</Text>
          </View>
        ) : (
          <>
            <Seg<SortBy> options={[['date', 'التاريخ'], ['category', 'الفئة'], ['place', 'المكان']]} value={sortBy} onChange={setSortBy} />
            {sortBy === 'date' ? (
              <View style={styles.days}>
                <DoneDay label="اليوم" groups={days.today} onOpen={open} pick={pick} />
                <DoneDay label="أمس" groups={days.yesterday} onOpen={open} pick={pick} />
                {/* وهو يحدد يطلع الأقدم كمان: «احذف الكل» يشمله */}
                {days.older.length > 0 && (showOlder || picking ? (
                  <DoneDay label="الأقدم" groups={days.older} onOpen={open} pick={pick} />
                ) : (
                  <Pressable accessibilityRole="button" onPress={() => setShowOlder(true)} style={styles.more}>
                    <Text style={[S.sub, { color: C.brand, fontWeight: '600' }]}>عرض الأقدم ({days.older.length})</Text>
                  </Pressable>
                ))}
              </View>
            ) : (
              // بالفئة والمكان تطلع كل الأغراض، وتحت كل صف اليوم والساعة لأن الأقسام مو بالأيام
              <View style={styles.days}>
                {sections.map((s) => (
                  <View key={s.key}>
                    <Text style={[S.sub, styles.dayLabel]}>{s.place ? placeWithBranch(s.place) : s.title}</Text>
                    {rowsOf(s.groups, pick).map((g) => (
                      <DoneRow
                        key={g.key} g={g} onOpen={open} pick={pick}
                        meta={dots(sortBy === 'category' && g.place && savedName(g.place.name), g.at && formatWhen(g.at))}
                      />
                    ))}
                  </View>
                ))}
              </View>
            )}
          </>
        )}
        {expired.length > 0 && (
          <>
            <SectionHead title="انتهى موعدها وما جبتها" count={expired.length} />
            <View style={S.list}>
              {expired.map((r, i) => <ExpiredRow key={r.id} r={r} first={i === 0} onOpen={() => open(r)} pick={pick} />)}
            </View>
          </>
        )}
      </ScrollView>
      {asking && (
        <ConfirmBox
          title={asking.all ? 'تحذف الكل؟' : `تحذف ${countReminders(asking.ids.size)}؟`}
          note={asking.all ? `${countReminders(asking.ids.size)}، ما ترجع بعدين.` : 'ما ترجع بعدين.'}
          action="احذف"
          onConfirm={() => { store.deleteFinished(asking.ids); setAsking(null); setPicked(null); }}
          onCancel={() => setAsking(null)}
        />
      )}
    </View>
  );
});

/** وضع التحديد: الصف كامل يحدد */
interface Picking {
  has: (r: Reminder) => boolean;
  toggle: (r: Reminder) => void;
}

/** وهو يحدد كل غرض صف لحاله، حتى لو من نفس الزيارة: العلامات بعدد اللي بينحذف */
const rowsOf = (groups: DoneGroup[], pick?: Picking): DoneGroup[] => (pick
  ? groups.flatMap((g) => g.reminders.map((r) => ({ ...g, key: r.id, reminders: [r], title: r.title || 'تذكير' })))
  : groups);

function Circle({ on }: { on: boolean }) {
  return <View style={[styles.check, !on && styles.circleOff]}>{on && <Text style={styles.tick}>✓</Text>}</View>;
}

function DoneDay({ label, groups, onOpen, pick }: { label: string; groups: DoneGroup[]; onOpen: (r: Reminder) => void; pick?: Picking }) {
  if (!groups.length) return null;
  return (
    <>
      <Text style={[S.sub, styles.dayLabel]}>{label}</Text>
      {rowsOf(groups, pick).map((g) => <DoneRow key={g.key} g={g} onOpen={onOpen} pick={pick} />)}
    </>
  );
}

function DoneRow({ g, onOpen, pick, meta: metaText }: { g: DoneGroup; onOpen: (r: Reminder) => void; pick?: Picking; meta?: string }) {
  const undo = () => store.updateReminders(g.reminders.map((r) => r.id), () => ({ status: 'active', doneAt: undefined, donePlace: undefined }));
  const meta = metaText ?? dots(g.place && savedName(g.place.name), g.at && formatClock(g.at));
  if (pick) {
    const on = pick.has(g.reminders[0]);
    return (
      <Pressable
        accessibilityRole="checkbox" accessibilityState={{ checked: on }} aria-checked={on} accessibilityLabel={g.title}
        onPress={() => pick.toggle(g.reminders[0])} style={[S.row, styles.row, on && styles.rowOn]}
      >
        <Circle on={on} />
        <Text style={[S.text, { color: C.sub, flex: 1 }]} numberOfLines={1}>{g.title}</Text>
        {!!meta && <Text style={[S.sub, { fontSize: 12 }]} numberOfLines={1}>{meta}</Text>}
      </Pressable>
    );
  }
  return (
    <View style={[S.row, styles.row]}>
      <Pressable
        accessibilityRole="checkbox" accessibilityState={{ checked: true }} accessibilityLabel={`رجّع ${g.title}`}
        onPress={undo} hitSlop={10} style={styles.check}
      >
        <Text style={styles.tick}>✓</Text>
      </Pressable>
      <Pressable accessibilityRole="button" onPress={() => onOpen(g.reminders[0])} style={[S.row, { flex: 1, justifyContent: 'space-between' }]}>
        <Text style={[S.text, { color: C.sub, flexShrink: 1 }]} numberOfLines={1}>{g.title}</Text>
        {!!meta && <Text style={[S.sub, { fontSize: 12 }]} numberOfLines={1}>{meta}</Text>}
      </Pressable>
    </View>
  );
}

function ExpiredRow({ r, first, onOpen, pick }: { r: Reminder; first: boolean; onOpen: () => void; pick?: Picking }) {
  // يرجع لـ«مذكرة» بنفس الموعد، فيطلع أحمر لين يعدّل الموعد أو يشيله
  const restore = () => store.updateReminder(r.id, { status: 'active', expiredAt: undefined, doneAt: undefined });
  const meta = [r.deadline ? `موعدها ${formatDeadline(r.deadline)}` : '', r.expiredAt ? `انتهت ${formatWhen(r.expiredAt)}` : '']
    .filter(Boolean).join(' · ');
  const text = (
    <>
      <Text style={[S.text, { color: C.sub }]} numberOfLines={1}>{r.title || 'تذكير'}</Text>
      {!!meta && <Text style={[S.sub, { fontSize: 12 }]} numberOfLines={1}>{meta}</Text>}
    </>
  );
  if (pick) {
    const on = pick.has(r);
    return (
      <Pressable
        accessibilityRole="checkbox" accessibilityState={{ checked: on }} aria-checked={on} accessibilityLabel={r.title || 'تذكير'}
        onPress={() => pick.toggle(r)} style={[S.row, styles.row, first && { borderTopWidth: 0 }, on && styles.rowOn]}
      >
        <Circle on={on} />
        <View style={{ flex: 1 }}>{text}</View>
      </Pressable>
    );
  }
  return (
    <View style={[S.row, styles.row, first && { borderTopWidth: 0 }]}>
      <Pressable accessibilityRole="button" onPress={onOpen} style={{ flex: 1 }}>{text}</Pressable>
      <Pressable
        accessibilityRole="button" accessibilityLabel={`رجّع ${r.title}`} hitSlop={8} onPress={restore}
        style={({ pressed }) => [styles.restore, pressed && { opacity: 0.6 }]}
      >
        <Text style={{ color: C.brand, fontWeight: '700', fontSize: 13 }}>رجّعها</Text>
      </Pressable>
    </View>
  );
}

const styles = sheet(() => ({
  head: { paddingHorizontal: 16, paddingTop: 16 },
  // بدون خط فوق: كل يوم له خط تحت اسمه
  days: { borderBottomWidth: 1, borderColor: C.line },
  restore: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8, borderWidth: 1.5, borderColor: C.line },
  check: { width: 22, height: 22, borderRadius: 6, backgroundColor: C.brandFill, alignItems: 'center', justifyContent: 'center' },
  circleOff: { backgroundColor: 'transparent', borderWidth: 2, borderColor: C.mute },
  tick: { color: C.on, fontWeight: '700', fontSize: 12 },
  rowOn: { backgroundColor: C.brandSoft },
  cancel: { minHeight: 40, paddingHorizontal: 10, justifyContent: 'center' },
  cancelText: { fontSize: 15, fontWeight: '600', color: C.sub, writingDirection: 'rtl' },
  remove: { marginLeft: 8, minHeight: 40, paddingHorizontal: 14, borderRadius: 8, justifyContent: 'center', backgroundColor: C.badSoft },
  removeOn: { backgroundColor: C.badFill },
  removeText: { fontSize: 15, fontWeight: '700', color: C.bad, writingDirection: 'rtl' },
  dayLabel: { paddingTop: 10, paddingBottom: 2, fontWeight: '700' },
  row: { paddingVertical: 11, borderTopWidth: 1, borderTopColor: C.line },
  more: { paddingVertical: 12, borderTopWidth: 1, borderTopColor: C.line },
}));
