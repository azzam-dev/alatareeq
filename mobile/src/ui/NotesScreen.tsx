import * as Location from 'expo-location';
import { memo, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { countReminders } from '../../../src/core/doneGroups';
import { namesLine, notesList, type NotesView } from '../../../src/core/notesView';
import type { Priority, Reminder } from '../../../src/core/types';
import { dots } from '../../../src/core/readableName';
import { useBack } from '../services/back';
import { engine, isMoving, useEngine } from '../services/engine';
import { dismissHome, useHomeScreen } from '../services/homeScreen';
import { useNewAnswer } from '../services/supportChat';
import { useWebDrive } from '../services/webDrive';
import { store, useStore } from '../state/store';
import { BlankSamples, trialStatus } from '../testing/screens';
import { formatWhen, isOverdue, MODE_TEXT, placeWithBranch, PRIORITY_LABEL, reminderMeta } from './format';
import { HomeBtn } from './HomeBtn';
import { Icon } from './Icon';
import { ConfirmBox, IconBtn, ScreenHeader, SectionHead } from './parts';
import { draftFromReminder, type Draft } from './ReminderEditor';
import { useMinute, useSame } from './still';
import { Text } from './Text';
import { C, ROW, S, sheet } from './theme';
import { TripModeCard } from './TripModeCard';

const priorityColor = (p: Priority) => ({ high: C.high, normal: C.normal, low: C.low })[p];

/**
 * «مذكرة»: التذاكير اللي بتسويها، بثلاث خانات: «الكل» و«الأولوية» و«الموعد» (اللي لها موعد بس).
 * الحذف ورا السلة اللي جنب العدد (طلب صاحب المشروع). هذي أغراض لسا ما انجابت، فالحذف شكله غير «تم»: السطر ينشطب بالأحمر وعليه ✕ مو ✓، وما فيه
 * «احذف الكل» بضغطة: «حدد الكل» أول، ثم «احذف»، ثم تأكيد فيه العدد والأسماء.
 */
export const NotesScreen = memo(function NotesScreen({ dark, tabs, onAdd, onEdit, onSettings, onMap, onPlan, onSupport }: {
  dark: boolean; tabs?: ReactNode; onAdd: () => void; onEdit: (d: Draft) => void; onSettings: () => void; onMap?: () => void; onPlan: () => void; onSupport: () => void;
}) {
  const answered = useNewAnswer();
  const reminders = useStore((s) => s.reminders);
  const planning = useStore((s) => s.tripMode) === 'plan';
  const saveFailed = useStore((s) => s.saveFailed);
  const source = useEngine((st) => st.source);
  const mode = useEngine((st) => st.mode);
  const waitingFix = useEngine((st) => st.waitingFix);
  const gpsError = useEngine((st) => st.gpsError);
  const moving = useEngine(isMoving);
  const web = useWebDrive();
  const home = useHomeScreen();
  // ملاحظات قبل ما تمشي بس
  const parked = !planning && source === 'gps' && !moving;
  // ما ينحفظ: كل ما تفتح «مذكرة» تبدأ بـ«الكل»
  const [view, setView] = useState<NotesView>('all');

  const minute = useMinute();
  const { now, later } = useMemo(() => notesList(reminders, view, Date.now()), [reminders, view, minute]);
  const empty = !reminders.some((r) => r.status === 'active');

  const watching = source === 'test' || (!planning && source !== 'none');
  const statusText = source === 'test' ? trialStatus(mode)
    : planning ? 'رايح لوجهة، والتنبيهات موقفة'
    : source === 'gps' ? (waitingFix ? 'ننتظر موقعك' : MODE_TEXT[mode])
      : 'المراقبة متوقفة';
  const open = useSame((r: Reminder) => onEdit(draftFromReminder(r)));

  // قال «بعدين» في الترحيب، أو قفل الموقع: بدونه ما يوصل ولا تنبيه، و«المراقبة متوقفة» لحالها ما تقول وش يسوي
  const off = !planning && !empty && source === 'none' && !gpsError;
  const [geo, setGeo] = useState<'ask' | 'denied' | null>(null);
  useEffect(() => {
    if (!off) { setGeo(null); return; }
    let on = true;
    Location.getForegroundPermissionsAsync()
      .then((p) => { if (on) setGeo(p.status === 'granted' ? null : p.status === 'denied' ? 'denied' : 'ask'); })
      .catch(() => undefined);
    return () => { on = false; };
  }, [off]);

  // `null` = مو في وضع الحذف
  const [picked, setPicked] = useState<ReadonlySet<string> | null>(null);
  const picking = picked !== null && !empty;
  useBack(() => setPicked(null), picking);
  const shown = [...now, ...later];
  // اللي قدامه في الخانة بس: ما ينحذف شي ما يشوفه
  const chosen = picking ? shown.filter((r) => picked.has(r.id)) : [];
  const toggle = useSame((r: Reminder) => {
    const next = new Set(picked);
    if (!next.delete(r.id)) next.add(r.id);
    setPicked(next);
  });
  const pick: Picking | undefined = picking ? { has: (r) => picked.has(r.id), toggle } : undefined;
  const list = { dark, minute, onOpen: open, pick };
  // ينحفظ لما يضغط «احذف»: اللي ينحذف هو نفسه المكتوب في التأكيد
  const [asking, setAsking] = useState<Reminder[] | null>(null);

  return (
    <View style={{ flex: 1 }}>
      {/* سطر الخانات (القطعة رقم ١) يثبت فوق وهو يحدد، عشان «احذف» يبقى قدامه في القائمة الطويلة */}
      <ScrollView contentContainerStyle={S.scroll} stickyHeaderIndices={picking ? [1] : undefined}>
        <View style={{ gap: 14 }}>
          <ScreenHeader
            title="مذكرة" tabs={tabs} onSettings={onSettings} onMap={onMap}
            sub={<Text style={[S.sub, watching && { color: C.brand, fontWeight: '600' }]}>● {statusText}</Text>}
          />
          <TripModeCard onPlan={onPlan} />
          {saveFailed && <Text style={S.note}>الذاكرة مليانة، وآخر تغيير ما انحفظ.</Text>}
          {!planning && gpsError && <Text style={S.note}>{gpsError}</Text>}
          {answered && !moving && (
            <View style={[S.list, S.row, { justifyContent: 'space-between', paddingVertical: 4 }]}>
              <Text style={[S.text, { flex: 1 }]}>الدعم رد عليك.</Text>
              <Pressable accessibilityRole="button" onPress={onSupport} hitSlop={4} style={styles.action}>
                <Text style={[styles.actionText, { color: C.brand }]}>شوفه</Text>
              </Pressable>
            </View>
          )}
          {home.state && home.state !== 'app' && !home.seen && (
            <View style={[S.list, S.row, { justifyContent: 'space-between', paddingVertical: 4 }]}>
              <Text style={[S.text, { flex: 1 }]}>افتحه كتطبيق من شاشتك</Text>
              <HomeBtn />
              <IconBtn icon="close" label="إخفاء" onPress={dismissHome} />
            </View>
          )}
          {off && geo && (
            <View style={[S.list, S.row, { justifyContent: 'space-between', paddingVertical: 4 }]}>
              <Text style={[S.text, { flexShrink: 1 }]}>{geo === 'ask' ? 'ننبهك لما تسمح بموقعك.' : 'موقعك مقفل، فما ننبهك.'}</Text>
              <Pressable accessibilityRole="button" onPress={geo === 'ask' ? () => void engine.startGps() : onSettings} hitSlop={4} style={styles.action}>
                <Text style={[styles.actionText, { color: C.brand }]}>{geo === 'ask' ? 'اسمح' : 'الإعدادات'}</Text>
              </Pressable>
            </View>
          )}
          {parked && !web.soundReady && (
            <Text style={S.note}>المس الشاشة عشان يشتغل الصوت.</Text>
          )}
          {parked && web.screenBlocked && (
            <Text style={S.note}>لو قفلت الشاشة يوقف التنبيه. طفّ «توفير الطاقة»، أو خلّ «القفل التلقائي» على «أبدًا».</Text>
          )}
        </View>

        {/* قطعتين: ScrollView في iPhone ياخذ تنسيق القطعة اللي تثبت لغلافها، فترتيب السطر لازم يكون داخلها */}
        {!empty && (
          <View style={styles.pin}>
            <View style={styles.bar}>
              {picking ? (
                <PickBar
                  count={chosen.length} onCancel={() => setPicked(null)} onDelete={() => setAsking(chosen)}
                  onAll={shown.length > 1 ? () => setPicked(new Set(shown.map((r) => r.id))) : undefined}
                />
              ) : <ViewTabs value={view} onChange={setView} count={shown.length} onDelete={() => setPicked(new Set())} />}
            </View>
          </View>
        )}

        <View style={{ gap: 14 }}>
          {empty ? (
            <BlankPage onAdd={onAdd} />
          ) : now.length > 0 ? (
            <List items={now} {...list} />
          ) : view === 'deadline' && later.length === 0 ? (
            <View>
              <Text style={S.empty}>ولا غرض له موعد.</Text>
              <Text style={S.emptySub}>لو عندك شي مستعجل اكتبه بموعده، مثل «خبز بكرة».</Text>
            </View>
          ) : (
            <Text style={S.sub}>ما فيه شيء حاليًا.</Text>
          )}
          {later.length > 0 && (
            <View style={{ gap: 8 }}>
              <SectionHead title="لاحقًا" count={later.length} />
              <List items={later} {...list} />
            </View>
          )}
        </View>
      </ScrollView>
      {asking && (
        <ConfirmBox
          title={`تحذف ${countReminders(asking.length)}؟`} note={`${namesLine(asking)}. ما ترجع بعدين.`} action="احذف"
          onConfirm={() => { store.deleteActive(new Set(asking.map((r) => r.id))); setAsking(null); setPicked(null); }}
          onCancel={() => setAsking(null)}
        />
      )}
    </View>
  );
});

/** وضع الحذف: السطر كامل يحدد، وما فيه «تم» ولا فتح */
interface Picking {
  has: (r: Reminder) => boolean;
  toggle: (r: Reminder) => void;
}

const VIEWS: [NotesView, string][] = [['all', 'الكل'], ['priority', 'الأولوية'], ['deadline', 'الموعد']];

/** الخانات، وعدد اللي فيها وجنبه سلة الحذف (مكانها بطلب صاحب المشروع)، بسطر واحد */
function ViewTabs({ value, onChange, count, onDelete }: {
  value: NotesView; onChange: (v: NotesView) => void; count: number; onDelete: () => void;
}) {
  return (
    <>
      <View accessibilityRole="tablist" style={styles.tabs}>
        {VIEWS.map(([id, label]) => (
          <Pressable
            key={id} accessibilityRole="tab" accessibilityState={{ selected: value === id }} aria-selected={value === id}
            onPress={() => onChange(id)} hitSlop={{ top: 6, bottom: 6 }} style={[styles.tab, value === id && styles.tabOn]}
          >
            <Text style={[styles.tabText, value === id && styles.tabTextOn]}>{label}</Text>
          </Pressable>
        ))}
      </View>
      {count > 0 && (
        <View style={[S.row, { gap: 2, marginLeft: -9 }]}>
          <Text style={[S.sub, { fontSize: 15 }]}>{count}</Text>
          <IconBtn icon="trash" label="حذف من «مذكرة»" onPress={onDelete} />
        </View>
      )}
    </>
  );
}

/** وهو يحدد: نفس سطر الخانات وبنفس ارتفاعه، فما يتحرك شي في الشاشة */
function PickBar({ count, onCancel, onAll, onDelete }: { count: number; onCancel: () => void; onAll?: () => void; onDelete: () => void }) {
  return (
    <>
      <Text style={[S.text, { flexShrink: 1, color: C.sub }]} numberOfLines={1}>اضغط اللي ما تبيه</Text>
      <View style={[S.row, { gap: 4 }]}>
        <Pressable accessibilityRole="button" onPress={onCancel} hitSlop={4} style={styles.action}>
          <Text style={styles.actionText}>إلغاء</Text>
        </Pressable>
        {count > 0 ? (
          <Pressable accessibilityRole="button" onPress={onDelete} hitSlop={4} style={({ pressed }) => [styles.remove, pressed && { opacity: 0.7 }]}>
            <Text style={styles.removeText}>احذف ({count})</Text>
          </Pressable>
        ) : onAll && (
          <Pressable accessibilityRole="button" onPress={onAll} hitSlop={4} style={[styles.action, { paddingLeft: 0 }]}>
            <Text style={[styles.actionText, { color: C.bad }]}>حدد الكل</Text>
          </Pressable>
        )}
      </View>
    </>
  );
}

/** «مذكرة» قبل أول غرض: ورقة مسطّرة، وأول سطر ينكتب فيه على طول */
function BlankPage({ onAdd }: { onAdd: () => void }) {
  return (
    <View style={{ gap: 14 }}>
      <View style={S.list}>
        <Pressable accessibilityRole="button" onPress={onAdd} style={[S.row, styles.row, { alignItems: 'center' }]}>
          <View style={styles.check} />
          <Text style={[S.text, { fontSize: 18, lineHeight: 28, color: C.sub }]}>اكتب أول غرض</Text>
        </Pressable>
        {[1, 2, 3].map((i) => <View key={i} style={styles.blank} />)}
      </View>
      <BlankSamples />
    </View>
  );
}

/** اللي يغيّر شكل السطر غير الغرض نفسه: الوضع، والوقت («فات موعده»). السطور عليها `memo`، فاللي ما تغيّر ما ينرسم من جديد */
interface Look { dark: boolean; minute: number }

function List({ items, onOpen, pick, ...look }: Look & { items: Reminder[]; onOpen: (r: Reminder) => void; pick?: Picking }) {
  return (
    <View style={S.list}>
      {items.map((r, i) => (pick
        ? <PickRow key={r.id} r={r} first={i === 0} on={pick.has(r)} onPress={pick.toggle} {...look} />
        : <Row key={r.id} r={r} first={i === 0} onOpen={onOpen} {...look} />))}
    </View>
  );
}

const PickRow = memo(function PickRow({ r, first, on, onPress }: Look & { r: Reminder; first: boolean; on: boolean; onPress: (r: Reminder) => void }) {
  return (
    <Pressable
      accessibilityRole="checkbox" accessibilityState={{ checked: on }} aria-checked={on} accessibilityLabel={`حدد ${r.title || 'تذكير'} للحذف`}
      onPress={() => onPress(r)} style={[S.row, styles.row, !first && { borderTopWidth: 1, borderTopColor: C.line }]}
    >
      <View style={[styles.check, on && styles.checkBad]}>{on && <Icon name="close" size={16} color={C.on} />}</View>
      <View style={{ flex: 1 }}>
        <Text style={[S.text, { fontWeight: '600' }, on && styles.struck]}>{r.title || 'تذكير'}</Text>
        <Text style={S.sub}>{reminderMeta(r).join(' · ')}</Text>
      </View>
    </Pressable>
  );
});

const Row = memo(function Row({ r, first, onOpen }: Look & { r: Reminder; first: boolean; onOpen: (r: Reminder) => void }) {
  const markDone = () => store.updateReminder(r.id, { status: 'done', doneAt: Date.now(), notFoundAt: undefined });
  const overdue = isOverdue(r);
  return (
    <View style={[S.row, styles.row, !first && { borderTopWidth: 1, borderTopColor: C.line }]}>
      <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: false }} accessibilityLabel={`تم ${r.title}`}
        onPress={markDone} hitSlop={8} style={styles.check} />
      <Pressable accessibilityRole="button" onPress={() => onOpen(r)} style={{ flex: 1 }}>
        <View style={[S.row, { gap: 8 }]}>
          <View
            style={[styles.dot, { backgroundColor: priorityColor(r.priority ?? 'normal') }]}
            accessibilityLabel={`أولوية ${PRIORITY_LABEL[r.priority ?? 'normal']}`}
          />
          <Text style={[S.text, { fontWeight: '600', flex: 1 }]}>{r.title || 'تذكير'}</Text>
        </View>
        {r.notFoundAt && (
          <Text style={[S.sub, { color: C.warn, fontWeight: '600' }]}>
            ما حصلته في {dots(placeWithBranch(r.notFoundAt.place), formatWhen(r.notFoundAt.at))}
          </Text>
        )}
        <Text style={[S.sub, overdue && { color: C.bad, fontWeight: '600' }]}>
          {reminderMeta(r).join(' · ')}
        </Text>
      </Pressable>
      {overdue && (
        // فات موعده وما جبته: ينتقل لـ«تمت» تحت «انتهى موعدها»، وقبلها يبقى هنا وينبّه لو مريت
        <Pressable
          accessibilityRole="button" accessibilityLabel={`انتهى ${r.title}`} hitSlop={8}
          onPress={() => store.updateReminder(r.id, { status: 'done', expiredAt: Date.now(), notFoundAt: undefined })}
          style={({ pressed }) => [styles.expire, pressed && { opacity: 0.6 }]}
        >
          <Text style={styles.expireText}>انتهى</Text>
        </Pressable>
      )}
    </View>
  );
});

