import { CLOTHES_TO_BUY, COVERED_DEVICES, COVER_WORDS, ITEM_CATEGORIES, OWN_CLOTHES, TASK_VERBS, WASH_WORDS } from './lexicon';
import { categoriesOfToks, pairPlace, type ClothesUse } from './itemPlace';
import { guessPlace, guessWord } from './itemGuess';
import { itemForms, namedProduct, NAMED_PRODUCT_WORDS } from './itemSpelling';
import { normalize, stems, tokenize } from './normalize';
import { hasPlaceSource, sourcesOf } from './placeSource';
import { BRANDS, GENERIC_WORDS, QUANTITIES } from './products';
import type { CategoryId } from './types';

/**
 * محل الغرض من كلامه كله، مو من كل كلمة لحالها (٣٠ ديسمبر ٢٠٢٦: كان «حوض مغسلة» يروح لمغسلة الملابس، و«طاولة قهوة» للمقهى).
 * - أول كلمة هي الغرض، واللي بعدها وصفها: «دولاب ملابس» دولاب، مو ملابس.
 * - كلمة لها أكثر من معنى (`MEANINGS`) تاخذ محلها من وصفها، ولو ما عرفناه نسأل «من وين؟» بدل ما نخمّن.
 * - كلمة أولى ما نعرفها ما تاخذ محل الكلمة اللي بعدها.
 */

const words = (s: string) => s.split(' ');
const set = (s: string) => new Set(words(s).map(normalize));

/** وصف ما يغيّر معنى الكلمة: مقاس ولون وحالة ولمين */
const NEUTRAL = set(
  'كبير كبيره صغير صغيره وسط متوسط طويل طويله قصير قصيره عريض ابيض بيضاء اسود سوداء احمر ازرق اخضر اصفر وردي بني رمادي ذهبي فضي شفاف ملون ملونه جديد جديده مستعمل رخيص غالي '
  + 'قوي قويه خفيف خفيفه ثقيل اصلي اصليه ممتاز زين عادي عاديه حلو حار بارد ضروري رجالي نسائي نسائيه رجاليه ولادي بناتي اطفال للاطفال بيبي للبيت البيت سعودي',
);
const SKIP = new Set([...QUANTITIES, ...GENERIC_WORDS].flatMap((w) => words(normalize(w))));
const BRAND = new Set([...BRANDS, ...NAMED_PRODUCT_WORDS].map(normalize));

interface Meaning {
  /** لحالها، أو معها مقاس ولون. `null` = نسأل */
  alone: CategoryId[] | null;
  /** وصف نعرفه ← المعنى */
  cases: [Set<string>, CategoryId[]][];
  /** وصف ما نعرفه. `null` = نسأل */
  other: CategoryId[] | null;
}

const MEANINGS = new Map<string, Meaning>();
const PHARM: CategoryId[] = ['pharmacy'];
const CARE: CategoryId[] = ['pharmacy', 'grocery'];
const FOOD: CategoryId[] = ['grocery'];
const HOME: CategoryId[] = ['houseware'];
const TOOLS: CategoryId[] = ['hardware'];
const PAINT: CategoryId[] = ['paint', 'hardware'];
const DEVICES: CategoryId[] = ['electronics'];
const PHONE: CategoryId[] = ['mobile', 'electronics'];
const PAPER: CategoryId[] = ['bookstore'];
const CAR: CategoryId[] = ['carParts'];
const BEAUTY: CategoryId[] = ['cosmetics', 'pharmacy'];
const PETS: CategoryId[] = ['pets'];
const SPORT: CategoryId[] = ['sports'];
const GARDEN: CategoryId[] = ['garden'];
function mean(keys: string, alone: CategoryId[] | null, other: CategoryId[] | null, ...cases: [string, CategoryId[]][]): void {
  for (const k of words(keys)) MEANINGS.set(k, { alone, other, cases: cases.map(([q, c]) => [set(q), c]) });
}

const DRINKS = 'قهوه شاي شاهي كرك اسبريسو عصير';
const BUGS = 'حشرات صراصير صرصور نمل ناموس بعوض ذباب فيران قوارض بق عناكب';
const VEHICLE = 'سياره سيارات سيارتي موتر';
const ANIMALS = 'قطط قطه قطوه كلاب كلب طيور حيوانات ارانب';
const WALLS = 'جدار جدران خشب حديد حوايط بويه دهان صبغ';

