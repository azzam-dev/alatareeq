import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';

const TAG = 'alatareeq';
let now = false;

/** تطبيق الجوال: الشاشة ما تقفل وأنت تسوق والتطبيق قدامك (المتصفح له `wakeLock` في `webDrive.ts`) */
export function keepAwake(on: boolean) {
  if (on === now) return;
  now = on;
  (on ? activateKeepAwakeAsync(TAG) : deactivateKeepAwake(TAG)).catch(() => { now = !on; });
}