const styles = sheet(() => ({
  // خلفيته بعرض الشاشة: لما يثبت فوق ما تبان القائمة من تحته
  pin: { marginHorizontal: -16, paddingHorizontal: 16, backgroundColor: C.bg },
  bar: { flexDirection: ROW, alignItems: 'center', justifyContent: 'space-between', gap: 10, height: 44 },
  action: { minHeight: 40, paddingHorizontal: 10, justifyContent: 'center' },
  actionText: { fontSize: 15, fontWeight: '600', color: C.sub, writingDirection: 'rtl' },
  remove: { minHeight: 36, paddingHorizontal: 14, borderRadius: 8, justifyContent: 'center', backgroundColor: C.badFill },
  removeText: { fontSize: 15, fontWeight: '700', color: C.on, writingDirection: 'rtl' },
  checkBad: { backgroundColor: C.badFill, borderColor: C.badFill, alignItems: 'center', justifyContent: 'center' },
  struck: { color: C.bad, textDecorationLine: 'line-through' },
  tabs: { flexDirection: ROW, gap: 22 },
  tab: { paddingVertical: 6, borderBottomWidth: 2.5, borderBottomColor: 'transparent' },
  tabOn: { borderBottomColor: C.brand },
  tabText: { fontSize: 16, fontWeight: '600', color: C.sub, writingDirection: 'rtl' },
  tabTextOn: { color: C.ink, fontWeight: '700' },
  blank: { height: 53, borderTopWidth: 1, borderTopColor: C.line },
  row: { paddingVertical: 12, alignItems: 'flex-start', flexDirection: ROW },
  dot: { width: 8, height: 8, borderRadius: 4 },
  expire: { alignSelf: 'center', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8, backgroundColor: C.badSoft },
  expireText: { color: C.bad, fontWeight: '700', fontSize: 13 },
  check: { width: 24, height: 24, borderRadius: 7, borderWidth: 2, borderColor: C.mute, marginTop: 2 },
}));