// ——— شكل أو أداة، ومحلها من اللي بعدها ———
mean('شريط شرايط اشرطه شريطه', null, null,
  ['طبي طبيه جروح ضغط سكر سكري حمل جراحي', PHARM], ['هدايا هديه تغليف ستان زينه', ['gifts']], ['ليد اضاءه', ['lighting', 'hardware']],
  ['كهرباء كهربا كهربائي عازل تيفلون سباكه قياس تحذير', TOOLS], ['لاصق لصق لزق سكوتش وجهين شفاف', ['bookstore', 'hardware']], ['بلايستيشن سوني العاب', ['toys']]);
mean('ميزان موازين', null, null, ['حراره حرارة', PHARM], ['وزن جسم', ['pharmacy', 'electronics']], ['مطبخ اكل طعام', ['houseware', 'electronics']], ['ماء مويه مياه ليزر بناء', TOOLS]);
mean('ماكينه مكينه مكاين ماكينات مكينات', null, null,
  ['حلاقه', CARE], ['شعر لحيه', ['electronics', 'pharmacy']], [`${DRINKS} خياطه فشار ايسكريم وافل خبز باستا تحميص غسيل ثلج @food`, DEVICES], ['لحام رش دهان قص ثلم جلخ صنفره حفر ضغط', TOOLS]);
mean('حوض احواض', null, null, ['زرع ورد زهور نباتات نبات اشجار', GARDEN], ['مغسله حمام استحمام مطبخ مجلي سنك غسيل', ['kitchens', 'hardware']], ['سمك اسماك', PETS], ['سباحه', ['toys', 'sports']]);
mean('شريحه', PHONE, null,
  ['لحم لحمه ستيك بقر غنم فيليه', ['butcher', 'grocery']], ['دجاج جبن جبنه خبز توست ليمون بطاطس لانشون تورتيلا خيار', FOOD], ['سمك سالمون سلمون', ['fish']],
  ['بيانات جوال نت انترنت سوا زين موبايلي اتصال مكالمات سفر', PHONE], ['كيك بيتزا', ['sweets']]);
mean('شرايح', null, null,
  ['لحم لحمه ستيك بقر غنم فيليه', ['butcher', 'grocery']], ['دجاج جبن جبنه خبز توست ليمون بطاطس لانشون تورتيلا خيار اناناس مانجو', FOOD], ['سمك سالمون سلمون', ['fish']], ['بيانات جوال نت سوا', PHONE]);
mean('حافظه حافظات', null, null, ['اوراق ورق مستندات', PAPER], [`طعام اكل ثلج ماء مويه غداء خبز حراريه فطور مطبخ حليب @food ${DRINKS}`, HOME], ['جوال ايفون لابتوب ايباد', PHONE]);
mean('لوح الواح لوحات', null, null, ['تقطيع تقطيعه مطبخ', HOME], ['خشب جبس اسمنت بلايوود عازل', ['building', 'hardware']], ['كتابه كتابة ابيض رسم سبوره', PAPER], ['تزلج', SPORT], ['شوكولاته', FOOD], ['ديكور جداريه', HOME]);
mean('قالب قوالب', null, null, ['كيك خبز ثلج حلا شوكولاته كعك مافن سيليكون بسكويت معمول كب', HOME], ['بلوك جبس خرسانه', ['building']], ['جبن زبده سكر', FOOD]);
mean('محول محولات', DEVICES, null, ['ماسوره مواسير سباكه انابيب', TOOLS], ['كهرباء كهربا كهربائي سفر شاحن جهد', ['electronics', 'hardware']]);
mean('جهاز اجهزه', null, null,
  ['ضغط سكر سكري بخار تنفس حراره نبض اكسجين ربو', PHARM], ['مشي جري رياضي رياضه لياقه', SPORT], ['ليزر قياس لحام', TOOLS],
  ['راوتر انترنت نت عرض كمبيوتر لابتوب تكييف كهربائي كهربائيه منزليه صوت بصمه انذار', DEVICES], ['مساج', ['electronics', 'pharmacy']]);
