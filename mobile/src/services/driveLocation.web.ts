import type * as Native from './driveLocation';

/** المتصفح ما يقدر يتابع الموقع والصفحة مو قدامك. موقعه من `engine.startWebGps` */
export const LOCKED_ALERTS = false;
export const driveTick = () => undefined;
export const watchDrive: typeof Native.watchDrive = () => Promise.reject(new Error('web'));
export const alwaysAllowed: typeof Native.alwaysAllowed = async () => null;
export const askAlways: typeof Native.askAlways = async () => undefined;
