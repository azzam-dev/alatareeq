import * as Speech from 'expo-speech';
import { useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';

/**
 * «قلها بصوتك»: المتصفح نفسه يحوّل الكلام لنص (Web Speech API، في Safari وChrome)، بدون سيرفرنا وبدون تسجيل عندنا.
 * Expo Go ما فيه تعرف على الصوت، فهناك يبقى المايك اللي في لوحة المفاتيح.
 */

interface Recognition {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type RecognitionClass = new () => Recognition;

function recognitionClass(): RecognitionClass | undefined {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return undefined;
  const w = window as unknown as { SpeechRecognition?: RecognitionClass; webkitSpeechRecognition?: RecognitionClass };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
}

export const voiceSupported = !!recognitionClass();

function errorText(code: string): string | null {
  switch (code) {
    case 'aborted': return null;
    case 'no-speech': return 'ما سمعت شي. اضغط وقلها مرة ثانية.';
    case 'not-allowed': return 'المايك مو مسموح. اسمح له من إعدادات المتصفح، أو اكتبها.';
    case 'service-not-allowed': return 'التعرف على الصوت مقفول في جوالك. فعّل «الإملاء» من إعدادات لوحة المفاتيح، أو اكتبها.';
    default: return 'ما قدرنا نسمعك الحين. جرّب مرة ثانية، أو اكتبها.';
  }
}

/** `onText`: الكلام أول بأول وأنت تتكلم. ما نحفظ شي لحالنا: المستخدم يشوف النص ويضغط «أضف» */
export function useVoiceInput(onText: (text: string) => void) {
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rec = useRef<Recognition | null>(null);
  const latest = useRef(onText);
  latest.current = onText;

  /** يقفل المايك ويتجاهل أي كلام يوصل بعدها (كتب بيده أو سكّر النافذة) */
  const cancel = () => {
    const r = rec.current;
    rec.current = null;
    setListening(false);
    try { r?.abort(); } catch { /* تجاهل */ }
  };
  useEffect(() => () => { const r = rec.current; rec.current = null; try { r?.abort(); } catch { /* تجاهل */ } }, []);

  const start = () => {
    const Rec = recognitionClass();
    if (!Rec || rec.current) return;
    setError(null);
    try {
      void Speech.stop();
      const r = new Rec();
      r.lang = 'ar-SA';
      r.interimResults = true;
      r.continuous = false;
      r.onresult = (e) => {
        if (rec.current !== r) return;
        const text = Array.from(e.results).map((x) => x[0]?.transcript ?? '').join(' ').replace(/\s+/g, ' ').trim();
        // الجوال يحط نقطة في آخر الجملة أحيانًا
        if (text) latest.current(text.replace(/[.۔]+$/, ''));
      };
      r.onerror = (e) => { if (rec.current === r) setError(errorText(e.error)); };
      r.onend = () => {
        if (rec.current !== r) return;
        rec.current = null;
        setListening(false);
      };
      rec.current = r;
      r.start();
      setListening(true);
    } catch {
      rec.current = null;
      setListening(false);
      setError(errorText('start'));
    }
  };

  /** «خلصت»: آخر كلام يوصل ثم يقفل لحاله */
  const finish = () => { try { rec.current?.stop(); } catch { cancel(); } };

  return { listening, error, start, finish, cancel };
}
