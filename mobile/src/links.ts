import { Linking, Platform } from 'react-native';

/** صفحات الموقع الرسمي اللي يطلبها الآب ستور. نفس العنوان في صفحة التطبيق هناك (`store/app-store.md`) */
const page = (file: string) => (Platform.OS === 'web' ? file : `https://alatareeq-948m.vercel.app${file}`);
export const PRIVACY_URL = page('/privacy.html');
export const TERMS_URL = page('/terms.html');
/** شروط Google تطلب رابطين: شروط خرائطه وسياسته (3.2.2). ورخصة OpenStreetMap تطلب رابطها */
export const GOOGLE_TERMS_URL = 'https://maps.google.com/help/terms_maps/';
export const GOOGLE_PRIVACY_URL = 'https://policies.google.com/privacy';
export const OSM_URL = 'https://www.openstreetmap.org/copyright';

export const openLink = (url: string) => { Linking.openURL(url).catch(() => undefined); };

/** إيميل التواصل. فاضي لين يحدده صاحب المشروع، وسطره في الإعدادات ما يبان قبلها. الآب ستور ما يقبل بدونه (1.5) */
export const CONTACT_EMAIL = '';
