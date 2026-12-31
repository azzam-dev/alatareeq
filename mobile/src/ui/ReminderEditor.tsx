import { useMemo, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, View } from 'react-native';
import { errandTitle, targetLabel } from '../../../src/core/compose';
import { cleanTitle, joinItems, splitItems } from '../../../src/core/items';
import { learnFromEdit } from '../../../src/core/learned';
import { alertNote, isSilent } from '../../../src/core/placeSource';
import { categoriesFor } from '../../../src/core/reminderInput';
import type { Priority, Reminder, RemindBefore, SpecificPlace, Target } from '../../../src/core/types';
import { savedName } from '../../../src/core/readableName';
import { familyErrands, isUrgent } from '../../../src/core/family';
import { useBack } from '../services/back';
import { family, useFamily } from '../services/family';
import { confirmDelete, openPlaceInGoogleMaps } from '../services/device';
import { store, uid } from '../state/store';
import { BrandField } from './BrandField';
import { CategoryPicker } from './CategoryPicker';
import { DeadlineField } from './DeadlineField';
import { formatWhen, placeBranch, PRIORITY_LABEL } from './format';
import { Btn, HelpTitle, LinkBtn, Seg, ToggleRow } from './parts';
import { Text, TextInput } from './Text';
import { C, ROW, S } from './theme';

export interface Draft {
  id?: string;
  title: string;
  target: Target | null;
  notBefore?: number;
  /** آخر موعد للغرض */
  deadline?: number;
  priority?: Priority;
  remindBefore?: RemindBefore;
  raw?: string;
  /** رسالة فوق المحرر، مثل «اختر وين تبي أذكرك» */
  notice?: string;
  /** اسم محل كتبه وقال «لا» على اقتراحنا: يطلع في «براند أو اسم» يصلحه */
  brandText?: string;
  donePlace?: SpecificPlace;
  doneAt?: number;
  /** غرض في مذكرة العائلة */
  shared?: boolean;
  urgent?: boolean;
}

export function draftFromReminder(r: Reminder): Draft {
  // نوع ما له محلات (نظارات) محفوظ من قبل: يختار محل بدل ما يبقى ساكت
  const silent = r.status === 'active' && isSilent(r.target);
  return {
    id: r.id, title: r.title, target: silent ? null : r.target, notice: silent ? NO_SHOPS : undefined, notBefore: r.notBefore, deadline: r.deadline, priority: r.priority,
    remindBefore: r.remindBefore, raw: r.raw, donePlace: r.status === 'done' ? r.donePlace : undefined, doneAt: r.doneAt,
    ...(r.family ? { shared: true, urgent: isUrgent(r, Date.now()) } : {}),
  };
}

const NO_SHOPS = 'ما نعرف محلات هالنوع، فما كان ينبهك. اكتب اسم المحل من «براند أو اسم»، أو اختر نوع ثاني.';

type TargetMode = 'category' | 'brand';

