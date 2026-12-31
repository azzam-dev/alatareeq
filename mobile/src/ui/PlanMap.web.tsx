import { useEffect, useRef, useState } from 'react';
import type { PlanMapProps } from './PlanMap';
import { mapBack } from './mapDark';
import { planMapHtml } from './planMapHtml';

/** نسخة المتصفح: الخريطة في iframe (WebView ما يشتغل على الويب) */
export function PlanMap({ data, fitKey }: PlanMapProps) {
  const ref = useRef<HTMLIFrameElement>(null);
  const [html] = useState(planMapHtml);
  const [ready, setReady] = useState(false);
  const fitted = useRef('');

  useEffect(() => {
    if (!ready) return;
    const fit = fitted.current !== fitKey;
    fitted.current = fitKey;
    ref.current?.contentWindow?.postMessage({ type: 'render', data, fit }, '*');
  }, [ready, data, fitKey]);

  return (
    <iframe
      ref={ref} title="خريطة المشوار" srcDoc={html} onLoad={() => setReady(true)}
      style={{ border: 0, width: '100%', height: '100%', display: 'block', ...mapBack() }}
    />
  );
}