mean('اله الات', null, null, ['حاسبه', ['bookstore', 'electronics']], [`خياطه تصوير وافل فشار ${DRINKS}`, DEVICES], ['حلاقه', ['electronics', 'pharmacy']], ['لحام قص ثقب', TOOLS]);
mean('حامل حوامل', null, null, ['شموع شمع مناديل ملابس صابون صحون مناشف احذيه بهارات مكياج كاسات فرش جرايد @home', HOME], ['جوال ايفون ايباد تابلت', PHONE], ['لابتوب شاشه تلفزيون كاميرا', DEVICES], ['مفاتيح', HOME], ['اوراق كتب', PAPER]);
mean('منظم منظمات', null, null, ['ملابس ادراج درج مكياج مطبخ احذيه بهارات دولاب ثلاجه جوارب @home', HOME], ['غاز', TOOLS], ['كهرباء كهربا جهد', ['electronics', 'hardware']], ['مكتب اقلام', PAPER]);
mean('غطاء غطا اغطيه', null, null, ['قدر طنجره قدور مقلاه صحن صحون طعام اكل @home', HOME], ['مخده لحاف سرير مرتبه كنب كنبه طاوله وساده', ['houseware', 'furniture']], ['ماسوره بلاعه مواسير خزان', TOOLS], ['جوال ايفون ايباد', PHONE], [VEHICLE, CAR]);
mean('فلتر فلاتر', null, null, [`زيت هواء بنزين ديزل قير محرك ${VEHICLE}`, CAR], ['ماء مويه مياه حنفيه سباكه', TOOLS], ['مكنسه شفاط', DEVICES], ['سجاير دخان', FOOD]);
mean('حلقه حلقات رقبه رمله فلات ريشه عشبه جلده قضيب شبك كبسات مقصات طوق', null, null,
  [ANIMALS, PETS], ['ستاير ستاره', HOME], ['حديد لحام', TOOLS], ['رسم', PAPER], ['وايت', ['cafe']], ['نجاه سباحه', SPORT], ['ورد', ['florist']], ['شعر', PHARM], ['كهرباء كهربا', TOOLS], ['طبيه', PHARM]);
mean('مقص', PAPER, null, ['شعر اظافر لحيه حلاقه', PHARM], ['زرع اشجار عشب شجر حديقه', ['garden', 'hardware']], ['حديد صاج انابيب', TOOLS], ['مطبخ دجاج', HOME], ['ورق مدرسي', PAPER]);
const CABLES: [string, CategoryId[]][] = [['ربط لحام كهرباء كهربا كهربائي كهربائيه', TOOLS], ['شحن شاحن ايفون جوال سامسونج تايب انترنت نت شاشه hdmi usb يواسبي طابعه', PHONE], [VEHICLE, CAR]];
mean('كيابل كابلات', TOOLS, null, ...CABLES);
mean('كيبل كابل كيبلات', PHONE, null, ...CABLES);
mean('سلك سلوك اسلاك', TOOLS, TOOLS, ['مواعين صحون غسيل', FOOD], ['شحن شاحن جوال ايفون', PHONE]);
mean('كفر كفرات', ['tires'], null, [VEHICLE, ['tires']], ['مخده مقعد مقاعد مرتبه كنب كرسي', ['houseware', 'furniture']], ['كتاب كتب دفتر دفاتر', PAPER]);
mean('مفتاح مفاتيح', TOOLS, TOOLS, [VEHICLE, CAR], ['فلين علب معلبات', HOME]);
mean('كرسي كراسي كرسيات مقعد مقاعد', ['furniture'], ['furniture'],
  [VEHICLE, []], ['متحرك طبي حمام مرحاض', ['medicalSupplies', 'pharmacy']], ['رحلات بحر تخييم بر صيد', SPORT]);
mean('طاوله طاولات', ['furniture'], ['furniture'], ['كوي', ['houseware', 'furniture']], ['تنس بلياردو', SPORT], ['رحلات تخييم', SPORT]);
mean('شوايه شوايات', DEVICES, null, ['فحم غاز رحلات بر حطب', ['houseware', 'sports']], ['كهرباء كهربا كهربائيه', DEVICES]);
mean('كوب اكواب كاسه', HOME, HOME, [DRINKS, ['cafe']], ['ورق ورقيه بلاستيك', FOOD], ['زبادي لبن', FOOD]);
mean('صينيه صواني صحن', HOME, null, ['فرن كيك تقديم خبز شاي قهوه فواكه شوربه سلطه عميق زجاج ستيل', HOME], ['دش ستلايت', DEVICES], ['ورق بلاستيك', FOOD]);
mean('سله سلال', HOME, HOME, ['ورد هدايا هديه', ['florist', 'gifts']], ['كره كوره', SPORT]);
mean('حبل حبال', TOOLS, null, ['غسيل ملابس', HOME], ['نط قفز رياضه رياضي مقاومه', SPORT], ['ربط شد', TOOLS]);
mean('قطاعه قطاعات', TOOLS, null, ['بلاط سيراميك حديد انابيب زجاج ورق', TOOLS], ['@food', HOME]);
mean('قاطع قواطع', TOOLS, null, ['كهرباء كهربا تيار', TOOLS], ['@food بسكويت عجين', HOME]);
mean('مضرب مضارب', SPORT, SPORT, ['بيض كيك كريمه', ['houseware', 'electronics']], [BUGS, ['electronics', 'houseware']]);
mean('فاره', DEVICES, null, ['كمبيوتر لابتوب لاسلكيه', DEVICES], ['نجاره خشب', TOOLS]);
mean('موقد مواقد', DEVICES, null, ['لحام', TOOLS], ['غاز رحلات بر تخييم محمول', ['houseware', 'electronics', 'sports']], ['كهربائي كهرباء', DEVICES]);
mean('قماش اقمشه', ['tailor'], null, ['ثياب ثوب فستان خياطه تفصيل', ['tailor']]);
mean('محلول محاليل', PHARM, null, ['ملحي مطهر معقم جفاف عدسات عيون غسل طبي', PHARM], ['تنظيف', FOOD]);
mean('رف رفوف', ['furniture'], ['furniture'], ['تجفيف صحون بهارات', HOME]);
mean('براد', null, null, ['شاي شاهي قهوه', HOME], ['ماء مويه مياه', DEVICES]);
mean('شفاط شفاطات', DEVICES, null, ['انف حليب رضاعه', PHARM], ['مطبخ حمام هواء', ['electronics', 'hardware']]);
mean('زجاجه زجاجات', HOME, null, ['رضاعه رضيع حليب', CARE], ['ماء مويه عصير زيت حافظه', HOME]);
mean('مشابك مشبك', HOME, null, ['غسيل ملابس', HOME], ['ورق', PAPER], ['شعر', PHARM]);
mean('بلك بلكات', TOOLS, null, ['كهرباء كهربا مفتاح مفاتيح', TOOLS], [`ليزر ليزريه ايريديوم ${VEHICLE}`, CAR]);
mean('كره كوره كور كرات', SPORT, null, ['قدم سله طايره يد تنس مطاطيه طبيه', SPORT], ['قطن قطنيه', PHARM], ['لحم بطاطس جبن', FOOD]);
mean('مكنسه مكانس', FOOD, null, ['كهربائيه كهربا كهرباء شحن لاسلكيه روبوت', DEVICES], ['بلاستيك يدويه خوص نخل', FOOD]);

