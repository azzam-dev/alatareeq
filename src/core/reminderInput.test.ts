import { describe, expect, it } from 'vitest';
import { parseReminder } from './parser';
import { readReminders, toReminderInputs } from './reminderInput';
import type { CategoryId } from './types';

// الخميس ١٧ سبتمبر ٢٠٢٦، الساعة ١٠ صباحًا
const NOW = new Date(2026, 8, 17, 10, 0);
const inputs = (s: string) => toReminderInputs(parseReminder(s, NOW), s, {}, undefined, NOW);
const input = (s: string) => inputs(s)[0];
const at = (day: number, h: number, m = 0) => new Date(2026, 8, day, h, m).getTime();
const endOf = (day: number) => new Date(2026, 8, day, 23, 59, 59, 999).getTime();
const cat = (...categories: CategoryId[]) => ({ kind: 'category', categories });

describe('الجملة ← تذكير بمحل وآخر موعد', () => {
  it('اليوم بدون ساعة: آخر موعد نهاية اليوم، والفئة من الغرض', () => {
    expect(inputs('ابي اشتري هدية يوم الثلاثاء')).toEqual([{
      title: 'هدية', target: cat('gifts'), deadline: endOf(22), priority: 'normal', needsPlace: false,
    }]);
    expect(input('ابي اشتري هدية بكرة').deadline).toBe(endOf(18));
    // «قبل الخميس» = لين آخر الأربعاء
    expect(inputs('ابي اشتري شامبو قبل الخميس')).toEqual([{
      title: 'شامبو', target: cat('pharmacy', 'grocery'), deadline: endOf(23), priority: 'normal', needsPlace: false,
    }]);
  });
  it('فيه ساعة: آخر موعد الساعة نفسها', () => {
    expect(inputs('جيب خبز قبل الساعة ٧')).toEqual([{
      title: 'خبز', target: cat('grocery'), deadline: at(17, 19), priority: 'normal', needsPlace: false,
    }]);
    expect(input('ابي اشتري بنادول الثلاثاء الساعة ٥').deadline).toBe(at(22, 17));
  });
  it('بدون وقت: بدون آخر موعد، و«لما أوصل» يصير مرور عادي بنفس المكان', () => {
    expect(inputs('لما أوصل الصيدلية آخذ الدواء')).toEqual([{
      title: 'الدواء', target: cat('pharmacy'), deadline: undefined, priority: 'normal', needsPlace: false,
    }]);
    expect(input('أعبي السيارة').target).toEqual(cat('fuel'));
  });
  it('ما له محل: ما ينحفظ لين يختار المستخدم وين', () => {
    expect(inputs('ذكرني الساعة ٥ أتصل على أبوي')).toEqual([
      expect.objectContaining({ title: 'أتصل على أبوي', target: null, needsPlace: true }),
    ]);
    expect(input('ادفع الفاتورة')).toMatchObject({ title: 'ادفع الفاتورة', target: null, needsPlace: true });
  });
});

describe('كل غرض تذكير مستقل', () => {
  it('كل غرض بفئته، والأولوية مشتركة وتنشال من العنوان', () => {
    expect(inputs('ابي اشتري خبز وبنادول ضروري')).toEqual([
      { title: 'خبز', target: cat('grocery'), deadline: undefined, priority: 'high', needsPlace: false },
      { title: 'بنادول', target: cat('pharmacy'), deadline: undefined, priority: 'high', needsPlace: false },
    ]);
  });
  it('المحل الصريح لكل الأغراض', () => {
    expect(inputs('ذكرني إذا مريت على صيدلية أشتري بنادول وشامبو').map((i) => [i.title, i.target])).toEqual([
      ['بنادول', cat('pharmacy')],
      ['شامبو', cat('pharmacy')],
    ]);
    expect(inputs('ذكرني إذا مريت على جرير أشتري دفتر وقلم').map((i) => i.target?.kind)).toEqual(['brand', 'brand']);
  });
  it('غرض يصلح لفئتين ياخذهم الاثنين', () => {
    expect(input('ابي اشتري شامبو').target).toEqual(cat('pharmacy', 'grocery'));
  });
  it('غرض بدون فئة ياخذ فئات الجملة، والموعد مشترك', () => {
    expect(inputs('ابي اشتري خبز وهيل بكرة')).toEqual([
      { title: 'خبز', target: cat('grocery'), deadline: endOf(18), priority: 'normal', needsPlace: false },
      { title: 'هيل', target: cat('grocery', 'spices'), deadline: endOf(18), priority: 'normal', needsPlace: false },
    ]);
  });
  it('أولوية منخفضة', () => {
    expect(inputs('مو ضروري اشتري حليب')).toEqual([
      { title: 'حليب', target: cat('grocery'), deadline: undefined, priority: 'low', needsPlace: false },
    ]);
  });
});

