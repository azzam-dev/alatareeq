# عالطريق في الآب ستور

آخر تحديث: ٣١ ديسمبر ٢٠٢٦. الشروط من [App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/) و[Upcoming Requirements](https://developer.apple.com/support/upcoming-requirements/).

## جاهز في الكود

| الشرط | وين |
|---|---|
| بدون أدوات اختبار ولا كلمة «تجريبي» (2.1، 2.2) | `metro.config.js` |
| موقع بالخلفية لاستخدامه بس، وبدون وضع خلفية زايد (2.5.4) | `driveLocation.ts`، `plugins/withStoreClean.js` |
| يستخدم الموقع والتطبيق يشرح ليش (5.1.5)، و«دائمًا» اختيار مو شرط (5.1.1) | `app.json`، `locales/ar.json` |
| سياسة خصوصية داخل التطبيق وبرابط، وقوانين استخدام (5.1.1) | الإعدادات ← «السياسة والقوانين»، `public/privacy.html`، `public/terms.html` |
| الحذف من داخل التطبيق (5.1.1) | الإعدادات ← حسابه فوق ← «احذف حسابي» |
| التسجيل إجباري: أبل ممكن ترفضه (5.1.1 v). يصير اختياري من `MUST_SIGN_IN` في `mobile/src/services/signInWays.ts` | باقي |
| مع الدخول بـGoogle لازم الدخول بحساب أبل (4.8) | باقي، يحتاج حساب المطوّر |
| بيان الخصوصية وأسباب الواجهات | `app.json` ← `privacyManifests` |
| أكثر من موقع ملفوف (4.2) | تطبيق أصلي، إشعارات بأزرار، والشاشة مقفلة |
| أيقونة ١٠٢٤ بدون شفافية، وشاشة فتح | `assets/` (`npm run icons`) |
| التشفير | `usesNonExemptEncryption: false` |

## لازم قبل الإرسال

1. **حساب أبل للمطوّرين:** صاحب المشروع.
2. **مصدر المحلات (5.2.2: لازم تكون مسموح لك بشروط الخدمة).** أكبر شي باقي:
   - مفتاح Google الحالي تجربة، و[شروطه](https://cloud.google.com/terms/maps-platform/demo-project-terms) تمنع التطبيقات المفتوحة للناس. يحتاج مفتاح رسمي بحساب فوترة: صاحب المشروع.
   - [شروط الأماكن](https://cloud.google.com/maps-platform/terms/maps-service-terms) تسمح نحفظ الإحداثيات ٣٠ يوم ورقم المحل، مو الاسم. الحين نحفظ الاسم في `google_tiles` والجوال.
   - محلات Google ما تنعرض على خريطة غير خريطة Google: «رايح لوجهة» يعرضها على OpenStreetMap.
   - لازم «Google Maps» يبان جنب المحلات.
3. **اسم المسؤول وإيميل للتواصل** (1.5، ونظام حماية البيانات ١٣): صاحب المشروع. في `src/links.ts` و`public/privacy.html` و`public/terms.html`، عربي وإنجليزي.
   ومعها محامي يراجع: النقل خارج المملكة (قاعدة البيانات في الهند)، والتسجيل في سجل سدايا، وحدود المسؤولية.
4. **خوادم الطرق والبحث** (`router.project-osrm.org`، `nominatim.openstreetmap.org`، `tile.openstreetmap.org`) مجانية للتجربة والاستخدام الخفيف. لو كثر الناس لازم خدمة مدفوعة أو سيرفر لنا.
5. **Supabase:** حد الطلبات (المقترح جاهز وينتظر موافقته)، والخطة المجانية توقف المشروع لو ما انستخدم.
6. **دمج `tajriba` في `main`:** رابط الخصوصية وملفات الخريطة من الموقع الرسمي.
7. **تجربة على iPhone من TestFlight:** القفل، و«تركيز القيادة»، وخرائط Google قدامك، والبطارية يوم كامل، والاتجاه (يمين لليسار) والخط المكبّر.
8. **صور الشاشات** من iPhone نفسه بعد أول نسخة.
9. **الاسم النهائي:** مؤجل بطلب صاحب المشروع. `bundleIdentifier` ما يتغير بعد أول رفع لأبل.

## الرفع لما يجي الحساب

```bash
cd mobile
npx eas-cli login
npx eas-cli build -p ios --profile tajriba      # على جوالك، فيها أدوات الاختبار
npx eas-cli build -p ios --profile production   # الأساسية
npx eas-cli submit -p ios --profile production
```

## صفحة التطبيق (مسودة)

- **الفئة:** الملاحة، والثانية الإنتاجية.
- **السطر الثاني (٣٠ حرف):** ننبهك لما تقرّب من محل غرضك
- **الوصف:** اكتب أغراضك وانساها. وأنت تسوق، إذا صار قدامك محل فيه غرضك وما يأخرك إلا دقايق، نقول لك. حتى والشاشة مقفلة أو خرائطك مفتوحة. اكتبها مثل ما تقولها: «خبز وبنادول»، «قهوة من محلي المفضل»، «دفتر قبل بكرة». رايح لوجهة؟ نرتب لك المحلات اللي على طريقك. بدون حساب وبدون إعلانات، وأغراضك في جوالك بس. المتابعة المستمرة للموقع بالخلفية ممكن تنقص البطارية.
- **الكلمات:** تذكير,مشاوير,أغراض,بقالة,صيدلية,قائمة,سواقة,طريق,مقاضي
- **التوفر:** السعودية بس، لأن المحلات لها.
- **العمر:** بدون محتوى حساس. الأجوبة يوافق عليها صاحب المشروع بنفسه.

## أجوبة الخصوصية (App Privacy)

| النوع | ليش | مربوط بالشخص | تتبع |
|---|---|---|---|
| Precise Location | البحث عن محل باسمه، والطريق | لا | لا |
| Coarse Location | المحلات اللي قدامه | لا | لا |
| Search History | اسم المحل اللي يكتبه | لا | لا |
| Device ID | رقم عشوائي مع بلاغ المحل المقفل | لا | لا |
| Customer Support | ملاحظة بلاغ المحل المقفل للدعم | لا | لا |

## ملاحظات للمراجع (Notes for Review)

> Alatareeq (Arabic only, Saudi Arabia only) reminds drivers of errands. The user writes an item such as bread, and gets one notification when a store that sells it is ahead on the road.
>
> Background location: errands are useful only while driving, when the phone is locked or a navigation app is in front. Location runs in the background only while the user has open errands, drops to low accuracy after 5 minutes parked, and stops when the list is empty. "While Using" is enough. "Always" is optional, in Settings.
>
> No account is needed. Store data covers Saudi Arabia, so alerts cannot be triggered elsewhere. A video of a real drive is attached.

الفيديو يتصور من مشوار حقيقي بنسخة TestFlight: المراجع برا السعودية وما يقدر يشوف التنبيه (2.1).
