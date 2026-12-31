import { describe, expect, it } from 'vitest';
import { namesLine, notesList, type NotesView } from './notesView';
import type { Reminder } from './types';

// الثلاثاء ١٥ سبتمبر ٢٠٢٦، الساعة ٦ مساءً
const NOW = new Date(2026, 8, 15, 18, 0).getTime();
const at = (day: number, h: number) => new Date(2026, 8, day, h, 0).getTime();

const rem = (title: string, createdAt: number, patch: Partial<Reminder> = {}): Reminder => ({
  id: title, title, trigger: 'pass', status: 'active', createdAt, target: null, ...patch,
});
const titles = (rs: Reminder[]) => rs.map((r) => r.title);
const show = (rs: Reminder[], view: NotesView) => titles(notesList(rs, view, NOW).now);

const rs = [
  rem('خبز', 1),
  rem('بنادول', 2, { priority: 'high' }),
  rem('هدية', 3, { deadline: at(18, 17) }),
  rem('دفتر', 4, { priority: 'low', deadline: at(16, 17) }),
  rem('حليب', 5, { priority: 'normal' }),
  rem('دواء', 6, { priority: 'high', deadline: at(17, 17) }),
];

describe('خانات «مذكرة»', () => {
  it('«الكل»: كل شي، والأحدث أول', () => {
    expect(show(rs, 'all')).toEqual(['دواء', 'حليب', 'دفتر', 'هدية', 'بنادول', 'خبز']);
  });
  it('«الأولوية»: كل شي، العالية ثم العادية ثم المنخفضة، وبنفس الأولوية الأقرب موعدًا ثم الأحدث', () => {
    expect(show(rs, 'priority')).toEqual(['دواء', 'بنادول', 'هدية', 'حليب', 'خبز', 'دفتر']);
  });
  it('«الموعد»: اللي لها موعد بس، والأقرب أول', () => {
    expect(show(rs, 'deadline')).toEqual(['دفتر', 'دواء', 'هدية']);
  });
  it('«الموعد»: اللي فات موعده يبقى وفوق، ونفس الموعد الأهم أول', () => {
    const late = rem('عيش', 0, { deadline: at(15, 9) });
    const same = rem('شامبو', 7, { deadline: at(17, 17) });
    expect(show([...rs, late, same], 'deadline')).toEqual(['عيش', 'دفتر', 'دواء', 'شامبو', 'هدية']);
  });
  it('ما فيه شي له موعد: «الموعد» فاضية والباقي لا', () => {
    const none = [rem('خبز', 1), rem('حليب', 2)];
    expect(notesList(none, 'deadline', NOW)).toEqual({ now: [], later: [] });
    expect(show(none, 'all')).toEqual(['حليب', 'خبز']);
  });
  it('اللي ما بدأ وقته في «لاحقًا» بكل خانة، و«الموعد» لو له موعد بس', () => {
    const later = [rem('تمر', 8, { notBefore: at(20, 9) }), rem('ورد', 9, { notBefore: at(20, 9), deadline: at(21, 9) })];
    const all = [...rs, ...later];
    expect(titles(notesList(all, 'all', NOW).later)).toEqual(['ورد', 'تمر']);
    expect(titles(notesList(all, 'priority', NOW).later)).toEqual(['ورد', 'تمر']);
    expect(titles(notesList(all, 'deadline', NOW).later)).toEqual(['ورد']);
    expect(show(all, 'all')).toHaveLength(rs.length);
  });
  it('«تمت» ما تدخل بأي خانة، والأصل ما يتغير ترتيبه', () => {
    const done = rem('قهوة', 10, { status: 'done', deadline: at(16, 9) });
    const all = [...rs, done];
    for (const view of ['all', 'priority', 'deadline'] as const) expect(show(all, view)).not.toContain('قهوة');
    expect(titles(all)).toEqual([...titles(rs), 'قهوة']);
  });
});

describe('سطر أسماء اللي بينحذف', () => {
  it('لين ثلاثة تنكتب كلها', () => {
    expect(namesLine([rem('خبز', 1)])).toBe('خبز');
    expect(namesLine(rs.slice(0, 3))).toBe('خبز، بنادول، هدية');
  });
  it('أكثر من ثلاثة: ثلاثة وعدد الباقي', () => {
    expect(namesLine(rs)).toBe('خبز، بنادول، هدية و3 غيرها');
  });
  it('بدون عنوان', () => {
    expect(namesLine([rem('', 1)])).toBe('تذكير');
  });
});
