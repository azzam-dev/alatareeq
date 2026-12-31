import { useEffect, useRef, useState } from 'react';
import { WebView } from 'react-native-webview';
import { mapBack } from './mapDark';
import { planMapHtml, type PlanMapData } from './planMapHtml';

export interface PlanMapProps {
  data: PlanMapData;
  /** يتغير لما يتغير المسار، فتقرّب الخريطة عليه */
  fitKey: string;
}

/** الجوال: الخريطة في WebView (نسخة المتصفح في `PlanMap.web.tsx`) */
export function PlanMap({ data, fitKey }: PlanMapProps) {
  const ref = useRef<WebView>(null);
  const [html] = useState(planMapHtml);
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
      source={{ html, baseUrl: 'https://alatareeq-948m.vercel.app/' }}
      onLoadEnd={() => setReady(true)}
      style={[{ flex: 1 }, mapBack()]}
    />
  );
}
