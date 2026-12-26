import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { notesList, type NotesView } from '../../../src/core/notesView';
import type { Priority, Reminder } from '../../../src/core/types';
import { isMoving, useEngine } from '../services/engine';
import { useWebDrive } from '../services/webDrive';
import { store, useStore } from '../state/store';
import { formatWhen, isOverdue, MODE_TEXT, placeWithBranch, PRIORITY_LABEL, reminderMeta } from './format';
import { Btn, ScreenHeader, SectionHead } from './parts';
import { draftFromReminder, type Draft } from './ReminderEditor';
import { addSamples } from './samples';
import { C, ROW, S } from './theme';
import { TripModeCard } from './TripModeCard';

const PRIORITY_COLOR: Record<Priority, string> = { high: C.bad, normal: C.warn, low: C.mute };

/** «مذكرة»: التذاكير اللي بتسويها، بثلاث خانات: «الكل» و«الأولوية» و«الموعد» (اللي لها موعد بس) */
export function NotesScreen({ onEdit, onSettings, onMap, onPlan }: {
  onEdit: (d: Draft) => void; onSettings: () => void; onMap: () => void; onPlan: () => void;
}) {
  const reminders = useStore((s) => s.reminders);
  const planning = useStore((s) => s.tripMode) === 'plan';
  const status = useEngine();
  const web = useWebDrive();
  // ملاحظات قبل ما تمشي بس
  const parked = !planning && status.source === 'gps' && !isMoving(status);
  // ما ينحفظ: كل ما تفتح «مذكرة» تبدأ بـ«الكل»
  const [view, setView] = useState<NotesView>('all');

  const { now, later } = useMemo(() => notesList(reminders, view, Date.now()), [reminders, view]);
  const empty = !reminders.some((r) => r.status === 'active');

  const watching = status.source === 'test' || (!planning && status.source !== 'none');
  const statusText = status.source === 'test' ? `مشوار تجريبي · ${MODE_TEXT[status.mode]}`
    : planning ? 'رايح لوجهة، والتنبيهات موقفة'
    : status.source === 'gps' ? (status.waitingFix ? 'ننتظر موقعك' : MODE_TEXT[status.mode])
      : 'المراقبة متوقفة';
  const open = (r: Reminder) => onEdit(draftFromReminder(r));

  return (
    <ScrollView contentContainerStyle={S.scroll}>
      <ScreenHeader
        title="مذكرة" onSettings={onSettings} onMap={onMap}
        sub={<Text style={[S.sub, watching && { color: C.brand, fontWeight: '600' }]}>● {statusText}</Text>}
      />

      <TripModeCard onPlan={onPlan} />

      {!planning && status.gpsError && <Text style={S.note}>{status.gpsError}</Text>}
      {parked && !web.soundReady && (
        <Text style={S.note}>المس الشاشة مرة قبل ما تمشي، عشان يشتغل صوت التنبيه.</Text>
      )}
      {parked && web.screenBlocked && (
        <Text style={S.note}>الشاشة ممكن تقفل وأنت تسوق ويوقف التنبيه. طفّ «توفير الطاقة»، أو خلّ «القفل التلقائي» على «أبدًا».</Text>
      )}

      {empty ? (
        <View style={[S.card, { alignItems: 'stretch' }]}>
          <Text style={S.h2}>ما عندك تذاكير</Text>
          <Text style={S.sub}>اضغط + وأضف أول تذكير</Text>
          <Btn title="أضف أمثلة" onPress={addSamples} />
        </View>
      ) : (
        <>
          <ViewTabs value={view} onChange={setView} count={now.length + later.length} />
          {now.length > 0 ? (
            <List items={now} onOpen={open} />
          ) : view === 'deadline' && later.length === 0 ? (
            <View style={S.card}>
              <Text style={S.h2}>ما فيه شيء له موعد</Text>
              <Text style={S.sub}>اكتب الموعد مع الغرض، مثل «خبز بكرة»، أو افتح التذكير وشغّل «آخر موعد».</Text>
            </View>
          ) : (
            <Text style={S.sub}>ما فيه شيء حاليًا.</Text>
          )}
          {later.length > 0 && (
            <View style={{ gap: 8 }}>
              <SectionHead title="لاحقًا" count={later.length} />
              <List items={later} onOpen={open} />
            </View>
          )}
        </>
      )}
    </ScrollView>
  );
}

const VIEWS: [NotesView, string][] = [['all', 'الكل'], ['priority', 'الأولوية'], ['deadline', 'الموعد']];

/** الخانات وعدد اللي فيها بسطر واحد، بدل خانات وعنوان تحتها (طلب صاحب المشروع: الشاشة ما تكون زحمة) */
function ViewTabs({ value, onChange, count }: { value: NotesView; onChange: (v: NotesView) => void; count: number }) {
  return (
    <View style={[S.row, { justifyContent: 'space-between', marginTop: 2 }]}>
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
      {count > 0 && <Text style={S.sub}>{count}</Text>}
    </View>
  );
}

function List({ items, onOpen }: { items: Reminder[]; onOpen: (r: Reminder) => void }) {
  return (
    <View style={[S.card, { padding: 0, gap: 0 }]}>
      {items.map((r, i) => <Row key={r.id} r={r} first={i === 0} onOpen={() => onOpen(r)} />)}
    </View>
  );
}

function Row({ r, first, onOpen }: { r: Reminder; first: boolean; onOpen: () => void }) {
  const markDone = () => store.updateReminder(r.id, { status: 'done', doneAt: Date.now(), notFoundAt: undefined });
  const overdue = isOverdue(r);
  return (
    <View style={[S.row, styles.row, !first && { borderTopWidth: 1, borderTopColor: C.line }]}>
      <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: false }} accessibilityLabel={`تم ${r.title}`}
        onPress={markDone} hitSlop={8} style={styles.check} />
      <Pressable accessibilityRole="button" onPress={onOpen} style={{ flex: 1 }}>
        <View style={[S.row, { gap: 8 }]}>
          <View
            style={[styles.dot, { backgroundColor: PRIORITY_COLOR[r.priority ?? 'normal'] }]}
            accessibilityLabel={`أولوية ${PRIORITY_LABEL[r.priority ?? 'normal']}`}
          />
          <Text style={[S.text, { fontWeight: '600', flex: 1 }]}>{r.title || 'تذكير'}</Text>
        </View>
        {r.notFoundAt && (
          <Text style={[S.sub, { color: C.warn, fontWeight: '600' }]}>
            ما حصلته في {placeWithBranch(r.notFoundAt.place)} · {formatWhen(r.notFoundAt.at)}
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
}

const styles = StyleSheet.create({
  tabs: { flexDirection: ROW, gap: 4 },
  tab: { paddingHorizontal: 16, paddingVertical: 8, borderRadius: 999 },
  tabOn: { backgroundColor: C.brand },
  tabText: { fontSize: 15, fontWeight: '600', color: C.sub, writingDirection: 'rtl' },
  tabTextOn: { color: '#FFFFFF' },
  row: { paddingHorizontal: 14, paddingVertical: 12, alignItems: 'flex-start', flexDirection: ROW },
  dot: { width: 10, height: 10, borderRadius: 5 },
  expire: { alignSelf: 'center', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, backgroundColor: C.badSoft },
  expireText: { color: C.bad, fontWeight: '700', fontSize: 13 },
  check: { width: 26, height: 26, borderRadius: 13, borderWidth: 2, borderColor: C.line, marginTop: 2 },
});