// ——— منتج، وبعض أوصافه تاخذه لمحل ثاني ———
mean('حبوب حبه', PHARM, null,
  ['افطار فطور كورن ذره شوفان كامله قمح شعير دخن شيا كاكاو كتان', FOOD], ['قهوه', ['cafe', 'grocery']],
  ['منع حمل صداع حساسيه فيتامين فيتامينات ضغط سكر سكري زكام كحه مسكن مسكنه نوم حديد معده قولون غده اسهال امساك', PHARM], ['بركه سوداء', ['spices', 'grocery']]);
mean('بخاخ بخاخات', PHARM, null,
  ['انف ربو حلق جروح فم الم عضلات حساسيه اطفال معقم كحول', PHARM], [`${BUGS} زيت فرن زجاج تنظيف معطر ملمع حمام`, FOOD], [`${WALLS} صدا لون الوان`, PAINT],
  ['شعر جسم مثبت وجه', CARE], ['زرع نباتات', GARDEN], ['رش فارغ فارغه ماء مويه', ['houseware', 'garden']]);
mean('كبسولات كبسوله', PHARM, null, [DRINKS, ['cafe', 'grocery']], ['غسيل ملابس صحون مواعين', FOOD], ['فيتامين فيتامينات اوميغا', PHARM]);
mean('معجون معاجين', CARE, null, ['اسنان سنان حلاقه', CARE], ['طماطم طماط فلفل ثوم', FOOD], [WALLS, PAINT]);
mean('صبغه', CARE, null, ['شعر حواجب لحيه شيب', CARE], [`${WALLS} زيتي`, PAINT], ['طعام اكل كيك بيض', FOOD]);
mean('صبغ اصباغ', PAINT, null, ['شعر حواجب لحيه شيب', CARE], [`${WALLS} زيتي`, PAINT], ['طعام اكل كيك بيض', FOOD]);
mean('طلاء', null, null, ['اظافر', BEAUTY], [WALLS, PAINT]);
mean('فرشاه فرشه فرش فرشات', CARE, null,
  [`جنوط كفرات اطارات ${VEHICLE}`, CAR], ['اسنان سنان شعر حلاقه اظافر', CARE], ['مكياج ظلال', BEAUTY], [WALLS, PAINT], ['رسم الوان تلوين', PAPER], ['تنظيف حمام مرحاض صحون مواعين ارضيات زجاج رضاعه', FOOD]);
mean('قفازات قفاز', CARE, null,
  ['طبي طبيه لاتكس فحص نتريل', PHARM], ['ملاكمه رياضه رياضيه دراجه جيم حديد', SPORT], ['شتوي شتويه صوف جلد', ['clothes']], ['فرن مطبخ', HOME], ['زراعه حديقه', GARDEN], ['عمل سلامه', TOOLS], ['غسيل صحون مواعين نايلون بلاستيك تنظيف', FOOD]);