describe('فئات TomTom الجديدة (٢٣ سبتمبر)', () => {
  it('الغرض يدل على الفئة', () => {
    expect(inputs('ابي اشتري طماطم وموز').map((r) => [r.title, r.target])).toEqual([
      ['طماطم', cat('grocery', 'produce')], ['موز', cat('grocery', 'produce')],
    ]);
    // مو أي بقالة: التموينات الصغيرة ما تبيع سمك (`placeSource.ts`)
    expect(input('ابي اشتري سمك').target).toEqual(cat('fish'));
    expect(input('ابي اشتري بوية').target).toEqual(cat('paint', 'hardware'));
    expect(input('ابي اشتري كفرات').target).toEqual(cat('tires'));
    expect(input('ابي اشتري مكياج').target).toEqual(cat('cosmetics', 'pharmacy'));
    // ما لها محلات عند Google: المستخدم يختار بدل ما تنحفظ ساكتة
    expect(input('ابي اشتري زولية')).toMatchObject({ target: null, needsPlace: true });
    // «أدوات منزلية» كانت مخفية، وصار لها أماكن
    expect(input('ابي اشتري صحون').target).toEqual(cat('houseware'));
    // القهوة من المقهى، مو البقالة (ملاحظة صاحب المشروع)
    expect(input('ابي اشتري قهوة').target).toEqual(cat('cafe'));
    expect(input('ابي اشتري قهوة وحليب').target).toEqual(cat('cafe'));
  });
  it('المحل الصريح', () => {
    expect(input('ذكرني إذا مريت على مشتل أشتري سماد').target).toEqual(cat('garden'));
    expect(input('ذكرني إذا مريت على بنشر').target).toEqual(cat('tires'));
    expect(input('ذكرني إذا مريت على عيادة بيطرية').target).toEqual(cat('vet'));
    expect(input('ذكرني إذا مريت على مطبعة أطبع الدعوات').target).toEqual(cat('print'));
    expect(input('ذكرني إذا مريت على محل خضار').target).toEqual(cat('produce'));
    // «ورد» باقي للورد، و«مشتل» صار لحاله
    expect(input('ذكرني إذا مريت على محل ورد').target).toEqual(cat('florist'));
  });
});

describe('الفئات اللي ما لها أماكن (عطور، نظارات، سجاد، ستائر، شنط)', () => {
  it('ما تنحط محل، فالمستخدم يختار', () => {
    expect(input('ابي اشتري عطر')).toMatchObject({ title: 'عطر', target: null, needsPlace: true });
    expect(input('ذكرني إذا مريت على محل عطور أشتري عود')).toMatchObject({ target: null, needsPlace: true });
    for (const s of ['نظارات', 'سجادة', 'ستارة', 'شنطة', 'بنر', 'مطبخ']) expect(input(`ابي اشتري ${s}`), s).toMatchObject({ title: s, target: null, needsPlace: true });
    // القماش عند الخياط
    expect(input('ابي اشتري قماش').target).toEqual(cat('tailor'));
  });
  it('الحلويات صارت تنبه (كانت مخفية عشان TomTom)', () => {
    expect(inputs('ابي اشتري كيك وحليب').map((r) => r.target)).toEqual([cat('sweets'), cat('grocery')]);
    expect(input('ذكرني إذا مريت على محل حلويات').target).toEqual(cat('sweets'));
  });
});

