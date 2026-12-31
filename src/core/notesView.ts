import type { Priority, Reminder } from './types';

/** خانات «مذكرة»: كل شي، أو الأهم أول، أو اللي لها موعد بس */
export type NotesView = 'all' | 'priority' | 'deadline';

export interface NotesList {
  now: Reminder[];
  /** ما بدأ وقتها («من بكرة») */
  later: Reminder[];
}

const RANK: Record<Priority, number> = { high: 0, normal: 1, low: 2 };

type Compare = (a: Reminder, b: Reminder) => number;

const byPriority: Compare = (a, b) => RANK[a.priority ?? 'normal'] - RANK[b.priority ?? 'normal'];
/** الأقرب أول، وبدون موعد آخر شي. الفرق بين موعدين فاضيين `NaN`، فنقارن بدل ما نطرح */
const byDeadline: Compare = (a, b) => {
  const x = a.deadline || Infinity;
  const y = b.deadline || Infinity;
  return x === y ? 0 : x < y ? -1 : 1;
};
const newest: Compare = (a, b) => b.createdAt - a.createdAt;

const SORTS: Record<NotesView, Compare> = {
  all: newest,
  priority: (a, b) => byPriority(a, b) || byDeadline(a, b) || newest(a, b),
  deadline: (a, b) => byDeadline(a, b) || byPriority(a, b) || newest(a, b),
};

/**
 * اللي باقي (مو «تمت») حسب الخانة: «الكل» كل شي بالأحدث، و«الأولوية» كل شي والأهم أول، و«الموعد» اللي لها آخر موعد بس
 * والأقرب أول (واللي فات موعدها فوق).
 */
export function notesList(reminders: Reminder[], view: NotesView, now: number): NotesList {
  const shown = reminders
    .filter((r) => r.status === 'active' && (view !== 'deadline' || !!r.deadline))
    .sort(SORTS[view]);
  const later = (r: Reminder) => !!r.notBefore && r.notBefore > now;
  return { now: shown.filter((r) => !later(r)), later: shown.filter(later) };
}

/** أسماء اللي بينحذف في سطر التأكيد: «خبز، حليب، بنادول و2 غيرها»، والواحد «وواحد غيرها» */
export function namesLine(rs: Reminder[], max = 3): string {
  const names = rs.map((r) => r.title || 'تذكير');
  const rest = names.length - max;
  return rest > 0 ? `${names.slice(0, max).join('، ')} و${rest === 1 ? 'واحد' : rest} غيرها` : names.join('، ');
}
