/**
 * Leaflet من موقعنا (`public/vendor`) مو من موقع ثاني: صفحة الخريطة تشوف بيانات التطبيق في المتصفح، فما نشغّل فيها كود من برا. وفي الجوال
 * `baseUrl` حق WebView هو الموقع الرسمي، فالرابط نفسه يشتغل.
 */
const AT = '/vendor/leaflet-1.9.4';
export const LEAFLET = `<link rel="stylesheet" href="${AT}/leaflet.css">
<script src="${AT}/leaflet.js"></script>`;