mean('كريم', PHARM, PHARM, ['كراميل خفق طبخ كيك', FOOD], ['اساس', BEAUTY]);
mean('زيت', FOOD, FOOD, ['@food نباتي قلي طبخ بكر سمسم كانولا جلجلان دوار ذره زيتون نخيل', FOOD], ['شعر جسم مساج لحيه ارغان خروع اطفال', PHARM], [`فرامل قير هيدروليك ديزل محرك مكينه ${VEHICLE}`, CAR]);
mean('الوان', PAPER, PAPER, ['طعام اكل كيك', FOOD], [WALLS, PAINT]);
mean('شاور', ['kitchens', 'hardware'], null, ['جل كريم', CARE]);
mean('روب ارواب', FOOD, FOOD, ['استحمام حمام نوم', ['clothes']]);
mean('ورق اوراق', PAPER, PAPER,
  ['صنفره زجاج', TOOLS], ['جدران جدار', []], ['زبده فرن نشاف تغليف المنيوم خبز كيك مطبخ شواء حمام تواليت قصدير عنب', FOOD], ['لعب بلوت اونو', ['toys']], ['نعناع ليمون خس غار', ['grocery', 'produce']]);
mean('رول رولات', FOOD, FOOD, [WALLS, PAINT], ['شعر', PHARM]);
mean('مزيل', CARE, null, ['عرق رايحه رائحه', CARE], ['مناكير مكياج منكير طلاء', BEAUTY], ['بقع دهون ترسبات كلس وبر', FOOD], [WALLS + ' صدا', TOOLS]);
mean('منظف منظفات', FOOD, FOOD, ['زجاج فرن حمام ارضيات سجاد ملابس صحون مواعين غسالات بلاط خشب مقاعد كنب جلد', FOOD], ['بشره وجه', PHARM], [`فرامل حاقن بخاخات رديتر ${VEHICLE}`, CAR]);
mean('ملمع', FOOD, FOOD, ['خشب زجاج ارضيات اثاث', FOOD], ['شفاه', BEAUTY], [`تابلوه كفرات جنوط ${VEHICLE}`, CAR]);
mean('معطر معطرات', FOOD, FOOD, ['ملابس مفارش حمام', FOOD], ['فم', PHARM], [VEHICLE, ['carParts', 'grocery']]);
mean('مبيض مسحوق منعم', FOOD, FOOD, ['غسيل ملابس صحون مواعين', FOOD], ['اسنان', PHARM]);
mean('صابون', CARE, CARE, ['صحون مواعين اطباق غسيل ملابس الوان', FOOD]);
mean('شامبو', CARE, CARE, [VEHICLE, CAR], [ANIMALS, PETS], ['سجاد', FOOD]);
mean('بودره', ['cosmetics', 'pharmacy'], null, ['اطفال جسم رضع قدم', CARE], ['حليب شوكولاته كاكاو ثوم بصل كاسترد', FOOD], ['غسيل', FOOD], ['بروتين', SPORT]);
mean('لاصق لاصقه', null, null, ['طبي طبيه جروح الم ظهر', PHARM], [BUGS, FOOD], ['وجهين ورق جدار كتب', ['bookstore', 'hardware']], ['رموش', BEAUTY]);
mean('لاصقات لصقات لصقه', PHARM, null, ['طبي طبيه جروح الم ظهر', PHARM], [BUGS, FOOD], ['رموش', BEAUTY]);
mean('قلم اقلام', PAPER, PAPER, ['تظليل تحديد', PAPER], ['كحل روج حواجب شفاه ايلاينر', BEAUTY], ['انسولين', PHARM], ['ايباد لمس تابلت', PHONE]);
mean('سماعه سماعات', PHONE, PHONE, ['طبي طبيه اذن', ['medicalSupplies', 'pharmacy']], [VEHICLE, CAR]);
mean('ماء مويه مياه', FOOD, FOOD, ['اكسجين', PHARM], ['ورد زهر', FOOD], ['بطاريه رديتر', CAR]);
mean('حليب', FOOD, FOOD, ['رضع مواليد', CARE]);
mean('ملح', FOOD, FOOD, ['انجليزي', PHARM]);
mean('فحم', FOOD, FOOD, ['طبي', PHARM]);
mean('شمع', FOOD, FOOD, ['ازاله شعر واكس', PHARM], [VEHICLE, CAR]);
mean('دواء دوا', PHARM, PHARM, [`${BUGS} غسيل`, FOOD], [ANIMALS, PETS]);
mean('ابره ابر', PHARM, null, ['انسولين حقن تجميل', PHARM], ['خياطه ماكينه', []]);
mean('غراء غري', PAPER, PAPER, ['خشب حديد فوري فايق فائق', ['hardware', 'bookstore']], ['فيران', FOOD]);
mean('كشاف كشافات', ['lighting', 'hardware'], ['lighting', 'hardware'], [VEHICLE, CAR]);
mean('مرايه مرايا مصباح لمبه لمبات', ['houseware', 'hardware'], ['houseware', 'hardware'], [VEHICLE, CAR]);
mean('ريموت', DEVICES, DEVICES, [`باب بوابه كراج ${VEHICLE}`, []]);
mean('مكعبات', ['toys'], null, ['ثلج ماجي مرقه سكر', FOOD], ['لعب تركيب اطفال ليغو', ['toys']]);
mean('حزام احزمه', ['clothes'], ['clothes'], ['ظهر طبي بطن', ['medicalSupplies', 'pharmacy']], [`امان ${VEHICLE}`, CAR]);
mean('فوم', TOOLS, null, ['وجه بشره شعر حلاقه', PHARM], ['عزل بناء', TOOLS]);
mean('سويتش', ['toys'], null, ['انترنت نت شبكه', DEVICES], ['كهرباء كهربا', TOOLS]);
mean('بطانيه بطانيات', null, null, ['صوف قطن شتويه صيفيه سرير', ['houseware', 'furniture']]);
mean('خيمه خيام', SPORT, SPORT, ['اطفال لعب', ['toys', 'sports']]);
mean('حجر احجار', ['building'], null, ['كريم الماس', ['jewelry']], ['جدار بناء رخام', ['building']], ['شيشه معسل', FOOD]);
MEANINGS.set('مرايه', { alone: HOME, other: HOME, cases: [[set(VEHICLE), CAR]] });
MEANINGS.set('مرايا', MEANINGS.get('مرايه')!);
for (const k of ['مصباح', 'لمبه', 'لمبات']) MEANINGS.set(k, { alone: ['lighting', 'hardware'], other: ['lighting', 'hardware'], cases: [[set(VEHICLE), CAR]] });

