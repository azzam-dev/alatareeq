import { describe, expect, it } from 'vitest';
import { targetLabel } from './compose';
import { readReminders } from './reminderInput';
import { cleanTyped } from './typed';

const NOW = new Date(2026, 8, 17, 10, 0); // خميس
const read = (s: string) => readReminders(s, {}, NOW).map((i) => `${i.title || '-'} @ ${i.target ? targetLabel(i.target) : '؟'}`);
const titles = (s: string) => readReminders(s, {}, NOW).map((i) => i.title);
const due = (s: string) => readReminders(s, {}, NOW).map((i) => (i.deadline === undefined ? null : new Date(i.deadline).toString().slice(4, 21)));

describe('كتابة غريبة: نفس الغرض', () => {
  it('رموز وإيموجي وحروف مكررة ورقم ملزوق', () => {
    for (const s of ['*خبز*', '#خبز', '@خبز', '<b>خبز</b>', 'خبز 🍞', '🥖خبز', 'خـــبز', 'ﺧﺒﺰ', '\u0000خبز', 'خبززززز', 'خخخخخبز', 'هههه خبز', 'ممم خبز', '«خبز»', 'خبز https://maps.app.goo.gl/abc123']) {
      expect(read(s), s).toEqual(['خبز @ أي بقالة']);
    }
    expect(titles('3خبز')).toEqual(['3 خبز']);
  });
  it('بدون مسافات', () => {
    expect(titles('خبزوحليب')).toEqual(['خبز', 'حليب']);
    expect(titles('خبزحليببيض')).toEqual(['خبز', 'حليب', 'بيض']);
    expect(titles('🥖خبز🥛حليب')).toEqual(['خبز', 'حليب']);
    expect(titles('خبز:حليب')).toEqual(['خبز', 'حليب']);
    for (const s of ['لاما1', 'شوكولاته', 'معكرونة', 'فيتامين د3', '7up', 'مـطـاحن'.replace(/ـ/g, '')]) expect(cleanTyped(s), s).toBe(s);
  });
  it('قائمة ملصوقة بعنوان وشكر', () => {
    expect(read('قائمة المشتريات:\n1. خبز\n2. بنادول اكسترا\nشكرا')).toEqual(['خبز @ أي بقالة', 'بنادول اكسترا @ أي صيدلية']);
    expect(read('بنده: خبز، حليب')).toEqual(['خبز @ أي فرع بنده', 'حليب @ أي فرع بنده']);
  });
  it('غرض واحد مع وصفه', () => {
    expect(titles('كيلو ونص لحم')).toEqual(['كيلو ونص لحم']);
    expect(titles('خبز بدون سكر')).toEqual(['خبز بدون سكر']);
    expect(titles('خبز مع حليب وبيض')).toEqual(['خبز مع حليب', 'بيض']);
    expect(titles('رز بسمتي ٥ كيلو')).toEqual(['رز بسمتي ٥ كيلو']);
    expect(titles('خبز مو ضروري')).toEqual(['خبز']);
  });
});

describe('كلام مو تذكير: ما ينحفظ من نفسه', () => {
  it('سلام وأسئلة ورفض وأرقام', () => {
    for (const s of ['السلام عليكم', 'صباح الخير', 'كيف حالك', 'وين اقرب بقالة؟', 'متى تفتح الصيدلية؟', 'من وين اشتري خبز', 'ما ابي خبز', 'لا تجيب خبز', '؟؟؟', '0555555555', '😀', 'كل شي', 'موعد دكتور', 'https://a.com/b?x=1']) {
      expect(readReminders(s, {}, NOW).map((i) => [i.needsPlace, i.askPlace, i.maybeStore]), s).toEqual([[true, undefined, undefined]]);
    }
  });
  it('واللي فيه غرض ينضاف', () => {
    expect(titles('صباح الخير ابي خبز')).toEqual(['خبز']);
    expect(titles('لا تنسى الخبز')).toEqual(['الخبز']);
    expect(titles('خبز ولا تجيب حليب')).toEqual(['خبز']);
    expect(read('خبز وبنادول بس مو من النهدي')).toEqual(['خبز @ أي بقالة', 'بنادول @ أي صيدلية']);
  });
});

