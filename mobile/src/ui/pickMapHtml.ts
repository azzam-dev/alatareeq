/**
 * خريطة اختيار الوجهة أو البداية: عليها المحلات والمعالم بأسمائها، وتضغط على المحل نفسه. مجانية وبدون مفتاح: MapLibre مع بلاط
 * OpenFreeMap (بيانات OpenStreetMap). الشاشة ترسل `{ type: 'render', data: PickMapData, fit }`، والصفحة ترد:
 * `tap` (نقطة، ومعها `name` لو كان محل)، و`pin` (رقم نتيجة بحث)، و`moved` (وسط الخريطة)، و`failed` (ما اشتغلت).
 */
export interface PickMapData {
  center: [number, number];
  /** موقع السائق */
  me: [number, number] | null;
  /** نتايج البحث */
  pins: { lat: number; lon: number; name: string }[];
  picked: [number, number] | null;
}

export const PICK_MAP_HTML = `<!doctype html>
<html lang="ar"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1">
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/maplibre-gl@4.7.1/dist/maplibre-gl.css">
<script src="https://cdn.jsdelivr.net/npm/maplibre-gl@4.7.1/dist/maplibre-gl.js"></script>
<style>
  html, body, #map { margin: 0; height: 100%; }
  body { font: 13px/1.4 -apple-system, system-ui, "Segoe UI", Tahoma, sans-serif; }
  .pin { display: flex; flex-direction: column; align-items: center; cursor: pointer; }
  .pin b { width: 30px; height: 30px; border-radius: 50%; background: #0F6B4F; border: 3px solid #fff; color: #fff; display: flex;
    align-items: center; justify-content: center; box-shadow: 0 1px 5px rgba(0,0,0,.45); }
  .pin span { max-width: 130px; margin-top: 2px; padding: 1px 6px; border-radius: 8px; background: #fff; color: #1C211F; font-weight: 600;
    direction: rtl; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; box-shadow: 0 1px 3px rgba(0,0,0,.3); }
  .picked { font-size: 36px; line-height: 36px; pointer-events: none; filter: drop-shadow(0 1px 2px rgba(0,0,0,.4)); }
  .me { width: 14px; height: 14px; border-radius: 50%; background: #2F6FD6; border: 3px solid #fff; box-shadow: 0 0 0 2px #2F6FD6; }
</style></head>
<body>
<div id="map"></div>
<script>
var map = null, data = null, fit = false, marks = [], loaded = false;
function out(m) {
  if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(JSON.stringify(m));
  else window.parent.postMessage(m, '*');
}
var NAME = ['coalesce', ['get', 'name:ar'], ['get', 'name:nonlatin'], ['get', 'name']];
// محطات الباص والأبواب والحواجز تزحم الخريطة وما هي وجهة
var SKIP = ['bus', 'gate', 'bollard', 'lift_gate', 'cycle_barrier', 'sally_port', 'swing_gate', 'entrance', 'parking', 'waste_basket', 'toilets'];
function style() {
  (map.getStyle().layers || []).forEach(function (l) {
    if (l['source-layer'] === 'poi') { map.removeLayer(l.id); return; }
    if (l.type === 'symbol' && (l['source-layer'] === 'place' || l['source-layer'] === 'transportation_name') && l.id.indexOf('shield') < 0) {
      map.setLayoutProperty(l.id, 'text-field', NAME);
    }
  });
  map.addLayer({
    id: 'shops', type: 'symbol', source: 'openmaptiles', 'source-layer': 'poi', minzoom: 13.5,
    filter: ['all', ['has', 'name'], ['!', ['in', ['get', 'class'], ['literal', SKIP]]]],
    layout: {
      'icon-image': ['coalesce', ['image', ['get', 'subclass']], ['image', ['get', 'class']], ['image', 'dot']],
      'text-field': NAME, 'text-font': ['Noto Sans Bold'], 'text-size': ['interpolate', ['linear'], ['zoom'], 14, 11, 18, 14],
      'text-anchor': 'top', 'text-offset': [0, 0.7], 'text-max-width': 8, 'text-optional': true, 'icon-padding': 1, 'text-padding': 1,
      'symbol-sort-key': ['get', 'rank'],
    },
    paint: { 'text-color': '#7A3E00', 'text-halo-color': '#fff', 'text-halo-width': 1.6 },
  });
}
function dot() {
  var n = 20, c = document.createElement('canvas'); c.width = c.height = n;
  var g = c.getContext('2d'); g.beginPath(); g.arc(n / 2, n / 2, 6, 0, 7); g.fillStyle = '#C2571A'; g.fill();
  g.lineWidth = 3; g.strokeStyle = '#fff'; g.stroke();
  map.addImage('dot', g.getImageData(0, 0, n, n));
}
function mark(at, cls, html, anchor) {
  var el = document.createElement('div'); el.className = cls; if (html) el.appendChild(html);
  marks.push(new maplibregl.Marker({ element: el, anchor: anchor }).setLngLat([at[1], at[0]]).addTo(map));
  return el;
}
function draw() {
  marks.forEach(function (m) { m.remove(); }); marks = [];
  if (data.me) mark(data.me, 'me', null, 'center');
  data.pins.forEach(function (p, i) {
    var box = document.createDocumentFragment(), b = document.createElement('b'), s = document.createElement('span');
    b.textContent = i + 1; s.textContent = p.name; box.appendChild(b); box.appendChild(s);
    mark([p.lat, p.lon], 'pin', box, 'top').addEventListener('click', function (e) { e.stopPropagation(); out({ type: 'pin', i: i }); });
  });
  if (data.picked) mark(data.picked, 'picked', document.createTextNode('📍'), 'bottom');
  if (!fit) return;
  fit = false;
  if (data.pins.length === 1) map.jumpTo({ center: [data.pins[0].lon, data.pins[0].lat], zoom: 16 });
  else if (data.pins.length) {
    var b = new maplibregl.LngLatBounds();
    data.pins.forEach(function (p) { b.extend([p.lon, p.lat]); });
    map.fitBounds(b, { padding: { top: 90, bottom: 60, left: 50, right: 50 }, maxZoom: 16, animate: false });
  }
}
/** أقرب محل أو حي مكتوب اسمه حول الإصبع */
function nearest(point) {
  var ids = map.getStyle().layers.filter(function (l) { return l.id === 'shops' || l['source-layer'] === 'place'; }).map(function (l) { return l.id; });
  var hit = null, best = 1e9;
  map.queryRenderedFeatures([[point.x - 24, point.y - 30], [point.x + 24, point.y + 18]], { layers: ids }).forEach(function (f) {
    if (f.geometry.type !== 'Point') return;
    var p = f.properties, name = p['name:ar'] || p['name:nonlatin'] || p.name; if (!name) return;
    var at = map.project(f.geometry.coordinates), d = Math.hypot(at.x - point.x, at.y - point.y) + (f.layer.id === 'shops' ? 0 : 60);
    if (d < best) { best = d; hit = { lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0], name: String(name), kind: f.layer.id === 'shops' ? String(p.subclass || p['class'] || '') : 'area' }; }
  });
  return hit;
}
function start() {
  try {
    maplibregl.setRTLTextPlugin('https://cdn.jsdelivr.net/npm/@mapbox/mapbox-gl-rtl-text@0.3.0/dist/mapbox-gl-rtl-text.js', false);
    map = new maplibregl.Map({ container: 'map', style: 'https://tiles.openfreemap.org/styles/liberty', center: [data.center[1], data.center[0]],
      zoom: 15, maxZoom: 19, dragRotate: false, pitchWithRotate: false, touchPitch: false, attributionControl: { compact: true } });
  } catch (e) { out({ type: 'failed' }); return; }
  map.touchZoomRotate.disableRotation();
  var slow = setTimeout(function () { if (!loaded) out({ type: 'failed' }); }, 15000);
  map.on('load', function () { loaded = true; clearTimeout(slow); dot(); style(); draw(); out({ type: 'ready' }); });
  map.on('styleimagemissing', function (e) { if (e.id && e.id !== 'dot' && !map.hasImage(e.id)) map.addImage(e.id, { width: 1, height: 1, data: new Uint8Array(4) }); });
  map.on('moveend', function () { var c = map.getCenter(); out({ type: 'moved', lat: c.lat, lon: c.lng }); });
  map.on('click', function (e) { out(Object.assign({ type: 'tap', lat: e.lngLat.lat, lon: e.lngLat.wrap().lng }, nearest(e.point))); });
}
window.handle = function (m) {
  if (typeof m === 'string') { try { m = JSON.parse(m); } catch (e) { return; } }
  if (!m || m.type !== 'render') return;
  data = m.data; fit = fit || m.fit;
  if (typeof maplibregl === 'undefined') { out({ type: 'failed' }); return; }
  if (!map) start(); else if (loaded) draw();
};
window.addEventListener('message', function (e) { window.handle(e.data); });
</script>
</body></html>`;
