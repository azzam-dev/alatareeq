import { memo, useMemo, useState, type ReactNode } from 'react';
import { Modal, Pressable, ScrollView, View } from 'react-native';
import { familyActive, familyDone, familyErrands, isLocked, isUrgent } from '../../../src/core/family';
import { dots } from '../../../src/core/readableName';
import type { Reminder } from '../../../src/core/types';
import { useBack } from '../services/back';
import { account, useAccount } from '../services/account';
import { showNotice } from '../services/device';
import { useEngine } from '../services/engine';
import { family, useFamily } from '../services/family';
import { formatWhen, isOverdue, placeWithBranch, reminderMeta } from './format';
import { Icon } from './Icon';
import { Btn, NavRow, Panel, ScreenHeader, useCalm } from './parts';
import { draftFromReminder, type Draft } from './ReminderEditor';
import { useMinute } from './still';
import { Text } from './Text';
import { C, S, sheet } from './theme';

export type FamilyPage = 'create' | 'join' | 'code' | 'people';
export const offline = () => showNotice('ما وصلنا', 'شيّك على النت وجرّب.');

/** «العائلة» في «مذكرة»: بداية لو ما عنده، وإلا القائمة المشتركة */
export const FamilyNotes = memo(function FamilyNotes({ tabs, onSettings, onEdit, onPage }: { dark: boolean; tabs: ReactNode; onSettings: () => void; onEdit: (d: Draft) => void; onPage: (p: FamilyPage) => void }) {
  const f = useFamily();
  const gpsError = useEngine((st) => st.gpsError);
  // «مستعجل» ينتهي والقفل ينفك بالوقت
  useMinute();
  const { user } = useAccount();
  const items = useMemo(() => familyErrands(f), [f]);
  const list = familyActive(items, Date.now());
  /** ضغط غرض مقفل */
  const [held, setHeld] = useState<string | null>(null);
  const locked = list.find((r) => r.id === held && isLocked(r));
  const open = (p: FamilyPage) => (user ? onPage(p) : account.openSignIn());
  return (
    <View style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={S.scroll}>
        <ScreenHeader title="العائلة" tabs={tabs} onSettings={onSettings} />
        {f.state === 'none' && (
          <>
            <Text style={S.sub}>مذكرة وحدة للبيت. أي واحد يكتب، وأي واحد يجيب.</Text>
            <Panel>
              <NavRow title="سوّ عائلة" sub="وترسل لهم رمزها" onPress={() => open('create')} />
              <NavRow title="عندي رمز" sub="وتدخل مع أهلك" onPress={() => open('join')} />
            </Panel>
          </>
        )}
        {f.state === 'wait' && <Waiting />}
        {f.state === 'in' && (
          <>
            <Pressable accessibilityRole="button" accessibilityLabel="أهل البيت" onPress={() => onPage('people')} hitSlop={8} style={({ pressed }) => [S.row, { justifyContent: 'space-between' }, pressed && { opacity: 0.6 }]}>
              <Text style={[S.sub, { flex: 1 }]} numberOfLines={1}>{f.members.length > 1 ? f.members.map((m) => m.name).join('، ') : 'أنت لحالك. أرسل لهم الرمز'}</Text>
              <View style={{ transform: [{ rotate: '90deg' }] }}><Icon name="down" size={18} color={C.sub} /></View>
            </Pressable>
            {gpsError && <Text style={S.note}>{gpsError}</Text>}
            {f.asking.map((a) => (
              <Pressable key={a.id} accessibilityRole="button" onPress={() => onPage('people')} style={[S.list, S.row, { justifyContent: 'space-between', paddingVertical: 10 }]}>
                <Text style={[S.text, { flex: 1 }]}>طلب دخول: {a.name}</Text>
                <Text style={[S.text, { color: C.brand, fontWeight: '600' }]}>شوفه</Text>
              </Pressable>
            ))}
            {list.length ? (
              <View style={S.list}>
                {list.map((r, i) => <Row key={r.id} r={r} first={i === 0} onOpen={() => (isLocked(r) ? setHeld(r.id) : onEdit(draftFromReminder(r)))} />)}
              </View>
            ) : (
              <View>
                <Text style={S.empty}>ما فيه شي ناقص.</Text>
                <Text style={S.emptySub}>اضغط + واكتب وش تبون.</Text>
              </View>
            )}
          </>
        )}
      </ScrollView>
      {locked && <LockedBox r={locked} canDelete={locked.family!.mine || f.owner} onClose={() => setHeld(null)} />}
    </View>
  );
});

function Waiting() {
  const [busy, setBusy] = useState(false);
  const cancel = async () => { setBusy(true); const ok = await family.leave(); setBusy(false); if (!ok) offline(); };
  return (
    <>
      <View>
        <Text style={S.empty}>ننتظر موافقتهم.</Text>
        <Text style={S.emptySub}>أول ما يقبلونك تطلع لك القائمة هنا.</Text>
      </View>
      <Btn title={busy ? 'لحظة…' : 'الغِ الطلب'} disabled={busy} onPress={() => void cancel()} />
    </>
  );
}