describe('أغراض كل الفئات (قاموس ٢٣ سبتمبر)', () => {
  const cats = (s: string) => inputs(s).map((r) => [r.title, r.target]);
  it('كل غرض يروح لفئته', () => {
    expect(cats('ابي اشتري ثلاجة ومكيف')).toEqual([['ثلاجة', cat('electronics')], ['مكيف', cat('electronics')]]);
    expect(cats('ابي اشتري روج')).toEqual([['روج', cat('cosmetics', 'pharmacy')]]);
    expect(cats('ابي اشتري بذور')).toEqual([['بذور', cat('garden')]]);
    expect(cats('ابي اشتري مخدات')).toEqual([['مخدات', cat('houseware', 'furniture')]]);
    expect(cats('ابي اشتري لحم مفروم')).toEqual([['لحم مفروم', cat('grocery', 'butcher')]]);
    expect(cats('ابي اشتري شاحن ايفون')).toEqual([['شاحن ايفون', cat('mobile', 'electronics')]]);
    expect(cats('ابي اشتري شاكوش ومسامير')).toEqual([['شاكوش', cat('hardware')], ['مسامير', cat('hardware')]]);
    expect(cats('ابي اشتري جنوط')).toEqual([['جنوط', cat('tires', 'carParts')]]);
    expect(cats('ابي طباعة')[0][1]).toEqual(cat('print', 'bookstore'));
  });
  it('كلمات لها معنى ثاني ما تغيّر الفئة', () => {
    // «الساعة» وقت مو مجوهرات
    expect(input('ابي اشتري خبز الساعة ٥').target).toEqual(cat('grocery'));
    // «فول» أكل، و«عبي» لحالها وقود
    expect(input('ابي اشتري فول').target).toEqual(cat('grocery'));
    expect(input('عبي بنزين').target).toEqual(cat('fuel'));
  });
});

describe('توسعة القاموس الثانية', () => {
  it('أغراض شائعة جديدة', () => {
    expect(input('ابي اشتري فريزر').target).toEqual(cat('electronics'));
    expect(input('ابي اشتري ورد جوري').target).toEqual(cat('florist'));
    expect(input('ابي اشتري اضحية').target).toEqual(cat('butcher'));
    expect(input('ابي اشتري مجلى').target).toEqual(cat('kitchens', 'hardware'));
    expect(input('ابي اشتري ماكياتو').target).toEqual(cat('cafe'));
    expect(input('ابي اشتري تورتة').target).toEqual(cat('sweets'));
    expect(input('ابي اشتري مصحف').target).toEqual(cat('bookstore'));
    expect(input('ابي اشتري ليرة ذهب').target).toEqual(cat('jewelry'));
    expect(input('ابي اشتري ببغاء').target).toEqual(cat('pets'));
    expect(input('ابي اسوي تحاليل').target).toEqual(cat('clinic', 'hospital'));
  });
  it('المبالغ والأوقات ما تصير أغراض', () => {
    expect(input('ابي اشتري خبز بخمسة ريال').target).toEqual(cat('grocery'));
    expect(input('ابي اشتري حليب بعد ساعتين').target).toEqual(cat('grocery'));
  });
});

