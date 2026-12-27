import type { MapPlace, MapView } from '../../../src/core/mapPlaces';
import { mapDarkCss } from './mapDark';
import { C } from './theme';

/**
 * خريطة اختيار الوجهة أو البداية: عليها المحلات والمعالم بأسمائها، وتضغط على المحل نفسه. نفس Leaflet حق خريطة المشوار، والأسماء عناصر
 * صفحة عادية فوقها (`src/core/mapPlaces.ts`)، فتشتغل حتى بدون WebGL. الشاشة ترسل `{ type: 'render', data: PickMapData, fit }`،
 * والصفحة ترد بـ`PickMapEvent`.
 */
export interface PickMapData {
  center: [number, number];
  /** موقع السائق */
  me: [number, number] | null;
  /** المحلات والمعالم الظاهرة، الأهم أول */
  places: MapPlace[];
  /** نتايج البحث */
  pins: { lat: number; lon: number; name: string }[];
  /** رقم النتيجة المختارة، أو -1 */
  chosen: number;
  picked: [number, number] | null;
}

export type PickMapEvent =
  /** محل من الخريطة */
  | { type: 'place'; lat: number; lon: number; name: string; kind: string }
  /** نقطة ما عليها اسم */
  | { type: 'point'; lat: number; lon: number }
  /** نتيجة بحث */
  | { type: 'pin'; i: number }
  | { type: 'view'; view: MapView }
  /** Leaflet ما وصل */
  | { type: 'failed' };

