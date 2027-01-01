import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * دالة ما تتغير أبد، وتنادي آخر نسخة من `fn`. تنعطى لشاشة أو سطر عليه `memo`: ما ينرسم من جديد بس لأن اللي فوقه انرسم.
 * اللي عليه `memo` لازم يوصله الوضع (`dark`) كقيمة، وإلا يبقى بألوانه القديمة لما يتغير (`paint` في `theme.ts`).
 */
export function useSame<A extends unknown[], R>(fn: (...args: A) => R): (...args: A) => R {
  const last = useRef(fn);
  last.current = fn;
  return useCallback((...args: A) => last.current(...args), []);
}

/** الشاشة مفتوحة وما تغيّر شي: «آخر موعد اليوم» لازم يصير «فات موعده» لحاله */
export function useMinute(): number {
  const [minute, setMinute] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setMinute((m) => m + 1), 60_000);
    return () => clearInterval(t);
  }, []);
  return minute;
}