describe('محل بالاسم في الجملة: يتأكد منه المستخدم قبل الحفظ', () => {
  const brand = (s: string) => inputs(s).map((i) => [i.title, i.target?.kind === 'brand' ? i.target.label : i.target, i.otherwise]);
  it('«من + اسم» ما نعرفه يبقى براند، مو فئة الغرض', () => {
    expect(brand('دونات من دنكن')).toEqual([['دونات', 'دنكن', cat('sweets')]]);
    expect(brand('ابي اشتري دونات من دانكن دونات')).toEqual([['دونات', 'دانكن دونات', cat('sweets')]]);
    // كانت «أي مطعم»، وترجع لها بس لو قال «لا»
    expect(brand('ابي برجر من هرفي بكرة')).toEqual([['برجر', 'هرفي', cat('restaurant')]]);
    expect(brand('ابي قهوة من هاف مليون ضروري')).toEqual([['قهوة', 'هاف مليون', cat('cafe')]]);
    expect(input('ابي قهوة من هاف مليون ضروري').priority).toBe('high');
  });
  it('المعروف كمان ينسأل عنه', () => {
    expect(brand('ابي قهوة من ستاربكس')).toEqual([['قهوة', 'ستاربكس', cat('cafe')]]);
  });
  it('الفئة والناس والوصف مو براند', () => {
    for (const s of ['خبز من البقالة', 'هدية من امي', 'حليب من النوع الكبير', 'خبز وحليب']) {
      expect(inputs(s).every((i) => i.target?.kind === 'category' && i.otherwise === undefined), s).toBe(true);
    }
  });
});

describe('الملابس: تنغسل ولا تنشرى', () => {
  const of = (s: string) => inputs(s).map((i) => [i.title, i.target]);
  it('الشراء ← ملابس', () => {
    for (const s of ['ابي اشتري ثوب', 'ابي ثوب جديد', 'ابي اشتري الثوب', 'جيب شماغ', 'محتاج ملابس للعيال']) expect(input(s).target, s).toEqual(cat('clothes'));
    expect(input('ابي اشتري بطانية').target).toEqual(cat('houseware', 'furniture'));
  });
  it('الغسيل والكوي والاستلام ← مغسلة', () => {
    for (const s of ['اغسل الثوب', 'ابي اغسل ثوبي', 'اكوي ثوبي', 'أستلم الثوب', 'اجيب ثيابي', 'اجيب الثوب', 'ابي غسيل ملابس', 'ثوب للغسيل', 'ثوب', 'غسيل البطانيات']) {
      expect(input(s).target, s).toEqual(cat('laundry'));
    }
  });
  it('كل غرض بفعله', () => {
    expect(of('ابي اشتري ثوب واغسل الشماغ')).toEqual([['ثوب', cat('clothes')], ['اغسل الشماغ', cat('laundry')]]);
    expect(of('اغسل الشماغ واشتري ثوب')).toEqual([['اغسل الشماغ', cat('laundry')], ['ثوب', cat('clothes')]]);
  });
  it('المحل الصريح يغلب', () => {
    expect(input('لو مريت على مغسلة أستلم الثياب').target).toEqual(cat('laundry'));
    expect(input('استلم الثوب من الخياط').target).toEqual(cat('tailor'));
  });
});

describe('«كفر جوال» مو كفر سيارة', () => {
  it('الجهاز بعد الكفر', () => {
    for (const s of ['ابي اشتري كفر جوال', 'كفر ايفون', 'كفر للجوال', 'كفرات جوال', 'كفر سامسونج', 'كفر حماية للجوال']) expect(input(s).target, s).toEqual(cat('mobile', 'electronics'));
  });
  it('السيارة تبقى كفرات', () => {
    for (const s of ['ابي اشتري كفرات', 'كفر سيارة', 'كفر']) expect(input(s).target, s).toEqual(cat('tires'));
    expect(inputs('كفر جوال وكفرات للسيارة').map((i) => i.target)).toEqual([cat('mobile', 'electronics'), cat('tires')]);
  });
});

