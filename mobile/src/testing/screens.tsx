import type * as On from './screens.on';

/** النسخة الأساسية: بدون شاشات الاختبار (`screens.on.tsx` في نسخة التجربة، و`metro.config.js` يبدّلهم) */
export const TestSection = (() => null) as unknown as typeof On.TestSection;
export const TripDetailsScreen: typeof On.TripDetailsScreen = (() => null) as unknown as typeof On.TripDetailsScreen;
export const startRecording: typeof On.startRecording = () => undefined;
export const BlankSamples = (() => null) as unknown as typeof On.BlankSamples;
export const trialStatus: typeof On.trialStatus = () => '';
export const VERSION_TEXT: typeof On.VERSION_TEXT = null;
export const DEMO: typeof On.DEMO = null;
/** سطور تنضاف في «وش نرسل من جوالك؟» */
export const TEST_SENT: typeof On.TEST_SENT = [];
