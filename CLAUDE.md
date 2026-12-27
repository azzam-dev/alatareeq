# عالطريق (alatareeq)

تذكير للسائق ينبّه عند المرور بمكان مناسب، وتميّزه إنه يقيس **تكلفة التحويلة بالوقت** لا المسافة،
ويستهدف **نوع مكان** (فئة/براند) لا مكانًا واحدًا. عربي، RTL.
فيه نسختان: **الويب** (MVP بـ Vite في الجذر، متجمّد تقريبًا) و**تطبيق الجوال** (`mobile/` بـ Expo، هو الاتجاه الحالي).
المنطق المشترك بينهما في `src/core`.

## الـ Stack

الويب: Vite 8 · React 19 · TypeScript 7 (strict) · Leaflet 1.9 · Vitest 5 · بدون باكند (تطبيق الجوال له سيرفر Supabase، تحت).
بيانات الأماكن من Overpass/OpenStreetMap، المسارات من OSRM التجريبي، البحث بالاسم من Nominatim.
التخزين كله `localStorage` على الجهاز.

## الأوامر

```bash
npm run dev      # خادم التطوير (--host عشان تفتحه من الجوال)
npm test         # vitest على src/core فقط
npm run build    # tsc -b ثم vite build ← dist/
npm run icons    # يولّد أيقونات PNG من نفس تصميم public/icons/icon.svg
npm run functions # ينسخ ملفات src/core اللي تحتاجها دوال Supabase لـ supabase/functions/_shared (قبل أي نشر)
```

المعاينة داخل Claude: `.claude/launch.json` يشغّل Vite على المنفذ 5178.

ما فيه ESLint. فحص النوع هو `tsc -b` (strict + noUnusedLocals)، وهو جزء من `build`.

## المجلدات

| المجلد | المسؤولية |
| --- | --- |
| `src/core/` | المنطق الصافي والمختبَر، مشترك بين الويب والتطبيق: تطبيع عربي، محلل الجملة، الوقت، الهندسة، تقدير التحويلة، بوابة قواعد التنبيه، آلة الحالات، نصوص التنبيه، تصنيف أماكن OSM (`placeKind.ts`)، والأغراض داخل التذكير (`items.ts` بقاموس `products.ts`، بدون ذكاء اصطناعي بقرار صاحب المشروع)، والبحث عن فئة (`categorySearch.ts`؛ الفئات بـ `more: true` تطلع بالبحث بس). وخاص بتطبيق الجوال: الجملة ← تذكير لكل غرض بمحل وآخر موعد (`reminderInput.ts`، وتقسيم الجملة اللي فيها أكثر من محل في `clauses.ts`)، واسم المحل اللي ينعرض لو اسمه بلغة ما تنقرا (`readableName.ts`)، والمحل اللي Google مصنّفه غلط مثل محل ورد نوعه «بقالة» (`mislabeled.ts`)، والأولوية (`priority.ts`)، وآخر الموعد وإشعاره و«ذكرني» (`deadline.ts`)، وخانات «مذكرة» (`notesView.ts`)، وتجميع «تمت» وفرزها والحذف منها (`doneGroups.ts`)، وتفضيلات المستخدم «الغرض ← المحل» (`learned.ts`)، وعدد التنبيهات وأقصى تأخير اللي يتعلمون من ردوده (`alertLearning.ts`)، والتعرف على براند من اسم فيه خطأ على نتائج TomTom (`brandName.ts`)، ومربعات الأماكن وأرقام فئات TomTom (`placeTiles.ts`)، والمدينة من الإحداثيات أو من الجملة (`cities.ts`)، ووين ينبه كل نوع محل واللي ينخفي (`placeSource.ts`)، والغرض اللي محله حسب الفعل أو اللي بعده مثل «ثوب» و«كفر» (`itemPlace.ts`)، وأنواع Google Places لكل فئة وتحويل نتائجه لمربعات مع شيل أي مكان حالته غير «شغال» (`googlePlaces.ts`)، ويستخدمهم السيرفر، ومشوار الوجهة: المحلات على الخط ونقاط التوقف ورابط خرائط Google (`tripPlan.ts`)، والاختيار بين الطرق وأحسن محل لكل غرض (`routeChoice.ts`)، وطلب وقت الطريق من Google (`googleRoutes.ts`، يستخدمه السيرفر)، ومناطق البراند ومطابقة اسمه في نتائج Google (`brandAreas.ts`، `brandMatch.ts`)، وترتيب الفئات بالأكثر استخدامًا (`categoryUsage.ts`)، وهل مكانين من مصدرين نفس المحل (`sameStore.ts`، لبلاغات «المحل مقفل»). **بدون أي API متصفح أو React Native.** |
| `supabase/` | سيرفر تطبيق الجوال (مشروع Supabase `alatareeq`): جدول `brands` ودالة `functions/verify-brand` (تصحيح البراند)، وجدول `google_tiles` ودالة `functions/nearby-places-google` (أماكن Google بمربعات، يستخدمها `tajriba`)، ودالة `functions/route-times` (وقت الطريق مع الزحمة من Google Routes، بدون جداول، يستخدمها `tajriba`)، وجدولين `place_tiles` و`tomtom_budget` ودالة `functions/nearby-places` (أماكن TomTom، يستخدمها `main`)، وجدول `closed_reports` ودالة `functions/closed-places` (تبليغات «المحل مقفل نهائيًا»)، وجدول `trip_logs` (مؤقت للاختبار)، ونسخ الترحيلات في `migrations/`، و`functions/_shared/` منسوخة من `src/core` بـ `npm run functions` (لا تعدّلها يدويًا). |
| `src/services/` | الربط بالعالم: `osm.ts` (Overpass/OSRM/Nominatim)، `placeCache.ts`، `device.ts` (صوت/نطق/إشعارات/wake lock)، `simulator.ts`، و`engine.ts` اللي يوصّل كل شيء. |
| `src/state/` | مخزن واحد على `localStorage` + سجل القرارات. |
| `src/ui/` | الواجهات فقط: اليوم، المشوار (خريطة)، السجل، الإعدادات، الترحيب، لوحة التنبيه. |
| `scripts/`, `public/` | مولّد الأيقونات، وملفات PWA (manifest، sw.js، أيقونات). |