describe('أي محل باسمه، مو البراندات بس («بروست الصفا» في الباحة)', () => {
  const store = (s: string) => {
    const i = input(s);
    return [i.title, i.target?.kind === 'brand' ? i.target.label : null, i.city?.name];
  };
  it('بعد «من»، والمدينة مو من الاسم', () => {
    expect(store('أبي أشتري بروست من بروست الصفا')).toEqual(['بروست', 'بروست الصفا', undefined]);
    for (const s of ['بروست من بروست الصفا في الباحة', 'بروست من بروست الصفا بالباحة', 'بروست من بروست الصفا الباحة', 'بروست من بروست الصفا بمنطقة الباحة']) {
      expect(store(s), s).toEqual(['بروست', 'بروست الصفا', 'الباحة']);
    }
    expect(store('كيك من حلويات الحمود في بريدة')).toEqual(['كيك', 'حلويات الحمود', 'بريدة']);
    expect(store('قهوة من هاف مليون في العليا')).toEqual(['قهوة', 'هاف مليون', undefined]);
  });
  it('نوعه قبله، أو «إذا مريت على»', () => {
    expect(store('مطعم بروست الصفا')).toEqual(['', 'مطعم بروست الصفا', undefined]);
    expect(store('مطعم بروست الصفا في الباحة')).toEqual(['', 'مطعم بروست الصفا', 'الباحة']);
    expect(store('ملحمة الوفاء في خميس مشيط')).toEqual(['', 'ملحمة الوفاء', 'خميس مشيط']);
    expect(store('لو مريت على بروست الصفا بالباحة أجيب بروست')).toEqual(['بروست', 'بروست الصفا', 'الباحة']);
    // «الطائف» هنا اسم المطعم
    expect(store('مطعم الطائف')).toEqual(['', 'مطعم الطائف', undefined]);
  });
  it('«حلويات جرير» محل ثاني غير جرير', () => {
    expect(store('كيك من حلويات جرير')).toEqual(['كيك', 'حلويات جرير', undefined]);
    expect(input('كتاب من جرير').target).toMatchObject({ kind: 'brand', brandId: 'jarir' });
    expect(input('كتاب من مكتبة جرير').target).toMatchObject({ kind: 'brand', brandId: 'jarir' });
  });
  it('بدون «من»: نسأله «اسم محل؟»، ومحله من القاموس لو قال غرض', () => {
    for (const s of ['بروست الصفا', 'أبي بروست الصفا', 'أبي أشتري بروست الصفا', 'رايح بروست الصفا']) {
      expect(input(s), s).toMatchObject({ maybeStore: 'بروست الصفا', target: cat('restaurant') });
    }
    expect(input('بروست الصفا في الباحة')).toMatchObject({ maybeStore: 'بروست الصفا', city: { name: 'الباحة' } });
    expect(input('بروست الصفا الباحة')).toMatchObject({ maybeStore: 'بروست الصفا', city: { name: 'الباحة' } });
    expect(input('هرفي')).toMatchObject({ maybeStore: 'هرفي', needsPlace: true });
    expect(input('حلويات الحمود').maybeStore).toBe('حلويات الحمود');
  });
  it('الغرض والمهمة العادية ما تنسأل', () => {
    for (const s of [
      'بروست', 'ابي اشتري بطاقة سوا', 'أتصل على أبوي', 'ادفع الفاتورة', 'حليب المراعي', 'لبن الصافي وخبز', 'كيكة الميلاد', 'بيتزا كبيرة', 'الغداء',
      'خبز وبطاقة سوا', 'ابي اشتري نظارات', 'ذكرني اجدد الرخصة', 'ابي اشتري خبز وحليب بكرة', 'اغسل الثوب', 'ورد جوري',
    ]) expect(inputs(s).filter((i) => i.maybeStore), s).toEqual([]);
  });
});