describe('كل غرض بمحله وموعده', () => {
  it('جملة طويلة', () => {
    expect(read('ابي خبز وبعدين لو مريت على الصيدلية اخذ بنادول ولا انسى اعبي بنزين ولزوجتي ورد وبكرة لازم اروح للحلاق واغسل السيارة')).toEqual([
      'خبز @ أي بقالة', 'بنادول @ أي صيدلية', 'اعبي بنزين @ أي محطة وقود', 'ورد @ أي محل ورد', '- @ أي حلاق', 'اغسل السيارة @ أي مغسلة سيارات',
    ]);
    expect(due('خبز وبكرة لازم اروح للحلاق')).toEqual([null, 'Sep 18 2026 23:59']);
  });
  it('محل ما يبيع الغرض ما ياخذه', () => {
    expect(read('دفتر من جرير وقهوة من ستاربكس وبنزين').at(-1)).toBe('بنزين @ أي محطة وقود');
    expect(read('بنادول من النهدي وخبز').at(-1)).toBe('خبز @ أي بقالة');
    expect(read('لو مريت على بنده خبز وعلى النهدي بنادول')).toEqual(['خبز @ أي فرع بنده', 'بنادول @ أي فرع النهدي']);
  });
  it('اللي قبل المحل منه، إلا لو محل يبيع شي واحد', () => {
    expect(read('زبدة وزعبوط وقهوة من ستاربكس')).toEqual(['زبدة @ أي بقالة', 'زعبوط @ ؟', 'قهوة @ أي فرع ستاربكس']);
    expect(read('لعبة ودفتر من جرير')).toEqual(['لعبة @ أي فرع جرير', 'دفتر @ أي فرع جرير']);
    expect(read('بنزين وخبز من بنده')).toEqual(['بنزين @ أي محطة وقود', 'خبز @ أي فرع بنده']);
    expect(titles('زبدةوجبن')).toEqual(['زبدة', 'جبن']);
  });
  it('كل جزء بموعده', () => {
    expect(due('خبز وأمر المغسلة بكرة وأعبي بنزين 1/1/2030')).toEqual(['Sep 18 2026 23:59', 'Sep 18 2026 23:59', 'Jan 01 2030 23:59']);
  });
  it('المدينة والوصف مو من الغرض ولا اسم محل', () => {
    expect(read('خبز من جدة')).toEqual(['خبز @ أي بقالة']);
    expect(read('كرسي من ايكيا بالرياض')).toEqual(['كرسي @ أي فرع ايكيا']);
    expect(read('صيدلية قريبة')).toEqual(['- @ أي صيدلية']);
    expect(read('خبز من البقالة اللي جنب البيت')).toEqual(['خبز @ أي بقالة']);
    expect(readReminders('دايت ون بالزلفي وبروست الصفا بالباحة', {}, NOW).map((i) => i.city?.name)).toEqual(['الزلفي', 'الباحة']);
  });
  it('مواعيد', () => {
    expect(due('بكرة خبز وبعد بكرة حليب')).toEqual(['Sep 18 2026 23:59', 'Sep 19 2026 23:59']);
    expect(due('خبز من 5 الى 7')).toEqual(['Sep 17 2026 19:00']);
    expect(due('خبز بين ٤ و٦ العصر')).toEqual(['Sep 17 2026 18:00']);
    expect(due('خبز خلال ساعة')).toEqual(['Sep 17 2026 11:00']);
    expect(due('خبز بعد ساعة ونص')).toEqual(['Sep 17 2026 11:30']);
    expect(due('خبز نص الليل')).toEqual(['Sep 18 2026 00:00']);
    expect(due('خبز نهاية الاسبوع')).toEqual(['Sep 18 2026 23:59']);
    expect(due('خبز الشهر الجاي')).toEqual(['Oct 31 2026 23:59']);
    for (const s of ['خبز 1/1/2030', 'خبز 2030-01-01', 'خبز ١ يناير ٢٠٣٠']) { expect(due(s), s).toEqual(['Jan 01 2030 23:59']); expect(titles(s), s).toEqual(['خبز']); }
    expect(due('خبز 1/1/2020')).toEqual([null]);
    expect(titles('خبز بعد بكرة قبل العصر')).toEqual(['خبز']);
    expect(titles('خبز قبل ما اروح البيت وحليب')).toEqual(['خبز', 'حليب']);
  });
  it('لهجتنا في الوقت', () => {
    expect(due('خبز عقب بكرة')).toEqual(['Sep 19 2026 23:59']);
    expect(due('خبز لين ٥')).toEqual(['Sep 17 2026 17:00']);
    expect(due('خبز مساء الغد')).toEqual(['Sep 18 2026 19:00']);
    expect(due('خبز وحليب لبكرة')).toEqual(['Sep 18 2026 23:59', 'Sep 18 2026 23:59']);
    for (const s of ['خبز على الساعة ٥', 'خبز لما ارجع', 'اذا طلعت جيب خبز', 'خبز بكرة الصباح بدري', 'خبز للجمعة', 'خبز نص الشهر']) expect(titles(s), s).toEqual(['خبز']);
    expect(read('اشتري خبز ثم روح النهدي جيب بنادول ثم عبي بنزين')).toEqual(['خبز @ أي بقالة', 'بنادول @ أي فرع النهدي', 'عبي بنزين @ أي محطة وقود']);
  });
});