// ——— كلمتين غرض واحد ولا غرضين؟ «دولاب ملابس» و«خبز بنادول» ———

/** أشياء تنشرى «لـ» شي: اللي بعدها وصفها، مو غرض ثاني */
const HOLDERS = set(
  'غساله نشافه مجفف ماكينه مكينه فرامه مفرمه عصاره مطحنه طاحونه مقلاه مقلايه قلايه غلايه براده سخان مضخه عداد دولاب دواليب خزانه رف رفوف طاوله طاولات كرسي سله سلال حامل حافظه حافظات '
  + 'منشر علاقه علاقات شماعه صندوق خزان دلو سطل لوح قالب فتاحه قشاره مقشره قطاعه سكين سكينه مبشره ملقط مصفاه صينيه صواني كوب صحن ملعقه مفرش غطا غطاء فلتر محول حوض ميزان شريط شريحه شرايح '
  + 'اله جهاز ترمس ابريق دله خرطوم حبل منظم شوايه برطمان برطمانات زجاجه مكبس موزع كريك طرمبه هلام بخاخ',
);
/** وصف للي قبلها دايم: «روبيان مقشر» */
const DESCRIBING = set('مقشر مقشره مجفف مجففه مطحون مطحونه مفروم مفرومه محمص مدخن مجمد مجمده مبشور مقطع مملح مبخر سايل سائل بودره معلب معلبه مشكل مشكله');
/** شكل الأكل: «جبن كاسات»، «ثوم بودرة» */
const SHAPES = set('كاسات اكواب شرايح مكعبات اصابع كرات لفايف رولات اعواد حبوب بخاخ');
/** من وش مصنوع: «ملاعق خشب» */
const MADE_OF = set('سيليكون سليكون خشب حديد بلاستيك زجاج ستيل المنيوم قطن جلد ذهب فضه رخام قماش نحاس فخار');
const EDIBLE: CategoryId[] = ['grocery', 'produce', 'spices', 'butcher', 'fish', 'bakery', 'sweets', 'cafe', 'restaurant'];

const lexicon = (t: string): CategoryId[] => {
  const forms = itemForms(t);
  return [...new Set(ITEM_CATEGORIES.filter(([w]) => forms.some((s) => w.includes(s))).flatMap(([, c]) => c))];
};
const has = (t: string, s: Set<string>) => stems(t).some((x) => s.has(x));
/** `@food`: الوصف أكل («قطاعة جبن»)، و`@home`: أواني («حامل سكاكين») */
function kinds(t: string): string[] {
  const c = lexicon(t);
  return !c.length ? [] : c.every((x) => EDIBLE.includes(x)) ? ['@food'] : c.includes('houseware') ? ['@home'] : [];
}
/** «هراسة بطاطس»، «مقطعة بصل»: وزن الأداة، وبعدها أكل */
const isTool = (t: string) => /^(م[^اوي]..ه|[^اوي].ا.ه)$/.test(t);
/** «مكنسة كهربائية»، «كهربائي» */
const ELECTRIC = /^ال?كه.?ر.{0,2}ب/;
/** «للجدار» و«بالغاز» وصف كمان */
const qualifiers = (t: string) => [...new Set([...kinds(t), ...stems(t), ...itemForms(t), ...(t.length > 4 && /^[لب](?!ل)/.test(t) ? [t.slice(1)] : [])])];