نقطة البداية لفهم المنتج: `src/services/engine.ts` → `checkPassBy()`.

## الـ Conventions المتبعة

- **منطق الأعمال في `src/core` كدوال صافية.** الخدمات تنسّق والواجهات تعرض؛ ما فيه قرار تنبيه يُحسب في UI.
- **ما فيه `export default`** في المشروع كله — تصدير بالاسم دائمًا، واستيراد نسبي، والأنواع بـ `import type`.
- **الأخطاء ما تُرمى للواجهة**: الخدمة تمسكها وتحوّلها لنص عربي في الحالة (`gpsError`, `placesError`, `cache.error`).
  ووصول التخزين وواجهات الجهاز دائمًا داخل `try/catch` مع تجاهل صامت، لأن المتصفح يرفضها أحيانًا.
- **الحالة**: `store` خارجي + `useStore(selector)` عبر `useSyncExternalStore`، والمحرك له لقطة خاصة `useEngine()`.
- **الاختبارات**: `src/core/*.test.ts` فقط، بـ Vitest في بيئة node، بأسماء عربية، وبوقت ثابت (`NOW`) بدل `Date.now()`.
  ما فيه mocks ولا شبكة في الاختبارات — لأن كل شيء قابل للاختبار صافي أصلًا.
- **النصوص العربية مكتوبة مباشرة في الكود** (ما فيه طبقة i18n)، والتواريخ دائمًا `ar-SA-u-nu-latn-ca-gregory`.
- CSS يدوي في `src/styles.css` بمتغيرات `:root` ووضع ليلي عبر `prefers-color-scheme`؛ ما فيه مكتبة تنسيق.

## لا تفعل

- **لا تستورد شيئًا من المتصفح أو React Native أو أي حزمة داخل `src/core`** (اختباراتها تعمل في node، وتطبيق `mobile/` يستوردها كما هي).
- **لا تنادِ Overpass/OSRM/Nominatim من خارج `services/osm.ts`** — فيه طابور `queued()` بفاصل ثانية،
  والخوادم المجتمعية تحظر عند تجاوز الحد.
