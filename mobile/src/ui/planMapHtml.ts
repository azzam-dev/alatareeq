/**
 * خريطة «رايح لوجهة»: صفحة Leaflet في WebView (الجوال) أو iframe (المتصفح). الشاشة ترسل `{ type: 'render', data: PlanMapData, fit }`،
 * والصفحة ترد `{ type: 'tap', lat, lon }` لما المستخدم يحدد نقطة (`data.tap`).
 */
export interface PlanMapData {
  route: [number, number][];
  /** الطرق الثانية اللي يقدر يختارها، باهتة */
  others: [number, number][][];
  /** خط تقريبي (خدمة المسار ما ردت) */
  rough: boolean;
  from: [number, number] | null;
  to: [number, number] | null;
  /** `order`: رقم المحل المختار بالترتيب، و`null` = اختيار ما اختاره */
  places: { id: string; lat: number; lon: number; emoji: string; name: string; info: string; order: number | null }[];
  /** وضع التحديد: لمسة على الخريطة تحط نقطة */
  tap: boolean;
  /** وين تبدأ الخريطة لو ما فيه شي عليها */
  center: [number, number];
}

export const PLAN_MAP_HTML = `<!doctype html>
<html lang="ar"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1">
<link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css">
<script src="https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js"></script>
<style>
  html, body, #map { margin: 0; height: 100%; }
  body { font: 14px/1.5 -apple-system, system-ui, "Segoe UI", Tahoma, sans-serif; }
  .leaflet-popup-content { direction: rtl; text-align: right; white-space: pre-line; }
  .pin { width: 26px; height: 26px; border-radius: 50%; background: #fff; border: 2px solid #9AA39F; display: flex; opacity: .85;
    align-items: center; justify-content: center; font-size: 13px; box-shadow: 0 1px 4px rgba(0,0,0,.3); }
  .stop { width: 32px; height: 32px; border-radius: 50%; background: #0F6B4F; border: 3px solid #fff; color: #fff; font-weight: 700;
    font-size: 16px; display: flex; align-items: center; justify-content: center; box-shadow: 0 1px 5px rgba(0,0,0,.45); }
  .start { width: 14px; height: 14px; border-radius: 50%; background: #2F6FD6; border: 3px solid #fff; box-shadow: 0 0 0 2px #2F6FD6; }
  .dest { font-size: 28px; line-height: 32px; text-align: center; filter: drop-shadow(0 1px 2px rgba(0,0,0,.4)); }
</style></head>
<body>
<div id="map"></div>
<script>
var map = L.map('map', { zoomControl: false }).setView([24.71, 46.67], 11);
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap · OSRM' }).addTo(map);
var layer = L.layerGroup().addTo(map), data = null, fitTo = null;
function esc(s) { return String(s).replace(/[&<>]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]; }); }
function out(m) {
  if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(JSON.stringify(m));
  else window.parent.postMessage(m, '*');
}
function mark(at, cls, html, size, z) {
  return L.marker(at, { zIndexOffset: z, icon: L.divIcon({ className: '', iconSize: [size, size], iconAnchor: [size / 2, cls === 'dest' ? size : size / 2],
    html: '<div class="' + cls + '">' + html + '</div>' }) }).addTo(layer);
}
function render(d, fit) {
  data = d;
  layer.clearLayers();
  (d.others || []).forEach(function (r) { L.polyline(r, { color: '#7C8782', weight: 5, opacity: 0.55, interactive: false }).addTo(layer); });
  if (d.route.length > 1) {
    L.polyline(d.route, { color: '#fff', weight: 9, opacity: 0.9, interactive: false }).addTo(layer);
    L.polyline(d.route, { color: '#0F6B4F', weight: 5, opacity: 0.95, interactive: false, dashArray: d.rough ? '4 10' : null }).addTo(layer);
  }
  d.places.forEach(function (p) {
    var m = p.order ? mark([p.lat, p.lon], 'stop', p.order, 38, 900) : mark([p.lat, p.lon], 'pin', p.emoji, 30, 100);
    m.bindPopup('<b>' + esc(p.name) + '</b>\\n' + esc(p.info));
  });
  if (d.from) mark(d.from, 'start', '', 20, 500);
  if (d.to) mark(d.to, 'dest', '📍', 32, 1000);
  if (fit) {
    fitTo = d.route.concat(d.from ? [d.from] : [], d.to ? [d.to] : []);
    doFit();
  }
}
function doFit() {
  map.invalidateSize();
  if (!data || !map.getSize().x) return;
  if (!fitTo || !fitTo.length) { map.setView(data.center, 11); return; }
  if (fitTo.length === 1) { map.setView(fitTo[0], 15); return; }
  map.fitBounds(L.latLngBounds(fitTo), { padding: [28, 28], maxZoom: 16 });
}
new ResizeObserver(doFit).observe(document.getElementById('map'));
map.on('click', function (e) { if (data && data.tap) out({ type: 'tap', lat: e.latlng.lat, lon: e.latlng.wrap().lng }); });
window.handle = function (m) {
  if (typeof m === 'string') { try { m = JSON.parse(m); } catch (e) { return; } }
  if (m && m.type === 'render') render(m.data, m.fit);
};
window.addEventListener('message', function (e) { window.handle(e.data); });
</script>
</body></html>`;
