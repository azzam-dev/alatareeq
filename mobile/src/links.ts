import { Platform } from 'react-native';

/** صفحات الموقع الرسمي اللي يطلبها الآب ستور. نفس العنوان في صفحة التطبيق هناك (`store/app-store.md`) */
export const PRIVACY_URL = Platform.OS === 'web' ? '/privacy.html' : 'https://alatareeq-948m.vercel.app/privacy.html';
/** إيميل التواصل. فاضي لين يحدده صاحب المشروع، وسطره في الإعدادات ما يبان قبلها. الآب ستور ما يقبل بدونه (1.5) */
export const CONTACT_EMAIL = '';