- **لا ترجّع مصفوفة أو كائنًا جديدًا من selector في `useStore`** (`.filter` مثلًا) — يسبب حلقة إعادة رسم لا نهائية. اشتق بـ `useMemo`.
- **لا تشيل `isolation`/`z-index` من `.map-wrap`** — طبقات Leaflet تصل z-index 700 وتغطي لوحة التنبيه.
- **لا تكتب `≥` أو `≤` في نص عربي** — الرموز تنعكس في RTL وتقلب المعنى. اكتب «٥٠٪ أو أكثر».
- **لا تعدّل نطاق التشكيل في `normalize.ts`** بدون تحقق: توسيعه يبلع الأرقام العربية (U+0660) قبل تحويلها.
- **لا تغيّر `base: './'` في `vite.config.ts`** — النشر والـ PWA يعتمدان على المسارات النسبية.
- في وضع المحاكاة الزمن مأخوذ من `sample.t` لا من `Date.now()`؛ أي منطق يعتمد على الوقت داخل المحرك يستخدم `t`.

## تطبيق الجوال (`mobile/`)

Expo SDK 57 · React Native 0.86 · TypeScript (strict) · بدون خريطة. يُجرَّب على iPhone داخل Expo Go.
التذاكير والإعدادات و`pendingGo` في AsyncStorage (ما فيه سجل). الأماكن وأنت تسوق **من Google Places عن طريق السيرفر بمربعات**
(`tilePlaces` في `services/places.ts` ← دالة `nearby-places-google`، من ٨ ديسمبر ٢٠٢٦ بقرار صاحب المشروع بدل TomTom، بمفتاح التجربة لين يجي
مفتاح رسمي)، والمشوار التجريبي على مسارين ثابتين (`mobile/src/mock/trials.ts`: العليا في الرياض، وطريق الملك خالد في بريدة) بنفس الأماكن.
**«أي شك ما يطلع»** (قرار صاحب المشروع): المكان اللي حالته عند Google غير «شغال» ما ينحفظ (`googleToTile`)، وبلاغ «المحل مقفل» من عند المحل
يشيله عند الكل. «ممكن مغلق» في تطبيق Google Maps ما يوصل للمطوّرين. التحويلة تقديرية (بدون OSRM).
المفاتيح في `mobile/.env.local` (مستثنى من git، ومتغيرات `EXPO_PUBLIC_*` تنقرأ وقت تشغيل الخادم فقط، فأعد تشغيله بعد أي تغيير):
`EXPO_PUBLIC_TOMTOM_KEY`، و`EXPO_PUBLIC_SUPABASE_URL` و`EXPO_PUBLIC_SUPABASE_ANON_KEY` (المفتاح العام). لا تطبع قيمة مفتاح في أي مخرجات.

**السيرفر (Supabase):** الخطة المجانية توقف المشروع لو ما انستخدم فترة (صار ديسمبر ٢٠٢٦، ورجّعته `restore_project`): لو أدوات Supabase تعطي
timeout شيك الحالة بـ `get_project`. أماكن Google في جدول `google_tiles` (٣٠ يوم، شروط Google) ودالة `nearby-places-google` (المفتاح في Secrets
باسم `GOOGLE_PLACES_KEY` الرسمي، وإلا `GOOGLE_DEMO_KEY`: ١٠٠ طلب باليوم للتطبيق كله). البراندات المشتركة في جدول `brands` (التطبيق يقرأ بس، والكتابة من الدالة)، ودالة `verify-brand` تصحح الاسم
بالجدول ثم TomTom، و`nearby-places` تجيب أماكن المربعات بسؤال واحد لكل مربع وحصة لكل نوع من رصيد TomTom
(**٢٥٠٠ طلب بالشهر للبحث كله**، `MONTHLY_PLACES_BUDGET`). مفتاح TomTom على السيرفر في Supabase Secrets باسم `TOMTOM_KEY` (صاحب المشروع يضيفه من اللوحة، لا تمرّره بالمحادثة).
**قبل إنشاء أي شي جديد في Supabase (جدول، دالة، مشروع) اعرض على صاحب المشروع بالضبط وش بينشئ.** بعد أي تعديل على الجدول شغّل فحص الأمان.
رصيد TomTom المجاني **٢٥٠٠ طلب بحث بالشهر** (`verify-brand` و`nearby-places` مع بعض)، ومفتاح Google التجربة **١٠٠ طلب باليوم** (`nearby-places-google`، ومثلها لحالها لـ `route-times`)،
فأي تجربة بطلبات حقيقية (حتى المشوار التجريبي على طريق جديد) تصرف منهم.
**النشر:** عدّلت ملف في `src/core` تستخدمه دالة؟ شغّل `npm run functions` ثم انشر الدالة وملفاتها المشتركة بأسماء `../_shared/<الملف>.ts`
(ما فيه Supabase CLI على الجهاز؛ النشر من أداة Supabase). ملفات الترحيل في `supabase/migrations/` نسخة من اللي انطبق، مو تُطبّق لحالها.

