import { describe, expect, it } from 'vitest';
import { offset } from './geo';
import { sameStore } from './sameStore';

// محطة اليمامة في الزلفي: موقعها عند TomTom، وعند Google على بعد ١٤ م
const TT = { name: 'محطة اليمامة', lat: 26.307219, lon: 44.799693 };
const near = (m: number) => offset(TT, 0, m);

describe('نفس المحل عند مصدرين', () => {
  it('نفس الاسم وقريب: نفس المحل', () => {
    expect(sameStore(TT, { name: 'محطة اليمامة', ...near(14) })).toBe(true);
    // اختلاف الكتابة والإنجليزي جنب العربي
    expect(sameStore(TT, { name: 'محطه يمامه Yamama', ...near(30) })).toBe(true);
    expect(sameStore({ ...TT, name: 'صيدلية النهدي' }, { name: 'Nahdi | صيدليه النهدى', ...near(40) })).toBe(true);
  });
  it('بعيد أكثر من ٦٠ م: محل ثاني حتى لو نفس الاسم (فرع ثاني)', () => {
    expect(sameStore(TT, { name: 'محطة اليمامة', ...near(80) })).toBe(false);
  });
  it('جنب بعض بس اسم ثاني: محل ثاني', () => {
    // الكلمة العامة («محطة»، «صيدلية») ما تكفي
    expect(sameStore(TT, { name: 'محطة المملكة', ...near(20) })).toBe(false);
    expect(sameStore({ ...TT, name: 'أسواق بوابة الفارس' }, { name: 'صيدلية الدواء', ...near(10) })).toBe(false);
    expect(sameStore({ ...TT, name: 'صيدلية' }, { name: 'صيدلية', ...near(5) })).toBe(false);
  });
});
