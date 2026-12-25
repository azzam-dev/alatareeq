// المنطق المشترك في ../src/core (خارج مجلد التطبيق)، فنخلي Metro يراقبه ويحزمه.
// ملفات core صافية بدون أي حزم، فما نحتاج نغيّر مسارات node_modules.
const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
// و`services/osm.ts`: المسار (OSRM) والبحث عن وجهة (Nominatim) بنفس طابور الويب
config.watchFolders = [path.resolve(__dirname, '../src/core'), path.resolve(__dirname, '../src/services')];

module.exports = config;