/** دالة مو ثابت: الألوان حسب الوضع وقت فتح الخريطة */
export const pickMapHtml = () => `<!doctype html>
<html lang="ar"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1">
<link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css">
<script src="https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js"></script>
<style>
  html, body, #map { margin: 0; height: 100%; }
  body { font: 600 12px/16px -apple-system, system-ui, "Segoe UI", Tahoma, sans-serif; }
  .leaflet-tile-pane { filter: saturate(.75) opacity(.85); }
  .spot { position: absolute; transform: translate(-50%, -14px); display: flex; flex-direction: column; align-items: center; }
  .spot i { font-style: normal; width: 24px; height: 24px; border-radius: 50%; background: #fff; border: 2px solid #C2571A; font-size: 13px;
    display: flex; align-items: center; justify-content: center; box-shadow: 0 1px 3px rgba(0,0,0,.35); }
  .spot span, .pin span { max-width: 116px; margin-top: 1px; padding: 0 5px; border-radius: 7px; background: rgba(255,255,255,.92); color: #5B2E08;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .small i { width: 9px; height: 9px; border-width: 2px; background: #C2571A; border-color: #fff; font-size: 0; margin: 10px; }
  .small span { display: none; }
  .pin { position: absolute; transform: translate(-50%, -17px); display: flex; flex-direction: column; align-items: center; }
  .pin b { width: 30px; height: 30px; border-radius: 50%; background: ${C.brandFill}; border: 3px solid #fff; color: #fff; font-size: 15px; display: flex;
    align-items: center; justify-content: center; box-shadow: 0 1px 5px rgba(0,0,0,.45); }
  .pin span { background: ${C.brandFill}; color: #fff; max-width: 150px; }
  .on b { background: #C2571A; width: 38px; height: 38px; font-size: 18px; } .on span { background: #C2571A; }
  .picked { font-size: 38px; line-height: 40px; text-align: center; filter: drop-shadow(0 1px 2px rgba(0,0,0,.4)); }
  .me { width: 14px; height: 14px; border-radius: 50%; background: #2F6FD6; border: 3px solid #fff; box-shadow: 0 0 0 2px #2F6FD6; }
${mapDarkCss(`.spot i { background: ${C.card}; border-color: #D9824E; }
  .spot span { background: rgba(41,37,45,.92); color: ${C.sand}; }
  .small i { background: #D9824E; border-color: ${C.bg}; }`)}
</style></head>
<body>
<div id="map"></div>
<script>
var map = null, data = null, fitTo = null, marks = null, spots = null;
function out(m) {
  if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(JSON.stringify(m));
  else window.parent.postMessage(m, '*');
}
function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
function mark(at, html, z, group) {
  return L.marker(at, { zIndexOffset: z, icon: L.divIcon({ className: '', iconSize: [0, 0], html: html }) }).addTo(group);
}
function send() {
  var b = map.getBounds();
  out({ type: 'view', view: { zoom: map.getZoom(), south: b.getSouth(), west: b.getWest(), north: b.getNorth(), east: b.getEast() } });
}
function hits(list, a) {
  return list.some(function (b) { return a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1]; });
}
/** المحلات: الأهم ياخذ اسمه، واللي ما له مكان يصير نقطة، واللي فوق نقطة ثانية ينتظر التقريب */
function drawSpots() {
  spots.clearLayers();
  var taken = data.pins.map(function (p) { var q = map.latLngToContainerPoint([p.lat, p.lon]); return [q.x - 75, q.y - 18, q.x + 75, q.y + 32]; });
  data.places.forEach(function (p) {
    var q = map.latLngToContainerPoint([p.lat, p.lon]), half = Math.min(58, 8 + p.name.length * 3.4);
    var big = [q.x - half, q.y - 14, q.x + half, q.y + 28], small = [q.x - 9, q.y - 9, q.x + 9, q.y + 9], cls = 'spot';
    if (!hits(taken, big)) taken.push(big);
    else if (map.getZoom() >= 15 && !hits(taken, small)) { taken.push(small); cls = 'spot small'; }
    else return;
    mark([p.lat, p.lon], '<div class="' + cls + '"><i>' + esc(p.emoji) + '</i><span dir="auto">' + esc(p.name) + '</span></div>', 0, spots)
      .on('click', function () { out({ type: 'place', lat: p.lat, lon: p.lon, name: p.name, kind: p.kind }); });
  });
}
function draw() {
  marks.clearLayers();
  if (data.me) L.marker(data.me, { interactive: false, icon: L.divIcon({ className: '', iconSize: [20, 20], html: '<div class="me"></div>' }) }).addTo(marks);
  data.pins.forEach(function (p, i) {
    var on = i === data.chosen;
    mark([p.lat, p.lon], '<div class="pin' + (on ? ' on' : '') + '"><b>' + (i + 1) + '</b><span dir="auto">' + esc(p.name) + '</span></div>', on ? 20000 : 2000 + (data.pins.length - i) * 1000, marks)
      .on('click', function () { out({ type: 'pin', i: i }); });
  });
  if (data.picked) L.marker(data.picked, { interactive: false, zIndexOffset: 30000, icon: L.divIcon({ className: '', iconSize: [44, 40], iconAnchor: [22, 40], html: '<div class="picked">📍</div>' }) }).addTo(marks);
  drawSpots();
}
function doFit() {
  if (!map) return;
  map.invalidateSize();
  if (!fitTo || !map.getSize().x) return;
  var to = fitTo; fitTo = null;
  if (!to.length) map.setView(data.center, 16, { animate: false });
  else if (to.length === 1) map.setView(to[0], 17, { animate: false });
  else map.fitBounds(L.latLngBounds(to), { paddingTopLeft: [70, 100], paddingBottomRight: [70, 60], maxZoom: 17, animate: false });
}
function start() {
  map = L.map('map', { zoomControl: false });
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: 'OpenFreeMap © OpenMapTiles © OpenStreetMap' }).addTo(map);
  spots = L.layerGroup().addTo(map); marks = L.layerGroup().addTo(map);
  map.on('moveend', send);
  map.on('click', function (e) { out({ type: 'point', lat: e.latlng.lat, lon: e.latlng.wrap().lng }); });
  new ResizeObserver(doFit).observe(document.getElementById('map'));
}
window.handle = function (m) {
  if (typeof m === 'string') { try { m = JSON.parse(m); } catch (e) { return; } }
  if (!m || m.type !== 'render') return;
  if (typeof L === 'undefined') { out({ type: 'failed' }); return; }
  data = m.data;
  if (!map) start();
  if (m.fit) { fitTo = data.pins.map(function (p) { return [p.lat, p.lon]; }); doFit(); }
  if (map.getSize().x && !fitTo) draw();
};
window.addEventListener('message', function (e) { window.handle(e.data); });
</script>
</body></html>`;
