import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';

/**
 * سهم الرجوع في المتصفح (وسحبة الرجوع في iPhone) يقفل آخر شي انفتح: نافذة أو شاشة، بدل ما يطلع من التطبيق.
 * كل طبقة مفتوحة لها خانة في سجل المتصفح ومكتوب فيها رقمها (`layer`)، فنعرف وين صرنا من الخانة نفسها مو من العد:
 * المتصفح يرجع خانتين مرة وحدة، ويرجّعنا من خرائط Google لصفحة تحملت من جديد.
 */
interface Layer { close: () => void }

const layers: Layer[] = [];
/** رقم الخانة اللي حنا فيها. 0 = الشاشة الأولى، والرجوع منها يطلع من التطبيق مثل أي موقع */
let depth = 0;
/** طلبنا من المتصفح يتحرك وننتظر `popstate` */
let moving: ReturnType<typeof setTimeout> | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;

/** نافذة تقفل وتنفتح غيرها بنفس اللحظة: ننتظر شوي عشان ما نحرك السجل مرتين */
const SETTLE_MS = 30;
/** المتصفح ما رد على طلبنا: نقرا وين حنا ونكمل */
const MOVE_WAIT_MS = 800;

const on = Platform.OS === 'web' && typeof window !== 'undefined' && !!window.history?.pushState;

const here = (): number => {
  const n = (window.history.state as { layer?: unknown } | null)?.layer;
  return typeof n === 'number' && n > 0 ? n : 0;
};

function later() {
  if (timer) clearTimeout(timer);
  timer = setTimeout(sync, SETTLE_MS);
}

/** يخلي خانات السجل بعدد الطبقات المفتوحة */
function sync() {
  timer = null;
  if (moving) return;
  try {
    while (depth < layers.length) window.history.pushState({ layer: ++depth }, '');
    if (depth > layers.length) {
      moving = setTimeout(arrived, MOVE_WAIT_MS);
      window.history.go(layers.length - depth);
    }
  } catch { /* Safari يرفض لو كثرت الطلبات: السهم يرجع لعادته */ }
}

function arrived() {
  if (moving) clearTimeout(moving);
  moving = null;
  depth = here();
  later();
}

function onPop() {
  const ours = !!moving;
  arrived();
  // المستخدم رجع: نقفل اللي فوق الخانة اللي وصلها. وزر «التالي» على شي انقفل: `sync` يرجّعنا
  if (!ours) for (const l of layers.slice(depth).reverse()) l.close();
}

if (on) {
  // رجع من خرائط Google أو حدّث الصفحة وفيها شي مفتوح: التطبيق يبدأ من أوله، فنرجع لأول خانة
  depth = here();
  window.addEventListener('popstate', onPop);
  if (depth) later();
}

/** قبل ما نطلع لموقع ثاني من نافذة تقفل: رجوعنا في السجل يلغي الطلعة، فننتظره يخلص */
export async function settled(): Promise<void> {
  do await new Promise((r) => setTimeout(r, SETTLE_MS * 2)); while (timer || moving);
}

/** `open`: فيه شي مفتوح يقفله الرجوع بـ`close` */
export function useBack(close: () => void, open = true) {
  const fn = useRef(close);
  fn.current = close;
  useEffect(() => {
    if (!on || !open) return;
    const layer: Layer = { close: () => fn.current() };
    layers.push(layer);
    later();
    return () => {
      layers.splice(layers.indexOf(layer), 1);
      later();
    };
  }, [open]);
}
