import type { Sample } from '../../../src/core/motion';
import { RoutePlayer } from './routePlayer';
import { TRIALS, type TrialId } from './trials';

/** نسخة التجربة: مكان `tools.ts` لما `metro.config.js` يبني `tajriba`. أي شي ينضاف هنا ينضاف هناك فاضي */
export const TEST_TOOLS: boolean = true;

export { tripLog } from './tripLog';

/** يمشي على مسار ثابت بدون سواقة */
export function testDrive(trial: TrialId, onSample: (s: Sample) => void, onEnd: () => void): RoutePlayer | null {
  return new RoutePlayer(TRIALS[trial].route, onSample, onEnd);
}