/** `next` وصف لـ`head`، مو غرض ثاني بعده بدون «و» */
export function describes(head: string, next: string): boolean {
  if (/^و../.test(next) && !lexicon(next).length) return false;
  if (has(next, DESCRIBING)) return true;
  const a = lexicon(head);
  const food = a.length > 0 && a.every((c) => EDIBLE.includes(c));
  if (has(next, SHAPES) && food) return true;
  // «بهارات لحم»
  if (a.includes('spices') && has(head, set('بهارات بهار خلطه')) && kinds(next).includes('@food')) return true;
  if (isTool(head) && !food && kinds(next).includes('@food')) return true;
  if (has(next, MADE_OF) && !food) return true;
  if (meaningOf(head)?.cases.some(([q]) => qualifiers(next).some((s) => q.has(s)))) return true;
  // «طاولة كرسي»: نفس المحل، فغرضين
  const b = lexicon(next);
  if (!b.length || b.some((c) => a.includes(c))) return false;
  if (has(head, HOLDERS)) return true;
  // «دريل طاولة»: شغلتين مو من مقاضي البيت قلّ ما تنقال ورا بعض. «صحون مناديل» غرضين
  const daily = (list: CategoryId[]) => list.length === 0 || list.some((c) => c === 'pharmacy' || EDIBLE.includes(c));
  return !daily(a) && !daily(b);
}

function meaningOf(head: string): Meaning | undefined {
  for (const s of stems(head)) if (MEANINGS.has(s)) return MEANINGS.get(s);
  if (lexicon(head).length) return undefined;
  // «مكينات»، «شرحة»: كتابة قريبة من كلمة لها أكثر من معنى
  const g = guessWord(head);
  return g ? MEANINGS.get(g.word) : undefined;
}

export interface ItemPlace {
  /** `sure: false`: اقتراحات للسؤال بس */
  cats: CategoryId[];
  sure: boolean;
}

