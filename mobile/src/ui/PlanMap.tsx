import { useEffect, useRef, useState } from 'react';
import { WebView } from 'react-native-webview';
import { PLAN_MAP_HTML, type PlanMapData } from './planMapHtml';

export interface PlanMapProps {
  data: PlanMapData;
  /** يتغير لما يتغير المسار، فتقرّب الخريطة عليه */
  fitKey: string;
  onTap?: (p: { lat: number; lon: number }) => void;
}

/** الجوال: الخريطة في WebView (نسخة المتصفح في `PlanMap.web.tsx`) */
export function PlanMap({ data, fitKey, onTap }: PlanMapProps) {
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
      ref={ref}
      originWhitelist={['*']}
      // عنوان حقيقي عشان خوادم خرائط OpenStreetMap تقبل الطلب (ترفض بدون Referer)
      source={{ html: PLAN_MAP_HTML, baseUrl: 'https://alatareeq-948m.vercel.app/' }}
      onLoadEnd={() => setReady(true)}
      onMessage={(e) => {
        try {
          const m = JSON.parse(e.nativeEvent.data) as { type?: string; lat: number; lon: number };
          if (m.type === 'tap') onTap?.({ lat: m.lat, lon: m.lon });
        } catch { /* تجاهل */ }
      }}
      style={{ flex: 1 }}
    />
  );
}
