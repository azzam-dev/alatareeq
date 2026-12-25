import { useEffect, useRef, useState } from 'react';
import type { PlanMapProps } from './PlanMap';
import { PLAN_MAP_HTML } from './planMapHtml';

/** نسخة المتصفح: الخريطة في iframe (WebView ما يشتغل على الويب) */
export function PlanMap({ data, fitKey, onTap }: PlanMapProps) {
  const ref = useRef<HTMLIFrameElement>(null);
  const [ready, setReady] = useState(false);
  const fitted = useRef('');
  const tap = useRef(onTap);
  tap.current = onTap;

  useEffect(() => {
    if (!ready) return;
    const fit = fitted.current !== fitKey;
    fitted.current = fitKey;
    ref.current?.contentWindow?.postMessage({ type: 'render', data, fit }, '*');
  }, [ready, data, fitKey]);

  useEffect(() => {
    const on = (e: MessageEvent) => {
      if (e.source !== ref.current?.contentWindow || e.data?.type !== 'tap') return;
      tap.current?.({ lat: Number(e.data.lat), lon: Number(e.data.lon) });
    };
    window.addEventListener('message', on);
    return () => window.removeEventListener('message', on);
  }, []);

  return (
    <iframe
      ref={ref} title="خريطة المشوار" srcDoc={PLAN_MAP_HTML} onLoad={() => setReady(true)}
      style={{ border: 0, width: '100%', height: '100%', display: 'block' }}
    />
  );
}