/** محل الغرض من أول كلمة فيه ووصفها. `null` = ما عندنا كلام زيادة، والطريقة القديمة (كل كلمة لحالها) تكفي */
export function onePlace(title: string, use: ClothesUse | 'both' = 'both'): ItemPlace | null {
  const toks = tokenize(title).filter((t) => t.norm && !/^[0-9]/.test(t.norm) && !SKIP.has(t.norm) && !SKIP.has(t.norm.replace(/^ال/, '')));
  // «المراعي حليب»، «زيت عافية»: الماركة ما تغيّر المحل
  while (toks.length > 1 && stems(toks[0].norm).some((s) => BRAND.has(s) || BRAND.has(`ال${s}`))) toks.shift();
  const [head, ...rest] = toks.map((t) => t.norm);
  if (!head || TASK_VERBS.includes(head) || WASH_WORDS.includes(head) || has(head, SERVICES) || pairPlace(head, rest[0] ?? '')) return null;
  // «كفر جوال»: قاعدته في `itemPlace.ts`
  if (has(head, new Set(COVER_WORDS)) && rest.some((t) => COVERED_DEVICES.some((d) => stems(t).includes(d) || t === `ل${d}`))) return null;
  const real = (c: CategoryId[]) => c.filter(hasPlaceSource);
  // «شماعات اشعال»: كتابة ما نعرفها. نقيس على الكلمة اللي تشبهها، ولو الشبه ضعيف يبقى اقتراح
  const like = lexicon(head).length ? null : guessWord(head);
  const sure = (c: CategoryId[]): ItemPlace => ({ cats: real(c), sure: real(c).length > 0 && like?.sure !== false });
  const said = rest.filter((t) => !has(t, NEUTRAL) && !has(t, BRAND));

  const tagged = toks.length < tokenize(title).length;
  const garment = CLOTHES_TO_BUY.find(([w]) => stems(head).some((s) => w.includes(s)))?.[1];
  const washing = rest.some((t) => has(t, WASH) || /^لل(غسيل|كوي|مغسله)$/.test(t));
  if (garment) {
    const known = use !== 'both' && stems(head).some((s) => use.get(s) === 'buy');
    if (known || washing || /^ال/.test(head)) return null;
    // «ملابس قنص»، «ثوب شتوي»: يوصف اللي يبيه. «ثوبي» و«ملابس العيال» للمغسلة
    if ((rest.length || tagged) && !rest.some((t) => /^ال/.test(t)) && !OWN_CLOTHES.includes(head)) return sure(garment);
  }

  // «ساندويتش ميكر»، «وافل ميكر»: الجهاز اللي يسويه
  if (rest.includes('ميكر') || rest.includes('ميكرز')) return sure(DEVICES);
  const m = meaningOf(head);
  if (m) {
    const found = m.cases.find(([q]) => rest.some((t) => qualifiers(t).some((s) => q.has(s))));
    if (found) return sure(found[1]);
    const place = said.length ? m.other : m.alone;
    if (place) return sure(place);
    return { cats: real([...new Set([...(m.alone ?? []), ...m.cases.flatMap(([, c]) => c)])]), sure: false };
  }
  const own = like?.sure ? like.cats : lexicon(head);
  const food = own.length > 0 && own.every((c) => EDIBLE.includes(c));
  const kitchen = rest.length > 0 && kinds(rest[0]).includes('@food');
  // «هراسة بطاطس» تشبه «هريسة»، وممكن «سلاطة خضار» تكون سلطة: نسأل
  if (isTool(head) && kitchen && like && food) return { cats: [...HOME, ...real(own)], sure: false };
  if (isTool(head) && kitchen && !food && !own.some((c) => c === 'houseware' || c === 'electronics')) return sure([...HOME, ...DEVICES]);
  if (own.length && !own.includes('hardware') && !own.includes('mobile') && rest.some((t) => ELECTRIC.test(t))) return sure(DEVICES);
  // «إضاءة سيارة»، «مقص مخالب قطط»: وصف ياخذه لمحل ثاني
  if (own.length && !food && !own.some((c) => c === 'carParts' || c === 'tires' || c === 'mobile') && rest.some((t) => has(t, CARS))) return { cats: [...CAR, ...real(own)], sure: false };
  if (own.length && !own.includes('pets') && rest.some((t) => has(t, set(ANIMALS)))) return { cats: [...PETS, ...real(own)], sure: false };
  if (own.length && !like) return real(own).length ? (said.some((t) => lexicon(t).length) ? sure(own) : null) : said.length ? { cats: [], sure: false } : null;
  if (ITEM_CATEGORIES.some(([w]) => itemForms(head).some((s) => w.includes(s)))) return said.length ? { cats: [], sure: false } : null;
  if (namedProduct([head, ...rest])) return null;

  // أول كلمة ما نعرفها
  const g = like;
  if (g && real(g.cats).length) {
    if (!said.length) return { cats: real(g.cats), sure: g.sure };
    // معها وصف: ما يكفي شبه ضعيف («ستيكي نوت» مو ستيك)، ولا وصف من محل ثاني («بطانة ماسورة»)
    const other = said.flatMap(lexicon);
    const agrees = other.length ? other.some((c) => g.cats.includes(c)) : !g.weak;
    return { cats: real(g.cats), sure: g.sure && agrees };
  }
  const later = categoriesOfToks(tokenize(rest.join(' ')), 'both').filter(hasPlaceSource);
  return later.length ? { cats: later, sure: false } : null;
}
/** «حوض مغسلة»: «مغسلة» وصف الحوض، مو المحل اللي يروح له */
export function namesPlaceAsPart(text: string): boolean {
  const [head, next, ...rest] = tokenize(text).map((t) => t.norm);
  return !!next && !rest.length && !!meaningOf(head)?.cases.some(([q]) => q.has(next));
}

/** خدمة أو فاتورة، مو غرض بعينه: محلها من اللي بعدها («تصليح مكيف») */
const SERVICES = set('صيانه تصليح اصلاح تركيب فاتوره فواتير رصيد تعبيه شحن تبديل تغيير اكل طعام تنظيف قطع قطعه');
const CARS = set(VEHICLE);
const WASH = new Set([...WASH_WORDS, 'وسخ', 'وسخه', 'متسخه', 'مغاسل']);

// ——— وين يختار ———

const USUAL: CategoryId[] = ['grocery', 'pharmacy', 'houseware', 'hardware'];

/** أربع أماكن تطلع أزرار لغرض ما نعرفه: اللي يشبهه أول، ثم `ranked` (الأكثر عند المستخدم)، ثم الأشهر */
export function placeChoices(title: string, ranked: CategoryId[] = []): CategoryId[] {
  return sourcesOf([...((onePlace(title) ?? guessPlace(title))?.cats ?? []), ...ranked, ...USUAL]).slice(0, USUAL.length);
}