**الموقع (Vercel):** نسخة الجوال نفسها تنبني كموقع من GitHub: كل push على `main` يحدّث الموقع الرسمي، وأي فرع ثاني له رابط معاينة
(`tajriba`: https://alatareeq-948m-git-tajriba-me-5abe.vercel.app). حالة البناء والرابط: `gh api repos/azzam-dev/alatareeq/commits/<sha>/statuses`
(أداة Vercel هنا ما تشوف المشروع). الإعدادات في `mobile/vercel.json`، ومتغيرات
Supabase العامة في `mobile/.env.production` (داخل git عمدًا، **لا تحط فيه مفتاح سري**). مشروع Vercel لازم Root Directory = `mobile` مع
«Include files outside the root directory»، وإلا يبني الويب القديم أو يفشل على `../src/core`. تجربة البناء محليًا: `npx expo export -p web` داخل `mobile/`.

```bash
npm --prefix mobile start        # خادم Expo لجوال صاحب المشروع (Expo Go، نفس شبكة Wi-Fi)
npm --prefix mobile run web      # نفس التطبيق في المتصفح للتحقق من الواجهة والمحرك
```

فحص النوع: `npx tsc --noEmit` داخل `mobile/`. المعاينة داخل Claude في `.claude/launch.json`: `mobile` (خادم الجوال)
و`mobile-web` (المتصفح)، **الاثنين على المنفذ 8081**: أوقف واحد قبل تشغيل الثاني، ورجّع `mobile` بعد التحقق.
معاينة `mobile` نفسها تخدم نسخة المتصفح على `http://localhost:8081`، فغالبًا تتحقق فيها بدون تبديل. التحميل الجديد يفقد بيانات المتصفح
أحيانًا (يرجع الترحيب)، ومتغيرات `.env.local` الجديدة تحتاج إعادة تشغيل الخادم.

| الملف | المسؤولية |
| --- | --- |
| `App.tsx` | الشريط تحت: «مذكرة» · زر + بالنص · «تمت»، والإعدادات من ⚙ فوق بشاشة لها سهم رجوع، و«الخريطة الحية» من 🗺 جنبها (مؤقت للاختبار). الترحيب، بطاقة التنبيه فوق، «رحت له؟»، رسالة «انضاف» تحت، المحرر ونافذة الإضافة، ربط الإشعارات، وتشغيل مراقبة الموقع تلقائيًا. |
| `src/ui/NotesScreen.tsx`, `DoneScreen.tsx`, `AddSheet.tsx` | «مذكرة» (اللي باقي بثلاث خانات من `src/core/notesView.ts`: الكل، والأولوية، والموعد للي لها موعد بس؛ و«انتهى» للي فات موعده)، «تمت» («جبتها» بفرز التاريخ/الفئة/المكان، و«انتهى موعدها»، و🗑 لحذف المحدد أو الكل)، ونافذة + (تحفظ مباشرة لو فهمت الغرض ومحله، وإلا تفتح المحرر). |
| `src/services/planner.ts`, `src/ui/TripModeCard.tsx`, `PlanScreen.tsx`, `PointSheet.tsx`, `PlanMap(.web).tsx`, `planMapHtml.ts`، ولاختيار النقطة `PickMap(.web).tsx`, `pickMapHtml.ts`, `services/mapPlaces.ts` (بلاط OpenFreeMap) | «رايح لوجهة»: النوع الثاني (`tripMode: 'plan'`، والتنبيهات توقف). تبدأ فاضية كل مرة، وآخر وجهة اقتراح. وجهة ← كم طريق يختار بينها، ووقتها من Google (`src/services/routeTimes.ts`، **ما ينعرض مع خريطتنا**: شروط Google 20.2) ← محلات قدامك على نفس الطريق لكل نوع (`judge` يتأكد من السواقة بـ OSRM: بدون ديورة ولا رجعة ولا محل وراك) ← خط ← رابط خرائط Google بنقاط توقف. الحساب في `src/core/tripPlan.ts`، والمسار والبحث من `../src/services/osm.ts` (نفس طابور الويب). المحفوظ أول، و٨ طلبات Google بالكثير لكل بحث (`PLAN_REQUESTS`). |
| `src/ui/CategoryPicker.tsx`, `DeadlineField.tsx`, `BrandField.tsx` | في المحرر: اختيار الفئة من نافذة ببحث، و«آخر موعد» (اليوم، الوقت نص ساعة نص ساعة، «ذكرني»)، و«براند أو اسم» («تأكد من الاسم» ثم `BrandAsk`). |
| `src/services/brandPlaces.ts`, `src/ui/BrandAsk.tsx` | البراند بالاسم من Google: `lookup` (أي محل باسمه وبأي كتابة: اختيارات من `storeOptions`، «تقصد كذا؟» أو «أي واحد تقصد؟» أو «ما لقينا كذا بالضبط» مع اللي يشبهه، طلبين بالكثير، وما ينحفظ شي بدون تأكيد) و`want` (فروعه حول طريقك: طلب لكل منطقة ١٢ كم أو ربعها، ٣٠ يوم في الجوال). السؤال بزر، لا مع الكتابة (كل سؤال ممكن يصرف طلب). `googleQuota.ts` يوقف ١٠ د لو Google رفض. |
| `src/services/voiceInput.ts` | «🎤 قلها» في نافذة +: تعرف المتصفح على الصوت (Safari/Chrome)، ويعبّي الخانة بس. Expo Go ما يدعمه. |
| `src/services/webDrive.ts` | نسخة المتصفح وأنت تسوق: الشاشة ما تقفل (`wakeLock`)، وأول لمسة تفتح الصوت في Safari. |
| `src/services/closedPlaces.ts` | «المحل مقفل نهائيًا» (من «لا» في التنبيه ومن «رحت له؟»): ينشال عندك فورًا، ولو بلّغت والجوال عند المحل (١٥٠ م) ينشال عند الكل من بلاغ واحد (دالة `closed-places`). يطابق برقم المحل وبالمكان والاسم (`src/core/sameStore.ts`، لأن رقم Google غير رقم TomTom)، وترجّعه من الإعدادات. `deviceId.ts` رقم الجوال العشوائي. |
| `src/services/engine.ts` | محرك الجوال (نسخة من محرك الويب بدون خريطة ولا OSRM)، تنبيه المرور بس (`pass`، وزر «لا» فيه «مو هذا المحل» و«مو بهالمشوار» و«المحل مقفل»، وبعد «المحل مقفل» وأنت واقف «أقرب بديل» `offerAlternative`، والتنبيه الجاي بعد ٢٠ ث لو رديت و٤٥ ث لو ما رديت: `trip.nextAlertAt`. التنبيه عن الغرض مربوط بالمحل: تجاوزته بدون ما توقف ← الأغراض ترجع تنبه عند اللي بعده، مرتين بالكثير بالمشوار (`markAlerted`/`releaseOnPass` في `src/core/gate.ts`)، وما ينعاد تنبيه ما رديت عليه إلا لو بقى من حد المشوار دور لكل نوع محل (`turnGate`)، و«مو هذا المحل» ما ينحسب من الحد (`onWrongPlace`)، ووقفت جنبه ٩٠ ث ← بعد المشوار كرت «وقفت عنده، جبت شي؟» (`watchStop` ← `asks` ← `pendingGo` بـ `stopped`، وأغراضه تبقى تنبه لين تجاوب). **وأنت تسوق ما يطلع إلا تنبيه المحل**: أي سؤال يمر بـ `askReady`)، ومصدرين: `gps` (أماكن `tilePlaces`) و`test` (المشوار التجريبي، بنفس أماكن `tilePlaces`). على الويب الموقع من `navigator.geolocation` مباشرة (`startWebGps`)، لأن `watchPositionAsync` في `expo-location` للويب فيه خلل يضيّع المواقع. فيه كمان انتهاء التنبيهات (`sweepAlerts`) وجواب «خلصت؟» (`confirmGo`). |
| `src/services/device.ts` | إشعارات بأزرار (فئة لكل نوع تنبيه) بطابور مرتّب، نطق، اهتزاز، و«اذهب» / «افتح في خرائط Google». |
| `src/services/places.ts`, `src/mock/` | `tilePlaces`: مربعات الأماكن من السيرفر (`FUNCTION` = `nearby-places-google`، محفوظة في الجوال ٣٠ يوم) للسواقة والمشوار التجريبي، و`branchOf`. مسارات المشوار التجريبي في `src/mock/trials.ts` (المسار بس). |
| `src/services/routePlayer.ts` | المشوار التجريبي: يمشي على مسار ثابت بدون شبكة. |
| `src/ui/GoCheckCard.tsx` | «رحت له؟» بعد «اذهب» بعلامة صح لكل غرض (من `src/core/items.ts`)، ونفس الكرت «وقفت عنده، جبت شي؟» لما `pendingGo.stopped` (بـ«ما دخلته» بدل «المحل مقفل»). |
| `src/state/store.ts`, `src/ui/` | المخزن والواجهات، بنفس أنماط الويب. |
| `src/services/tripLog.ts`, `tripDetails.ts`, `src/ui/TripDetailsScreen.tsx`, `TripMap(.web).tsx`, `tripMapHtml.ts` | **مؤقت للاختبار:** «سجّل مشاويري» في الإعدادات يسجّل المشوار، وزر 🗺 فوق يفتح «الخريطة الحية» (حساب المحرك الحين: `position` و`nearbyPlaces` و`candidates`، عن طريق `liveMap`)، وشاشة «تفاصيل المشوار» تعرضه (الحالي وآخر ١٠، من الجوال نفسه) على خريطة Leaflet داخل WebView (Expo Go) أو iframe (المتصفح)، ويرتفع لحاله لجدول `trip_logs` بعد كل مشوار. ينشالون مع الجدول و`react-native-webview` بعد الاختبار (التفاصيل في PROGRESS.md). |

- **كل تذكير «عند المرور» وله محل** (فئة أو براند): ما فيه «عند الوصول» ولا تنبيه بوقت. الوقت في الجملة يصير **آخر موعد**
  (`src/core/reminderInput.ts` → `readReminders`، وكل غرض تذكير مستقل)، والجملة اللي ما لها محل («أتصل على أبوي») ما تنحفظ. السجل انشال كامل.
- **اسم المحل ما ينعرض خام أبد**: `placeTitle(place)`، والمحفوظ من قبل `savedName`، ومع رقم بعده `dots(...)` (`src/core/readableName.ts`).
- **الشرح اللي ما يحتاجه المستخدم كل مرة خلف «؟»** (`HelpTitle` / `HelpDot` في `parts.tsx`، و`hint` في `Stepper`/`ToggleRow` يطلع منه).
- **يستورد `src/core` بمسار نسبي** (`../../../src/core/...`)، و`metro.config.js` يضيفه لـ `watchFolders`. أي تبعية
  تنضاف لـ core تكسر التطبيق، فخله صافي.
- **الألوان من `C` في `ui/theme.ts` بس** (حتى صفحات الخرائط `*MapHtml.ts` بـ`${C.brand}`)، والأيقونات من `ui/Icon.tsx` مو رموز ولا إيموجي،
  و`Text` و`TextInput` من `ui/Text.tsx` مو من `react-native` (الخط). **مرفوض من صاحب المشروع:** الأخضر القديم، والرسومات وأي شكل يبين إنه AI: لا رسومات زينة، ولا أيقونات
  داخل دوائر، ولا كرت حول كل شي.
- **الوضع الداكن** (زر في الإعدادات، `store.dark`): نفس أسماء الألوان بقيمتين (`LIGHT` و`DARK` في `ui/theme.ts`)، و`paint` في `App.tsx` يبدّل قيم `C` قبل ما ترسم الشاشات. عشان كذا:
  الأنماط بـ `sheet(() => ({...}))` مو `StyleSheet.create`، وما فيه ثابت فوق الملف يحفظ لون من `C` (سوّه دالة)، ولا `memo` ولا React Compiler على الشاشات: ما ترسم من جديد لما يتغير الوضع.
  كلام أبيض فوق لون: `brandFill` و`badFill`، والكلام الملوّن: `brand` و`bad`. أي لون جديد ينحط له القيمتين، والكلام الداكن وضوحه ٧٠ أو أكثر بمقياس APCA (٤٫٥ حق WCAG يمدح الفاتح على الداكن وهو باهت بالعين). الخرائط: `ui/mapDark.ts`.
- **RTL يدوي**: الصفوف `flexDirection: ROW` من `ui/theme.ts`، والنصوص `textAlign: 'right'` + `writingDirection: 'rtl'`.
  لا تستخدم `I18nManager.forceRTL` (يأثر على Expo Go نفسه ويحتاج إعادة تشغيل).
- **الإعدادات للي ما يقدر يقرره إلا المستخدم بس** (صاحب المشروع: «بسيطه ومفهومه»): قبل ما تضيف إعداد حط له قيمة زينة أو خله تلقائي. بدون «؟»، وأدوات الاختبار مقفلة تحت.
- **عدد التنبيهات وأقصى تأخير مو إعدادات في الجوال**: من `store.alertLearning` (`src/core/alertLearning.ts`) عن طريق `engine.settings()` و`trip.limit`.
  `maxDetourMin` و`maxAlertsPerTrip` في `Settings` للويب القديم. المشوار التجريبي ما يعلّم.
- **انتهاء التنبيه بوقت المشوار (`engineNow()`)، لا بـ `setTimeout` بالساعة**: المؤقت ما يشتغل والجوال مقفل، والمشوار التجريبي أسرع من الساعة.
- **تنبيهات الطريق خانة إشعار وحدة (`DRIVE_NOTIFICATION`)**: امسح إشعار التنبيه نفسه بـ `dismissNotification`، لا `dismissAll`،
  وخلّ الإرسال والمسح يمرّون بطابور `serial` في `device.ts`.
- **قاموس الأغراض `ITEM_CATEGORIES` (`lexicon.ts`) كلماته مطبّعة** (ه بدل ة، ي بدل ى وئ، ا بدل أ؛ و«ء» الأخيرة تبقى) وكل كلمة فيه غرض تلقائيًا.
  اختبارات `categorySearch.test.ts` ترفض الكلمة غير المطبّعة أو المكررة أو اللي تتعارض مع اسم محل/فعل/كمية. لا تضيف كلمة لها معنى ثاني
  شائع (ساعه، ريال، حنا، بس): تخرب فهم الجملة.
- **النص من iPhone فيه أحيانًا حروف اتجاه مخفية** (U+200F قبل الكلمة): أي مقارنة كلمات تمر بـ `normalize` (يشيل `INVISIBLE`)،
  لا مقارنة النص الخام. اختبارات Node والمتصفح ما تبيّنها لأن الكتابة فيها ما تضيف الحرف.
- `Alert.alert` ما يشتغل في نسخة المتصفح: استخدم `confirmDelete` و`showNotice` من `services/device.ts` (نوافذ المتصفح على الويب). والكتابة بأداة الكتابة في المتصفح ما توصل
  لخانة React Native أحيانًا؛ عبّها بـ `form_input` أو بمحدد `value` + حدث `input`.
- **Expo Go يحتاج CLI مسجّل دخول بنفس حساب الجوال، والمشروع مربوط** (`extra.eas.projectId` و`owner` في `app.json`).
  لا تشيلهم، وإلا يرجع الجوال يرفض المشروع. تحقق: `npx expo whoami` داخل `mobile/`.
- **الجوال يوصل بعنوان الجهاز في الشبكة** (`exp://<IP>:8081`)، والـ CLI غير التفاعلي ما يطبع QR؛ ولّده من الرابط.
- **على PowerShell `npm` محجوب في جهاز صاحب المشروع**: أعطه أوامر بـ `mobile\node_modules\.bin\expo.cmd`.

## git

فرعين: `main` (الافتراضي على GitHub والموقع الرسمي) و`tajriba` (تعديلات صاحب المشروع، والشغل الجاري عليه). commit وpush بطلب صاحب
المشروع فقط، والدمج في `main` بطلبه بس. ريبو خاص.

اقرأ PROGRESS.md لآخر حالة عمل.
