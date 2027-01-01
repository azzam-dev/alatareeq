// المنطق المشترك في ../src/core (خارج مجلد التطبيق)، فنخلي Metro يراقبه ويحزمه.
// ملفات core صافية بدون أي حزم، فما نحتاج نغيّر مسارات node_modules.
const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
// و`services/osm.ts`: المسار (OSRM) والبحث عن وجهة (Nominatim) بنفس طابور الويب
config.watchFolders = [path.resolve(__dirname, '../src/core'), path.resolve(__dirname, '../src/services')];

/**
 * نسختين من نفس الكود: الأساسية (`main` والآب ستور) بدون أي أداة اختبار ولا تسجيل مشاوير، والتجربة (فرع `tajriba` في Vercel، أو `expo start`
 * على الجهاز، أو `ALATAREEQ_TEST=1`). الأساسية هي الافتراضي، ودمج `tajriba` في `main` ما ينقل معه شي: نفس الكود ينبني هناك بدونها.
 * في التجربة `src/testing/tools` و`screens` يصيرون `*.on`، فالملفات الثانية ما تدخل البناء أصلًا.
 */
const { VERCEL_ENV, VERCEL_GIT_COMMIT_REF, ALATAREEQ_TEST } = process.env;
const TEST = ALATAREEQ_TEST ? ALATAREEQ_TEST === '1'
  : (VERCEL_ENV === 'preview' && VERCEL_GIT_COMMIT_REF === 'tajriba') || (!process.env.CI && process.argv.includes('start'));
console.log(TEST ? 'عالطريق: نسخة التجربة (فيها أدوات الاختبار)' : 'عالطريق: النسخة الأساسية');

config.resolver.resolveRequest = (context, name, platform) => {
  const found = context.resolveRequest(context, name, platform);
  if (!TEST || found.type !== 'sourceFile') return found;
  const swap = found.filePath.match(/^(.*[\\/]src[\\/]testing[\\/])(tools|screens)\.tsx?$/);
  return swap ? { type: 'sourceFile', filePath: `${swap[1]}${swap[2]}.on.${swap[2] === 'tools' ? 'ts' : 'tsx'}` } : found;
};

// الكلام العربي في ملف التطبيق مثل ما هو: كان كل حرف ينكتب بستة (`\u062E`)، فالملف أكبر بـ٢٠٠ كيلو يقراها الجوال مع كل فتحة
const { minifierConfig } = config.transformer;
config.transformer.minifierConfig = { ...minifierConfig, output: { ...minifierConfig?.output, ascii_only: false } };

module.exports = config;
