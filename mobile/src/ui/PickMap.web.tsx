import { useEffect, useRef, useState } from 'react';
import type { PickMapProps } from './PickMap';
import { mapBack } from './mapDark';
import { pickMapHtml, type PickMapEvent } from './pickMapHtml';

/** نسخة المتصفح: الخريطة في iframe (WebView ما يشتغل على الويب) */
export function PickMap({ data, fitKey, onEvent }: PickMapProps) {
  const ref = useRef<HTMLIFrameElement>(null);
  const [html] = useState(pickMapHtml);
  const [ready, setReady] = useState(false);
  const fitted = useRef('');
  const handler = useRef(onEvent);
  handler.current = onEvent;

  useEffect(() => {
    if (!ready) return;
    const fit = fitted.current !== fitKey;
    fitted.current = fitKey;
    ref.current?.contentWindow?.postMessage({ type: 'render', data, fit }, '*');
  }, [ready, data, fitKey]);

  useEffect(() => {
    const on = (e: MessageEvent) => {
      if (e.source === ref.current?.contentWindow && typeof e.data?.type === 'string') handler.current(e.data as PickMapEvent);
    };
    window.addEventListener('message', on);
    return () => window.removeEventListener('message', on);
  }, []);

  return (
    <iframe
      ref={ref} title="خريطة اختيار المكان" srcDoc={html} onLoad={() => setReady(true)}
      style={{ border: 0, width: '100%', height: '100%', display: 'block', ...mapBack() }}
    />
  );
}