describe('اسم المحل ينشال من الجملة، والغرض يبقى لحاله', () => {
  const read = (s: string) => readReminders(s, {}, NOW).map((i) => [i.title, i.target?.kind === 'brand' ? i.target.label : null, i.maybeStore, i.city?.name]);
  it('«وجباتي من دايت ون» بكل الصيغ', () => {
    for (const s of ['وجباتي من دايت ون', 'اجيب وجباتي من دايت ون', 'ذكرني اخذ وجباتي من دايت ون بكرة']) expect(read(s), s).toEqual([['وجباتي', 'دايت ون', undefined, undefined]]);
    for (const s of ['وجباتي من دايت ون بالزلفي', 'وجباتي من دايت ون في الزلفي', 'وجباتي من دايت ون الزلفي']) expect(read(s), s).toEqual([['وجباتي', 'دايت ون', undefined, 'الزلفي']]);
    expect(readReminders('ذكرني اخذ وجباتي من دايت ون بكرة', {}, NOW)[0].deadline).toBe(endOf(18));
    expect(read('استلم وجباتي من دايت ون')).toEqual([['استلم وجباتي', 'دايت ون', undefined, undefined]]);
    expect(read('خبز من بنده ووجباتي من دايت ون')[1]).toEqual(['وجباتي', 'دايت ون', undefined, undefined]);
  });
  it('الحي مو من الاسم، والاسم ممكن يكون من أربع كلمات أو رقم أو إنجليزي', () => {
    expect(read('كوكيز من هاف مليون حي الياسمين')).toEqual([['كوكيز', 'هاف مليون', undefined, undefined]]);
    expect(read('شاورما من بيت الشاورما')).toEqual([['شاورما', 'بيت الشاورما', undefined, undefined]]);
    expect(read('غدا من بيت البخاري في عنيزة')).toEqual([['غداء', 'بيت البخاري', undefined, 'عنيزة']]);
    expect(read('مفتاح من ابو علي للمفاتيح')).toEqual([['مفتاح', 'ابو علي للمفاتيح', undefined, undefined]]);
    expect(read('طلب من The Burger Spot')).toEqual([['طلب', 'The Burger Spot', undefined, undefined]]);
  });
  it('ممكن اسم وممكن لا: نسأل «اسم محل؟» بدون ما نصرف طلب', () => {
    for (const [s, title, store] of [
      ['دوا من صيدلية ليمون', 'دوا', 'صيدلية ليمون'], ['طلبي من كرز', 'طلبي', 'كرز'], ['وجباتي عند دايت ون', 'وجباتي', 'دايت ون'],
      ['امر على دايت ون اخذ وجباتي', 'وجباتي', 'دايت ون'], ['بيت الشاورما', 'بيت الشاورما', 'بيت الشاورما'],
    ]) expect(read(s), s).toEqual([[title, null, store, undefined]]);
  });
  it('ناس ووصف ومادة مو محلات', () => {
    for (const s of ['هدية من امي', 'ملفاتي من بيت ابوي', 'خبز من بيت الاهل', 'دوا من صيدلية قريبة', 'خبز من بقالة قريبة من البيت', 'ثوب من قطن', 'امر على ابوي', 'امر على الصيدلية', 'خبز وحنا راجعين من الدوام']) {
      expect(readReminders(s, {}, NOW).filter((i) => i.maybeStore || (i.target?.kind === 'brand' && i.target.brandId.startsWith('name:'))), s).toEqual([]);
    }
  });
});