function Row({ r, first, onOpen }: { r: Reminder; first: boolean; onOpen: () => void }) {
  const t = r.family!;
  const lock = isLocked(r);
  const urgent = isUrgent(r, Date.now());
  return (
    <View style={[styles.row, !first && { borderTopWidth: 1, borderTopColor: C.line }, lock && styles.lock]}>
      <View style={[S.row, { alignItems: 'flex-start' }]}>
        {lock ? <View style={styles.icon}><Icon name="lock" size={20} color={C.brand} /></View> : (
          <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: false }} accessibilityLabel={`انجاب ${r.title}`} onPress={() => family.done([r.id])} hitSlop={8} style={styles.check} />
        )}
        <Pressable accessibilityRole="button" onPress={onOpen} style={{ flex: 1 }}>
          <Text style={[S.text, { fontWeight: '600' }, lock && { color: C.sub }]}>{r.title}</Text>
          {lock ? <Text style={[S.sub, { color: C.brand, fontWeight: '600' }]}>{t.holder ? `فيه من يجيبه: ${t.holder}` : 'فيه من يجيبه'}</Text> : (
            <>
              {r.notFoundAt && <Text style={[S.sub, { color: C.warn, fontWeight: '600' }]}>ما حصلته في {dots(placeWithBranch(r.notFoundAt.place), formatWhen(r.notFoundAt.at))}</Text>}
              <Text style={[S.sub, isOverdue(r) && { color: C.bad, fontWeight: '600' }]}>{dots(...reminderMeta(r), t.mine ? 'منك' : t.by && `من ${t.by}`)}</Text>
            </>
          )}
        </Pressable>
        {t.held === 'me' ? <Text style={styles.chip}>عليك</Text> : urgent && <Text style={[styles.chip, styles.red]}>مستعجل</Text>}
      </View>
      {t.held === 'me' && <Btn title="ما راح أجيبه" onPress={() => family.release([r.id])} />}
    </View>
  );
}

/** غرض فيه من يجيبه: ما ينعدل ولا ينفك. بس لو جابه هو قبله، أو ما عاد يبيه اللي كتبه، يقول واللي رايح يوصله الخبر */
function LockedBox({ r, canDelete, onClose }: { r: Reminder; canDelete: boolean; onClose: () => void }) {
  useBack(onClose);
  const calm = useCalm(r.id);
  const act = (fn: (ids: string[]) => void) => calm(() => { fn([r.id]); onClose(); });
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.box} accessibilityViewIsModal>
          <Text style={[S.h2, { textAlign: 'center', fontSize: 19 }]}>{r.title}</Text>
          <Text style={[S.sub, { textAlign: 'center', marginBottom: 8 }]}>{r.family!.holder ? `فيه من يجيبه: ${r.family!.holder}` : 'فيه من يجيبه'}</Text>
          <Btn title="انجاب خلاص" kind="primary" onPress={act(family.done)} />
          {canDelete && <Btn title="احذفه" onPress={act(family.remove)} />}
          <Btn title="رجوع" kind="ghost" onPress={onClose} />
        </View>
      </View>
    </Modal>
  );
}

/** «2026-12-31» ← اليوم */
const dayName = (day: string) => formatWhen(new Date(`${day}T12:00:00`).getTime(), false);

/** «تمت» العائلة: مين جابه وبأي يوم، بدون ساعة ولا محل */
export const FamilyDone = memo(function FamilyDone({ tabs, onSettings }: { dark: boolean; tabs: ReactNode; onSettings: () => void }) {
  const f = useFamily();
  const days = useMemo(() => familyDone(familyErrands(f)), [f]);
  return (
    <ScrollView contentContainerStyle={S.scroll}>
      <ScreenHeader title="العائلة" tabs={tabs} onSettings={onSettings} />
      {!days.length && (
        <View>
          <Text style={S.empty}>ما انجاب شي للحين.</Text>
          <Text style={S.emptySub}>اللي ينجاب ينتقل هنا، ومعه اسم اللي جابه.</Text>
        </View>
      )}
      {days.map((d) => (
        <View key={d.day} style={{ gap: 6 }}>
          <Text style={S.h2}>{dayName(d.day)}</Text>
          <View style={S.list}>
            {d.errands.map((r, i) => (
              <View key={r.id} style={[S.row, styles.row, { flexDirection: S.row.flexDirection }, i > 0 && { borderTopWidth: 1, borderTopColor: C.line }]}>
                <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: true }} accessibilityLabel={`رجّع ${r.title}`} onPress={() => family.undo([r.id])} hitSlop={8} style={[styles.check, styles.on]}>
                  <Text style={{ color: C.on, fontWeight: '700', fontSize: 13 }}>✓</Text>
                </Pressable>
                <View style={{ flex: 1 }}>
                  <Text style={S.text}>{r.title}</Text>
                  <Text style={S.sub}>{r.family!.doneBy ? `انجاب: ${r.family!.doneBy}` : 'انجاب'}</Text>
                </View>
              </View>
            ))}
          </View>
        </View>
      ))}
    </ScrollView>
  );
});

const styles = sheet(() => ({
  row: { paddingVertical: 12, gap: 10 },
  lock: { backgroundColor: C.brandSoft, marginHorizontal: -8, paddingHorizontal: 8 },
  check: { width: 24, height: 24, borderRadius: 7, borderWidth: 2, borderColor: C.mute, marginTop: 2 },
  on: { backgroundColor: C.brandFill, borderColor: C.brandFill, alignItems: 'center', justifyContent: 'center' },
  icon: { width: 24, alignItems: 'center', marginTop: 3 },
  chip: { fontSize: 13, fontWeight: '700', color: C.brand, backgroundColor: C.brandSoft, paddingHorizontal: 10, paddingVertical: 3, borderRadius: 7, overflow: 'hidden', writingDirection: 'rtl' },
  red: { color: C.bad, backgroundColor: C.badSoft },
  backdrop: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28, backgroundColor: C.shadeBox },
  box: { width: '100%', maxWidth: 340, padding: 20, gap: 8, borderRadius: 14, backgroundColor: C.card },
}));
