import { useEffect, useRef, useState } from 'react';
import { WebView } from 'react-native-webview';
import { mapBack } from './mapDark';
import { pickMapHtml, type PickMapData, type PickMapEvent } from './pickMapHtml';

export interface PickMapProps {
  data: PickMapData;
  /** يتغير مع كل بحث، فتقرّب الخريطة على النتايج */
  fitKey: string;
  onEvent: (e: PickMapEvent) => void;
}

/** الجوال: الخريطة في WebView (نسخة المتصفح في `PickMap.web.tsx`) */
export function PickMap({ data, fitKey, onEvent }: PickMapProps) {
  const ref = useRef<WebView>(null);
  const [html] = useState(pickMapHtml);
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
      ref={ref} originWhitelist={['*']} source={{ html, baseUrl: 'https://alatareeq-948m.vercel.app/' }}
      onLoadEnd={() => setReady(true)}
      onMessage={(e) => { try { onEvent(JSON.parse(e.nativeEvent.data) as PickMapEvent); } catch { /* تجاهل */ } }}
      style={[{ flex: 1 }, mapBack()]}
    />
  );
}