describe('فحص ٢٨ ديسمبر ٢٠٢٦: جمل كانت تنفهم غلط', () => {
  const read = (s: string, now = NOW) => readReminders(s, {}, now);
  const titles = (s: string) => read(s).map((i) => i.title);
  const cats = (s: string) => read(s).map((i) => (i.target?.kind === 'category' ? i.target.categories.join('+') : null));
  it('كل غرض بموعده', () => {
    expect(read('خبز اليوم وحليب بكرة').map((i) => i.deadline)).toEqual([endOf(17), endOf(18)]);
    expect(read('خبز الساعة ٥ العصر وبنادول الساعة ٨ م').map((i) => i.deadline)).toEqual([at(17, 17), at(17, 20)]);
    expect(read('خبز وحليب بكرة').map((i) => i.deadline)).toEqual([endOf(18), endOf(18)]);
    expect(read('خبز اليوم وحليب بكرة من بنده').every((i) => i.target?.kind === 'brand')).toBe(true);
  });
  it('وقت فات من اليوم ما يطلع «فات موعده» من أول', () => {
    const night = new Date(2026, 8, 17, 22, 30);
    expect(read('خبز الساعة ٥ العصر', night)[0].deadline).toBe(at(18, 17));
    expect(read('خبز الليلة', night)[0].deadline).toBe(endOf(17));
    expect(read('خبز الساعة ٨ الصباح')[0].deadline).toBe(at(18, 8));
    expect(read('خبز اليوم الساعة ٨')[0].deadline).toBe(at(17, 20));
  });
  it('قائمة ملصوقة', () => {
    for (const s of ['- خبز - حليب - بيض', '١. خبز ٢. حليب ٣. بيض', '1- خبز 2- حليب 3- بيض', '1) خبز\n2) حليب\n3) بيض', 'خبز / حليب / بيض', 'خبز + حليب + بيض', '• خبز\n• حليب\n• بيض']) {
      expect(titles(s), s).toEqual(['خبز', 'حليب', 'بيض']);
    }
    expect(titles('ماء - حجم كبير')).toEqual(['ماء حجم كبير']);
    expect(read('هدية 5/1')[0]).toMatchObject({ title: 'هدية', deadline: new Date(2027, 0, 5, 23, 59, 59, 999).getTime() });
    expect(titles('خبز الساعة ٥. حليب')).toEqual(['خبز', 'حليب']);
  });
  it('كلمتين غرض واحد بمحله الصح', () => {
    expect([titles('دوا السكر لأبوي'), cats('دوا السكر لأبوي')]).toEqual([['دوا السكر لأبوي'], ['pharmacy']]);
    expect(cats('زيت السيارة')).toEqual(['carParts']);
    expect(cats('غسيل السيارة')).toEqual(['carWash']);
    expect([titles('كوي ثوب'), cats('كوي ثوب')]).toEqual([['كوي ثوب'], ['laundry']]);
    expect(titles('شاشة جوال وبطاريات للريموت')).toEqual(['شاشة جوال', 'بطاريات للريموت']);
    expect(titles('عصير ليمون بالنعناع')).toEqual(['عصير ليمون بالنعناع']);
    expect(cats('ايس كريم')).toEqual(['grocery']);
    expect(titles('خبز زبادي')).toEqual(['خبز', 'زبادي']);
  });
  it('العنوان يبقى له معنى', () => {
    expect(titles('فاتورة الجوال')).toEqual(['فاتورة الجوال']);
    expect(titles('مقاضي البيت')).toEqual(['مقاضي البيت']);
    expect(titles('حليب بعد العشاء')).toEqual(['حليب']);
    expect(titles('هدية الخميس الجاي')).toEqual(['هدية']);
    expect(titles('خبز وخبز')).toEqual(['خبز']);
    expect(titles('بنادول من صيدلية النهدي حي حطين')).toEqual(['بنادول']);
    expect(read('عشاء من هرفي')[0].title).toBe('عشاء');
  });
  it('«وانا راجع خبز»: غرض مو محل', () => {
    expect([titles('وانا راجع خبز'), cats('وانا راجع خبز')]).toEqual([['خبز'], ['grocery']]);
  });
  it('مطعم معروف بعد «دجاج»: نسأل', () => {
    expect(read('دجاج البيك')[0].maybeStore).toBe('دجاج البيك');
    expect(read('دجاج الوطنية')[0].maybeStore).toBeUndefined();
  });
  it('الإملاء بالصوت يختم بنقطة', () => {
    expect(read('ذكرني اشتري خبز بكرة.')[0]).toMatchObject({ title: 'خبز', deadline: endOf(18) });
    expect(read('حليب من بنده.')[0].target).toMatchObject({ kind: 'brand', brandId: 'panda' });
    expect(cats('بنادول.')).toEqual(['pharmacy']);
  });
  it('إنجليزي', () => {
    expect(titles('buy milk and bread')).toEqual(['milk', 'bread']);
  });
});
