import { Platform } from 'react-native';

/**
 * التسجيل بـGoogle بس (صاحب المشروع ٣١ ديسمبر: «الدخول بس بقوقل ابيه مابي يوزرات»). يطلع لما يجهز إعداده في `.env.production`، وبدونه التطبيق
 * مثل قبل: بدون شاشة تسجيل ولا حساب. تطبيق الآب ستور ما يدعمها للحين: أبل تطلب معها الدخول بحسابها (4.8)، ويحتاج حساب مطوّر.
 */
const web = Platform.OS === 'web' && typeof window !== 'undefined';

/** `client id` عام، مو سر */
export const GOOGLE_CLIENT = process.env.EXPO_PUBLIC_GOOGLE_CLIENT_ID ?? '';
export const BY_GOOGLE = web && GOOGLE_CLIENT !== '';
/**
 * رمز على الإيميل: مكتوب ومطفي بقرار صاحب المشروع، فما يبان ولا يوصل لأي كلام. باقي لأن أبل بتطلب طريقة ثانية خاصة (4.8). تشغيله يحتاج معه
 * إيميل إرسال في Supabase، و`account_owner` في الترحيل (ترفضه الحين)، والسياسة والقوانين
 */
export const BY_EMAIL = web && process.env.EXPO_PUBLIC_EMAIL_SIGN_IN === '1';
export const CAN_SIGN_IN = BY_GOOGLE || BY_EMAIL;

/**
 * التسجيل إجباري (صاحب المشروع ٣١ ديسمبر: «خلى التسجيل اجباري، واللي بدون حساب فقط يشوف»). `false` = اللي بدون حساب يستخدمه كامل:
 * أبل ممكن ترفض الإجباري (5.1.1)، فتغييره هنا بس.
 */
export const MUST_SIGN_IN = true;