export function ReminderEditor({ draft, onClose }: { draft: Draft; onClose: () => void }) {
  useBack(onClose);
  const [title, setTitle] = useState(draft.title);
  const [target, setTarget] = useState<Target | null>(draft.target);
  const [deadline, setDeadline] = useState<number | undefined>(draft.deadline);
  const [priority, setPriority] = useState<Priority>(draft.priority ?? 'normal');
  const [remind, setRemind] = useState<RemindBefore | undefined>(draft.remindBefore);
  const [mode, setMode] = useState<TargetMode>(
    draft.target?.kind === 'brand' || (!draft.target && draft.brandText) ? 'brand' : 'category');
  const [brandText, setBrandText] = useState(draft.target?.kind === 'brand' ? draft.target.label : draft.brandText ?? '');
  const [urgent, setUrgent] = useState(!!draft.urgent);
  const fam = useFamily();
  const items = useMemo(() => splitItems(title), [title]);
  // الحذف (والنقل من العائلة) للي كتبه ولصاحب العائلة
  const canDelete = !draft.shared || fam.owner || !!familyErrands(fam).find((r) => r.id === draft.id)?.family?.mine;

  const cats = target?.kind === 'category' ? target.categories : [];

  // كل تذكير لازم يكون له محل، والبراند ما يصير محل إلا بعد «نعم» على «تقصد كذا؟»
  const valid = !!target;

  const save = () => {
    if (!target) return;
    const base = {
      title: cleanTitle(title) || errandTitle(target),
      trigger: 'pass' as const,
      target,
      notBefore: draft.notBefore,
      deadline,
      priority,
      // الافتراضي ما ينحفظ، واللي ما يناسب نوع الموعد يرجع للافتراضي وقت التنبيه
      remindBefore: deadline === undefined ? undefined : remind,
    };
    // كل غرض تذكير مستقل: الأول يحدّث هذا التذكير، والباقي تذاكير جديدة بنفس المحل والموعد والأولوية
    // (تذكير خلص ما ينقسم، عشان ما يرجع منه تذاكير نشطة)
    const [first, ...rest] = items.length > 1 && !draft.doneAt ? items : [base.title];
    if (draft.shared) {
      const e = { target, deadline, urgent };
      if (draft.id) family.edit({ id: draft.id, title: first, ...e }); else family.add({ id: uid(), title: first, ...e });
      for (const item of rest) family.add({ id: uid(), title: item, ...e });
      onClose();
      return;
    }
    // انحذف وهو مفتوح (نافذة ثانية): يرجع بدل ما يضيع اللي كتبه
    const there = !!draft.id && store.get().reminders.some((r) => r.id === draft.id);
    if (there) store.updateReminder(draft.id!, { ...base, title: first, lastNotifiedAt: undefined, snoozedUntil: undefined });
    else store.addReminder({ id: uid(), status: draft.doneAt ? 'done' : 'active', doneAt: draft.doneAt, donePlace: draft.donePlace, createdAt: Date.now(), raw: draft.raw, ...base, title: first });
    for (const item of rest) store.addReminder({ id: uid(), status: 'active', createdAt: Date.now(), raw: draft.raw, ...base, title: item });
    // غيّر محل غرض واحد: نتعلمه للمرة الجاية، والرسالة تحت فيها «تراجع»
    const learn = learnFromEdit([first, ...rest], draft.target, target, Date.now());
    if (learn) store.learn(learn.key, learn.place);
    onClose();
  };

  const remove = () => {
    confirmDelete('نحذف التذكير؟', title || undefined, () => { if (draft.shared) family.remove([draft.id!]); else store.deleteReminder(draft.id!); onClose(); });
  };

  /** بين «مذكرتي» و«العائلة»، مثل ما هو محفوظ */
  const move = () => {
    const r = store.all().find((x) => x.id === draft.id);
    if (r?.target && r.family) {
      store.addReminder({ id: uid(), title: r.title, target: r.target, deadline: r.deadline, trigger: 'pass', status: 'active', createdAt: Date.now() });
      family.remove([r.id]);
    } else if (r?.target) {
      family.add({ id: uid(), title: r.title, target: r.target, deadline: r.deadline });
      store.deleteReminder(r.id);
    }
    onClose();
  };

  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <KeyboardAvoidingView style={{ flex: 1, backgroundColor: C.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={S.scroll} keyboardShouldPersistTaps="handled">
          <View style={[S.row, { justifyContent: 'space-between' }]}>
            <Text style={S.h1}>{draft.shared ? 'غرض للعائلة' : draft.id ? 'تعديل التذكير' : 'تذكير جديد'}</Text>
            <Btn title="إغلاق" kind="ghost" onPress={onClose} />
          </View>

          {draft.notice && !target && <Text style={S.note}>{draft.notice}</Text>}

          {draft.donePlace && (
            <View style={[S.card, { backgroundColor: C.brandSoft, borderColor: 'transparent' }]}>
              <Text style={S.sub}>خلّصته من{draft.doneAt ? ` · ${formatWhen(draft.doneAt)}` : ''}</Text>
              <Text style={[S.h2, { fontSize: 20 }]}>{savedName(draft.donePlace.name)}</Text>
              {placeBranch(draft.donePlace) && <Text style={[S.text, { fontWeight: '600' }]}>فرع {placeBranch(draft.donePlace)}</Text>}
              <Btn title="افتح في خرائط Google" kind="primary"
                onPress={() => openPlaceInGoogleMaps({ ...draft.donePlace!, branch: placeBranch(draft.donePlace!) })} />
            </View>
          )}

          <Text style={S.h2}>وش تبي تتذكر؟</Text>
          <TextInput style={S.input} value={title} onChangeText={setTitle} placeholder="مثال: خبز وحليب" placeholderTextColor={C.sub} />
          {items.length > 1 && (
            <>
              <Text style={S.sub}>الأغراض</Text>
              <View style={{ flexDirection: ROW, flexWrap: 'wrap', gap: 8 }}>
                {items.map((item, i) => (
                  <Pressable
                    key={`${i}-${item}`} accessibilityRole="button" accessibilityLabel={`شيل ${item}`}
                    onPress={() => setTitle(joinItems(items.filter((_, j) => j !== i)))}
                    style={({ pressed }) => ({
                      flexDirection: ROW, alignItems: 'center', gap: 6, paddingVertical: 6, paddingHorizontal: 12,
                      borderRadius: 999, borderWidth: 1, borderColor: C.line, backgroundColor: C.card, opacity: pressed ? 0.6 : 1,
                    })}
                  >
                    <Text style={S.text}>{item}</Text>
                    <Text style={{ color: C.sub, fontSize: 16, fontWeight: '700' }}>✕</Text>
                  </Pressable>
                ))}
              </View>
            </>
          )}

          {draft.shared ? <ToggleRow label="مستعجل" color={C.bad} value={urgent} onChange={setUrgent} /> : (
            <>
              <Text style={S.sub}>الأولوية</Text>
              <Seg<Priority>
                options={(['high', 'normal', 'low'] as const).map((p): [Priority, string] => [p, PRIORITY_LABEL[p]])}
                value={priority} onChange={setPriority}
              />
            </>
          )}

          <DeadlineField shared={draft.shared} deadline={deadline} remind={remind} onChange={setDeadline} onRemindChange={setRemind} />

          <HelpTitle title="وين؟" help="تقدر تختار أكثر من فئة. الفئة تعطيك فرص أكثر لأن أي فرع على طريقك ينفع." />
          {target && <Text style={[S.text, { fontWeight: '700' }]}>{targetLabel(target)}</Text>}
          {alertNote(target) && <Text style={S.sub}>ينبهك عند {alertNote(target)}.</Text>}
          {target?.kind !== 'place' && (
            <>
              <Seg<TargetMode> options={[['category', 'فئة'], ['brand', 'براند أو اسم']]} value={mode} onChange={setMode} />
              {mode === 'category' ? (
                <CategoryPicker
                  title={title} value={cats}
                  onChange={(next) => setTarget(next.length ? { kind: 'category', categories: next } : null)}
                  onSearchName={(q) => {
                    setMode('brand');
                    setBrandText(q);
                    setTarget(null);
                  }}
                />
              ) : (
                <BrandField
                  value={brandText} item={categoriesFor(title)} confirmed={target?.kind === 'brand'}
                  onChange={(v) => { setBrandText(v); setTarget(null); }}
                  onConfirm={(t) => { setBrandText(t.label); setTarget(t); }}
                />
              )}
            </>
          )}

          <View style={[S.row, { marginTop: 8 }]}>
            <Btn title="حفظ" kind="primary" onPress={save} disabled={!valid} flex />
            {draft.id && canDelete && <Btn title="حذف" kind="danger" onPress={remove} />}
          </View>
          {draft.id && !draft.doneAt && fam.state === 'in' && canDelete && (
            <View style={{ alignItems: 'center', marginTop: 6 }}><LinkBtn title={draft.shared ? 'انقله لمذكرتي' : 'انقله للعائلة'} onPress={move} /></View>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}
