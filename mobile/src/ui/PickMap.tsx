import { useEffect, useRef, useState } from 'react';
import { WebView } from 'react-native-webview';
import { PICK_MAP_HTML, type PickMapData } from './pickMapHtml';

/** وش ترسل الخريطة (`pickMapHtml.ts`) */
export type PickMapEvent =
  | { type: 'tap'; lat: number; lon: number; name?: string; kind?: string }
  | { type: 'pin'; i: number }
  | { type: 'moved'; lat: number; lon: number }
  | { type: 'ready' | 'failed' };

export interface PickMapProps {
  data: PickMapData;
  /** يتغير مع كل بحث، فتقرّب الخريطة على النتايج */
  fitKey: string;
  onEvent: (e: PickMapEvent) => void;
}

/** الجوال: الخريطة في WebView (نسخة المتصفح في `PickMap.web.tsx`) */
export function PickMap({ data, fitKey, onEvent }: PickMapProps) {
  const ref = useRef<WebView>(null);
  const [ready, setReady] = useState(false);
  const fitted = useRef('');

  useEffect(() => {
    if (!ready) return;
    const fit = fitted.current !== fitKey;
    fitted.current = fitKey;
    ref.current?.injectJavaScript(`window.handle(${JSON.stringify(JSON.stringify({ type: 'render', data, fit }))});true;`);
  }, [ready, data, fitKey]);

  return (
    <WebView
      ref={ref} originWhitelist={['*']} source={{ html: PICK_MAP_HTML, baseUrl: 'https://alatareeq-948m.vercel.app/' }}
      onLoadEnd={() => setReady(true)}
      onMessage={(e) => { try { onEvent(JSON.parse(e.nativeEvent.data) as PickMapEvent); } catch { /* تجاهل */ } }}
      style={{ flex: 1 }}
    />
  );
}
