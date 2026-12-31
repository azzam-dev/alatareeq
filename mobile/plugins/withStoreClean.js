const { withInfoPlist } = require('expo/config-plugins');

/**
 * `expo-task-manager` يضيف وضع الخلفية `fetch` لحاله، وما نستخدمه. أبل ترفض وضع خلفية ما له استخدام (2.5.4)، فنخلي `location` بس.
 * ولازم يكون آخر واحد في `plugins`: الإضافات تتنفذ من الآخر للأول، والأول فيها هو اللي يشوف النتيجة كاملة.
 */
module.exports = (config) => withInfoPlist(config, (c) => {
  c.modResults.UIBackgroundModes = (c.modResults.UIBackgroundModes ?? []).filter((m) => m === 'location');
  return c;
});
