// Private world map (TD-033, TD-047). Land, borders and place names come from
// Natural Earth files served by DeepLog itself: a world overview bundled with
// this module and detail tiles fetched only when the view zooms in. No tile
// provider, no third-party request: coordinates never leave DeepLog.
//
// The map draws dive *sites* (see map-sites.js). Pins that would overlap on
// screen are grouped; pressing a group zooms into it. The view can be dragged,
// zoomed with the wheel, a pinch, the buttons or the keyboard.
import {
  COUNTRY_LABELS, DETAIL_TILES, MAP_DATA_VERSION, SEA_LABELS,
  WORLD_BORDERS_PATH, WORLD_LAND_PATH, WORLD_SCALE
} from "./world-map-data.js?v=20261130-4";
import { depthBand, sizeStep } from "./map-sites.js?v=20261130-4";
import { easeOutCubic, prefersReducedMotion } from "./motion.js?v=20261121-1";

const SVG_NS = "http://www.w3.org/2000/svg";
const WORLD_WIDTH = 360 * WORLD_SCALE;
const WORLD_HEIGHT = 180 * WORLD_SCALE;
// Closest zoom: ~130 m per pixel. The 1:10m coastline has a vertex every
// 0.5–2 km; closer than this it only shows straight segments.
const MIN_DEGREES_PER_PX = 0.0012;
// Narrowest area a fit shows, so one site still shows its stretch of coast.
const MIN_FIT_DEGREES = 2;
const SITE_DEGREES_PER_PX = 0.003;
const PIN_SIZES = [26, 32, 38, 44];
const GROUP_GAP_PX = 6;
const LEVELS = [
  { id: "d1", maxDegreesPerPx: 0.1 },
  { id: "d2", maxDegreesPerPx: 0.012 }
];
const PAN_STEP = 0.2; // share of the view an arrow key moves it
const ZOOM_STEP = 2;

export function project({ latitude, longitude }) {
  return { x: (longitude + 180) * WORLD_SCALE, y: (90 - latitude) * WORLD_SCALE };
}

export function unproject({ x, y }) {
  return { latitude: 90 - y / WORLD_SCALE, longitude: x / WORLD_SCALE - 180 };
}

const clamp = (value, min, max) => Math.min(Math.max(value, min), max);

// Plain equirectangular maps stretch east-west away from the equator. Once the
// view is regional the map is squashed back by the cosine of its central
// latitude, so coasts keep their real shape; world views stay as they are.
export function verticalFactor(camera, width) {
  const spanDegrees = width / camera.scale / WORLD_SCALE;
  const blend = clamp((90 - spanDegrees) / 60, 0, 1);
  const latitude = clamp(90 - camera.y / WORLD_SCALE, -70, 70);
  return 1 + blend * (1 / Math.cos((latitude * Math.PI) / 180) - 1);
}

export function maxScale() {
  return 1 / (MIN_DEGREES_PER_PX * WORLD_SCALE);
}

// Never zoomed out past the whole width; on tall, narrow screens (phones) a
// bit more, so the world is not a thin strip: ~310° fit on a phone.
function minScale(width, height = 0) {
  return Math.max(width / WORLD_WIDTH, height / (WORLD_HEIGHT * 2.2));
}

// Keeps the camera inside the world: no zooming out past the whole width and
// no panning into empty space (a view taller than the world is centred).
export function clampCamera(camera, width, height) {
  const scale = clamp(camera.scale, minScale(width, height), maxScale());
  const ky = verticalFactor({ ...camera, scale }, width);
  const viewWidth = width / scale;
  const viewHeight = height / (scale * ky);
  const x = viewWidth >= WORLD_WIDTH ? WORLD_WIDTH / 2 : clamp(camera.x, viewWidth / 2, WORLD_WIDTH - viewWidth / 2);
  const y = viewHeight >= WORLD_HEIGHT ? WORLD_HEIGHT / 2 : clamp(camera.y, viewHeight / 2, WORLD_HEIGHT - viewHeight / 2);
  return { x, y, scale };
}

// The visible rectangle in world units, plus the vertical factor.
export function viewOf(camera, width, height) {
  const ky = verticalFactor(camera, width);
  const viewWidth = width / camera.scale;
  const viewHeight = height / (camera.scale * ky);
  return { x: camera.x - viewWidth / 2, y: camera.y - viewHeight / 2, width: viewWidth, height: viewHeight, ky };
}

export function toScreen(point, camera, width, height) {
  const view = viewOf(camera, width, height);
  return { px: (point.x - view.x) * camera.scale, py: (point.y - view.y) * camera.scale * view.ky };
}

export function fromScreen({ px, py }, camera, width, height) {
  const view = viewOf(camera, width, height);
  return { x: view.x + px / camera.scale, y: view.y + py / (camera.scale * view.ky) };
}

// Smallest camera that shows every point with room for the pins around them.
export function fitCamera(points, width, height) {
  if (!points.length) return clampCamera({ x: WORLD_WIDTH / 2, y: WORLD_HEIGHT * 0.45, scale: 0 }, width, height);
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs);
  const minY = Math.min(...ys), maxY = Math.max(...ys);
  const x = (minX + maxX) / 2;
  const y = (minY + maxY) / 2;
  const padX = Math.min(64, width / 5);
  const padY = Math.min(64, height / 5);
  const minSpan = MIN_FIT_DEGREES * WORLD_SCALE;
  let scale = Math.min(
    (width - 2 * padX) / Math.max(maxX - minX, minSpan),
    (height - 2 * padY) / Math.max(maxY - minY, minSpan * (height / width))
  );
  // The vertical factor depends on the zoom: settle it in a few passes.
  for (let pass = 0; pass < 3; pass += 1) {
    const ky = verticalFactor({ x, y, scale }, width);
    scale = Math.min((width - 2 * padX) / Math.max(maxX - minX, minSpan), (height - 2 * padY) / (Math.max(maxY - minY, minSpan * (height / width)) * ky));
  }
  return clampCamera({ x, y, scale }, width, height);
}

// Greedy screen-space grouping of sites whose pins would touch. Deterministic
// and fast enough for a personal logbook (hundreds of sites).
export function clusterSites(sites, camera, width, height) {
  const clusters = [];
  for (const site of sites) {
    const { px, py } = toScreen(site.point, camera, width, height);
    const radius = PIN_SIZES[sizeStep(site.count)] / 2;
    const near = clusters.find((c) => Math.hypot(c.px - px, c.py - py) < c.radius + radius + GROUP_GAP_PX);
    if (near) {
      near.sites.push(site);
      const n = near.sites.length;
      near.px = (near.px * (n - 1) + px) / n;
      near.py = (near.py * (n - 1) + py) / n;
      near.radius = Math.max(near.radius, radius) + 2;
    } else {
      clusters.push({ px, py, radius, sites: [site] });
    }
  }
  return clusters;
}

// Detail tile bookkeeping --------------------------------------------------
const bitmaps = {};
function tileExists(level, col, row) {
  const { size, bitmap } = DETAIL_TILES[level];
  bitmaps[level] ||= Uint8Array.from(atob(bitmap), (char) => char.charCodeAt(0));
  const bit = col * (180 / size) + row;
  return Boolean(bitmaps[level][bit >> 3] & (1 << (bit & 7)));
}

export function tilesForView(level, view) {
  const { size } = DETAIL_TILES[level];
  const unit = size * WORLD_SCALE;
  const keys = [];
  const colMin = Math.max(0, Math.floor(view.x / unit));
  const colMax = Math.min(360 / size - 1, Math.floor((view.x + view.width) / unit));
  const rowMin = Math.max(0, Math.floor(view.y / unit));
  const rowMax = Math.min(180 / size - 1, Math.floor((view.y + view.height) / unit));
  for (let col = colMin; col <= colMax; col += 1) {
    for (let row = rowMin; row <= rowMax; row += 1) if (tileExists(level, col, row)) keys.push(`${col}-${row}`);
  }
  return keys;
}

export function levelFor(camera) {
  const degreesPerPx = 1 / (camera.scale * WORLD_SCALE);
  return LEVELS.filter((level) => degreesPerPx <= level.maxDegreesPerPx).map((level) => level.id);
}

const tileCache = new Map(); // "d1/3-2" -> Promise<tile | null>

function loadTile(level, key) {
  const id = `${level}/${key}`;
  if (!tileCache.has(id)) {
    const url = new URL(`../assets/map/${id}.json?v=${MAP_DATA_VERSION}`, import.meta.url);
    tileCache.set(id, fetch(url).then((response) => (response.ok ? response.json() : null)).catch(() => {
      tileCache.delete(id); // offline or failed: try again on the next view
      return null;
    }));
  }
  return tileCache.get(id);
}

// Scale bar: a round distance (1, 2 or 5 × 10ⁿ km) at most `maxPx` long.
export function scaleBar(camera, width, maxPx = 110) {
  const latitude = 90 - camera.y / WORLD_SCALE;
  const kmPerPx = (111.32 * Math.cos((latitude * Math.PI) / 180)) / (camera.scale * WORLD_SCALE);
  const target = kmPerPx * maxPx;
  const power = 10 ** Math.floor(Math.log10(target));
  const km = [5, 2, 1].map((step) => step * power).find((value) => value <= target) || power;
  return { km, px: km / kmPerPx, label: km >= 1 ? `${km.toLocaleString("es-ES")} km` : `${Math.round(km * 1000)} m` };
}

// Equivalent web-map zoom, to compare with Natural Earth's label thresholds.
function webZoom(camera) {
  const degreesPerPx = 1 / (camera.scale * WORLD_SCALE);
  return Math.log2(360 / (256 * degreesPerPx));
}

function svgElement(name, attributes = {}) {
  const node = document.createElementNS(SVG_NS, name);
  Object.entries(attributes).forEach(([key, value]) => node.setAttribute(key, value));
  return node;
}

function rectPath({ x, y, width, height }) {
  return `M${x} ${y}h${width}v${height}h${-width}z`;
}

function tileRect(level, key) {
  const { size } = DETAIL_TILES[level];
  const [col, row] = key.split("-").map(Number);
  const unit = size * WORLD_SCALE;
  return { x: col * unit, y: row * unit, width: unit, height: unit };
}

const inside = (inner, outer) => inner.x >= outer.x && inner.y >= outer.y
  && inner.x + inner.width <= outer.x + outer.width && inner.y + inner.height <= outer.y + outer.height;

let instances = 0;

// `mode`: "sites" (the Mapa tab) or "pick" (choose a point for a dive).
export function createDiveMap(container, {
  mode = "sites",
  label = "Mapa de tus inmersiones",
  onSiteSelect = () => {},
  onGroupSelect = () => {},
  onPick = () => {},
  onViewChange = () => {},
  announce = () => {}
} = {}) {
  const uid = `map${(instances += 1)}`;
  let sites = [];
  let camera = null;
  let selectedId = null;
  let picked = null;
  let frame = 0;
  let animation = 0;
  let size = { width: 0, height: 0 };
  const drawnTiles = new Map(); // "d1/3-2" -> <g>
  let tileTimer = 0;

  container.classList.add("dive-map-ready");
  container.replaceChildren();

  const surface = document.createElement("div");
  surface.className = "map-surface";
  surface.tabIndex = 0;
  surface.setAttribute("role", "application");
  surface.setAttribute("aria-roledescription", "mapa");
  surface.setAttribute("aria-label", label);
  const help = document.createElement("p");
  help.id = `${uid}-help`;
  help.className = "visually-hidden";
  help.textContent = mode === "pick"
    ? "Flechas para mover, más y menos para acercar o alejar, Intro para elegir el centro del mapa."
    : "Flechas para mover, más y menos para acercar o alejar. La lista de sitios recoge las mismas inmersiones.";
  surface.setAttribute("aria-describedby", help.id);

  const svg = svgElement("svg", { class: "map-canvas", preserveAspectRatio: "none", "aria-hidden": "true", focusable: "false" });
  const defs = svgElement("defs");
  const baseClip = svgElement("clipPath", { id: `${uid}-base`, clipPathUnits: "userSpaceOnUse" });
  const baseClipPath = svgElement("path", { "clip-rule": "evenodd", d: rectPath({ x: 0, y: 0, width: WORLD_WIDTH, height: WORLD_HEIGHT }) });
  baseClip.append(baseClipPath);
  defs.append(baseClip);
  const graticule = [];
  for (let lon = -150; lon <= 150; lon += 30) graticule.push(`M${(lon + 180) * WORLD_SCALE} 0V${WORLD_HEIGHT}`);
  for (let lat = -60; lat <= 60; lat += 30) graticule.push(`M0 ${(90 - lat) * WORLD_SCALE}H${WORLD_WIDTH}`);
  const base = svgElement("g", { "clip-path": `url(#${uid}-base)` });
  base.append(
    svgElement("path", { class: "map-land", "fill-rule": "evenodd", d: WORLD_LAND_PATH }),
    svgElement("path", { class: "map-border", d: WORLD_BORDERS_PATH })
  );
  const detail = { d1: svgElement("g", { class: "map-detail" }), d2: svgElement("g", { class: "map-detail" }) };
  svg.append(defs, svgElement("path", { class: "map-graticule", d: graticule.join("") }), base, detail.d1, detail.d2);

  const labels = document.createElement("div");
  labels.className = "map-labels";
  labels.setAttribute("aria-hidden", "true");
  const markers = document.createElement("div");
  markers.className = "map-markers";
  const crosshair = document.createElement("div");
  crosshair.className = "map-crosshair";
  crosshair.setAttribute("aria-hidden", "true");
  const pickMarker = document.createElement("div");
  pickMarker.className = "map-picked";
  pickMarker.setAttribute("aria-hidden", "true");
  pickMarker.hidden = true;
  surface.append(svg, labels, markers, pickMarker, crosshair);

  const controls = document.createElement("div");
  controls.className = "map-controls";
  controls.setAttribute("role", "toolbar");
  controls.setAttribute("aria-label", "Controles del mapa");
  controls.setAttribute("aria-orientation", "vertical");
  controls.setAttribute("focusgroup", "toolbar wrap block");
  const control = (text, name, action) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "map-control";
    button.textContent = text;
    button.setAttribute("aria-label", name);
    button.title = name;
    button.addEventListener("click", action);
    controls.append(button);
    return button;
  };
  const zoomIn = control("+", "Acercar", () => zoomBy(ZOOM_STEP));
  const zoomOut = control("−", "Alejar", () => zoomBy(1 / ZOOM_STEP));
  control("⤢", "Ver todo", () => fitAll());
  installToolbarFallback(controls);

  const scale = document.createElement("div");
  scale.className = "map-scale";
  scale.setAttribute("aria-hidden", "true");
  const scaleLine = document.createElement("span");
  const scaleText = document.createElement("span");
  scale.append(scaleLine, scaleText);

  container.append(surface, help, controls, scale);

  function measure() {
    size = { width: container.clientWidth || 720, height: container.clientHeight || 360 };
  }

  function schedule() {
    if (!frame) frame = requestAnimationFrame(render);
  }

  function setCamera(next, { animate = false } = {}) {
    measure();
    const target = clampCamera(next, size.width, size.height);
    cancelAnimationFrame(animation);
    if (!animate || !camera || prefersReducedMotion()) {
      camera = target;
      schedule();
      return;
    }
    const from = camera;
    const began = performance.now();
    const step = (now) => {
      const t = easeOutCubic(Math.min(1, (now - began) / 320));
      // Zoom in log space so the motion feels even.
      camera = {
        x: from.x + (target.x - from.x) * t,
        y: from.y + (target.y - from.y) * t,
        scale: Math.exp(Math.log(from.scale) + (Math.log(target.scale) - Math.log(from.scale)) * t)
      };
      render();
      if (t < 1) animation = requestAnimationFrame(step);
    };
    animation = requestAnimationFrame(step);
  }

  function zoomBy(factor, anchor) {
    if (!camera) return;
    measure();
    const at = anchor || { px: size.width / 2, py: size.height / 2 };
    const before = fromScreen(at, camera, size.width, size.height);
    const scaled = clampCamera({ ...camera, scale: camera.scale * factor }, size.width, size.height);
    // Keep the point under the cursor (or the centre) where it was.
    const after = fromScreen(at, { ...camera, scale: scaled.scale }, size.width, size.height);
    setCamera({ x: camera.x + before.x - after.x, y: camera.y + before.y - after.y, scale: scaled.scale }, { animate: !anchor });
    announceZoom();
  }

  function panBy(dxPx, dyPx) {
    if (!camera) return;
    const ky = verticalFactor(camera, size.width);
    setCamera({ ...camera, x: camera.x - dxPx / camera.scale, y: camera.y - dyPx / (camera.scale * ky) });
  }

  let announceTimer = 0;
  function announceZoom() {
    clearTimeout(announceTimer);
    announceTimer = setTimeout(() => {
      if (!camera) return;
      const widthKm = scaleBar(camera, size.width).km * (size.width / scaleBar(camera, size.width).px);
      const rounded = widthKm >= 100 ? Math.round(widthKm / 10) * 10 : Math.round(widthKm);
      announce(`Vista de unos ${rounded.toLocaleString("es-ES")} km de ancho.`);
    }, 400);
  }

  function fitAll() {
    measure();
    setCamera(fitCamera(sites.map((site) => site.point), size.width, size.height), { animate: true });
    announce(sites.length ? "Vista de todos los sitios." : "Vista del mundo.");
  }

  // Rendering ----------------------------------------------------------------
  function render() {
    frame = 0;
    if (!camera) return;
    for (const layer of movingLayers) layer.style.transform = "";
    measure();
    camera = clampCamera(camera, size.width, size.height);
    const view = viewOf(camera, size.width, size.height);
    svg.setAttribute("viewBox", `${view.x} ${view.y} ${view.width} ${view.height}`);
    renderDetail(view);
    const pins = renderMarkers();
    renderLabels(view, pins);
    renderScale();
    zoomIn.setAttribute("aria-disabled", String(camera.scale >= maxScale() * 0.999));
    zoomOut.setAttribute("aria-disabled", String(camera.scale <= minScale(size.width, size.height) * 1.001));
    if (picked) {
      const { px, py } = toScreen(project(picked), camera, size.width, size.height);
      pickMarker.hidden = false;
      pickMarker.style.translate = `${px}px ${py}px`;
    } else {
      pickMarker.hidden = true;
    }
    onViewChange(camera);
  }

  function renderDetail(view) {
    const active = levelFor(camera);
    const wanted = new Map();
    for (const level of active) for (const key of tilesForView(level, view)) wanted.set(`${level}/${key}`, { level, key });
    // Fetch missing tiles once the view settles, not for every frame of a
    // drag or a zoom animation passing over other places.
    const missing = [...wanted].filter(([id]) => !drawnTiles.has(id));
    clearTimeout(tileTimer);
    if (missing.length) {
      tileTimer = setTimeout(() => {
        for (const [id, { level, key }] of missing) {
          loadTile(level, key).then((tile) => {
            if (!tile || drawnTiles.has(id)) return;
            drawnTiles.set(id, drawTile(level, key, tile));
            schedule();
          });
        }
      }, 180);
    }
    // Show the loaded tiles of the active levels; a finer tile hides what is
    // under it, a tile not loaded yet leaves the coarser drawing visible.
    const shown = [...drawnTiles].filter(([id]) => wanted.has(id));
    for (const [id, node] of drawnTiles) {
      const visible = wanted.has(id);
      if (visible && !node.isConnected) detail[id.slice(0, 2)].append(node);
      if (!visible && node.isConnected) node.remove();
    }
    const rects = shown.map(([id]) => ({ level: id.slice(0, 2), rect: tileRect(id.slice(0, 2), id.slice(3)) }));
    const d1 = rects.filter((r) => r.level === "d1");
    const d2 = rects.filter((r) => r.level === "d2");
    const baseHoles = [...d1, ...d2.filter((r) => !d1.some((o) => inside(r.rect, o.rect)))];
    baseClipPath.setAttribute("d", rectPath({ x: 0, y: 0, width: WORLD_WIDTH, height: WORLD_HEIGHT }) + baseHoles.map((r) => rectPath(r.rect)).join(""));
    for (const [id, node] of shown) {
      if (!id.startsWith("d1/")) continue;
      const rect = tileRect("d1", id.slice(3));
      const holes = d2.filter((r) => inside(r.rect, rect)).map((r) => rectPath(r.rect)).join("");
      node.querySelector("clipPath path").setAttribute("d", rectPath(rect) + holes);
    }
  }

  function drawTile(level, key, tile) {
    const id = `${uid}-${level}-${key}`;
    const clip = svgElement("clipPath", { id, clipPathUnits: "userSpaceOnUse" });
    clip.append(svgElement("path", { "clip-rule": "evenodd", d: rectPath(tileRect(level, key)) }));
    const group = svgElement("g", { "clip-path": `url(#${id})` });
    const scaled = svgElement("g", { transform: `scale(${WORLD_SCALE / tile.k})` });
    scaled.append(svgElement("path", { class: "map-land", "fill-rule": "evenodd", d: tile.land }));
    if (tile.borders) scaled.append(svgElement("path", { class: "map-border", d: tile.borders }));
    group.append(clip, scaled);
    group.places = tile.places || [];
    return group;
  }

  function renderLabels(view, pins) {
    const zoom = webZoom(camera);
    const candidates = [];
    const add = (text, longitude, latitude, kind, priority) => {
      const { px, py } = toScreen(project({ latitude, longitude }), camera, size.width, size.height);
      if (px < -40 || py < -10 || px > size.width + 40 || py > size.height + 10) return;
      candidates.push({ text, px, py, kind, priority });
    };
    for (const [name, lon, lat, minZoom, ocean] of SEA_LABELS) {
      if (minZoom <= zoom + 1.2 && (ocean || zoom < minZoom + 6)) add(name, lon, lat, ocean ? "ocean" : "sea", minZoom);
    }
    for (const [name, lon, lat, minZoom] of COUNTRY_LABELS) if (minZoom <= zoom + 1.5) add(name, lon, lat, "country", minZoom + 0.5);
    const placeRank = zoom >= 8 ? 10 : zoom >= 6.5 ? 6 : zoom >= 5 ? 3 : -1;
    for (const node of detail.d1.children) for (const [name, lon, lat, rank] of node.places || []) if (rank <= placeRank) add(name, lon, lat, "place", 3 + rank);
    for (const node of detail.d2.children) for (const [name, lon, lat, rank] of node.places || []) if (rank <= placeRank) add(name, lon, lat, "place", 3 + rank);

    // Greedy placement in priority order; a label that would overlap another
    // (or a pin) is left out at this zoom.
    const taken = pins.map(({ px, py, radius }) => ({ left: px - radius, right: px + radius, top: py - radius, bottom: py + radius }));
    const placed = [];
    const seen = new Set();
    for (const label of candidates.sort((a, b) => a.priority - b.priority)) {
      const key = `${label.kind}:${label.text}`;
      if (label.kind === "place" && seen.has(key)) continue;
      const width = label.text.length * (label.kind === "place" ? 6.4 : 7) + 8;
      const box = { left: label.px - width / 2, right: label.px + width / 2, top: label.py - 9, bottom: label.py + 9 };
      if (box.left < 2 || box.right > size.width - 2 || box.top < 2 || box.bottom > size.height - 2) continue;
      if (taken.some((t) => t.left < box.right && t.right > box.left && t.top < box.bottom && t.bottom > box.top)) continue;
      taken.push(box);
      placed.push(label);
      seen.add(key);
      if (placed.length >= 40) break;
    }
    const nodes = placed.map((label) => {
      const node = document.createElement("span");
      node.className = `map-label is-${label.kind}`;
      node.textContent = label.text;
      node.style.translate = `${label.px}px ${label.py}px`;
      return node;
    });
    labels.replaceChildren(...nodes);
  }

  const markerNodes = new Map(); // cluster key -> button
  function renderMarkers() {
    const clusters = clusterSites(sites, camera, size.width, size.height);
    const keep = new Set();
    for (const cluster of clusters) {
      if (cluster.px < -30 || cluster.py < -30 || cluster.px > size.width + 30 || cluster.py > size.height + 30) continue;
      const key = cluster.sites.map((site) => site.id).join(",");
      keep.add(key);
      let button = markerNodes.get(key);
      if (!button) {
        button = markerButton(cluster);
        markerNodes.set(key, button);
        markers.append(button);
      }
      button.style.translate = `${cluster.px}px ${cluster.py}px`;
      const selected = cluster.sites.some((site) => site.id === selectedId);
      button.classList.toggle("is-selected", selected);
      if (selected) button.setAttribute("aria-current", "true"); else button.removeAttribute("aria-current");
    }
    for (const [key, button] of markerNodes) {
      if (keep.has(key)) continue;
      button.remove();
      markerNodes.delete(key);
    }
    return clusters;
  }

  function markerButton(cluster) {
    const button = document.createElement("button");
    button.type = "button";
    const count = cluster.sites.reduce((sum, site) => sum + site.count, 0);
    const deepest = Math.max(...cluster.sites.map((site) => site.maxDepth ?? -1));
    const band = depthBand(deepest);
    button.dataset.band = String(band);
    button.dataset.size = String(sizeStep(count));
    button.textContent = String(count);
    if (cluster.sites.length === 1) {
      const [site] = cluster.sites;
      button.className = "map-pin";
      button.dataset.siteId = site.id;
      button.setAttribute("aria-label", mode === "pick" ? `Usar la ubicación de ${site.name}` : site.description);
      button.addEventListener("click", () => {
        if (mode === "pick") pick(site.point, `Ubicación de ${site.name}`);
        else onSiteSelect(site, { source: "map" });
      });
    } else {
      button.className = "map-pin is-group";
      button.setAttribute("aria-label", `${cluster.sites.length} sitios cercanos, ${count} inmersiones. Pulsa para acercar.`);
      button.addEventListener("click", () => {
        const target = fitCamera(cluster.sites.map((site) => site.point), size.width, size.height);
        const canZoom = target.scale > camera.scale * 1.25;
        if (canZoom) setCamera(target, { animate: true });
        if (mode !== "pick") onGroupSelect(cluster.sites, { zoomed: canZoom });
        announce(canZoom ? `Acercando a ${cluster.sites.length} sitios.` : `${cluster.sites.length} sitios demasiado juntos para separarlos.`);
      });
    }
    button.title = button.getAttribute("aria-label");
    return button;
  }

  function renderScale() {
    const bar = scaleBar(camera, size.width);
    scaleLine.style.width = `${bar.px}px`;
    scaleText.textContent = bar.label;
  }

  // Picking ----------------------------------------------------------------
  function pick(point, text) {
    picked = unproject(point);
    schedule();
    onPick(picked);
    announce(`${text || "Punto elegido"}: ${picked.latitude.toFixed(5)}, ${picked.longitude.toFixed(5)}.`);
  }

  // Input: drag, pinch, wheel, keyboard -------------------------------------
  const pointers = new Map();
  const movingLayers = [svg, labels, markers, pickMarker];
  const dragOffset = { px: 0, py: 0 };
  let dragTimer = 0;
  function commitDrag() {
    clearTimeout(dragTimer);
    if (!dragOffset.px && !dragOffset.py) return;
    const { px, py } = dragOffset;
    dragOffset.px = dragOffset.py = 0;
    panBy(px, py);
    // Remove the transform in the same frame as the redraw, so nothing jumps.
    cancelAnimationFrame(frame);
    frame = 0;
    render();
  }
  let gesture = null;
  let suppressClick = false;

  surface.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 && event.pointerType === "mouse") return;
    pointers.set(event.pointerId, { px: event.clientX, py: event.clientY });
    gesture = { moved: false, start: { x: event.clientX, y: event.clientY }, distance: pinchDistance(), last: midpoint() };
    suppressClick = false;
  });
  surface.addEventListener("pointermove", (event) => {
    if (!pointers.has(event.pointerId) || !gesture) return;
    pointers.set(event.pointerId, { px: event.clientX, py: event.clientY });
    const mid = midpoint();
    if (!gesture.moved && Math.hypot(event.clientX - gesture.start.x, event.clientY - gesture.start.y) > 5) {
      gesture.moved = true;
      surface.setPointerCapture?.(event.pointerId);
      surface.classList.add("is-dragging");
    }
    if (!gesture.moved) return;
    cancelAnimationFrame(animation);
    if (pointers.size === 1) {
      // One-finger or mouse drag: slide the drawn layers with a transform
      // (cheap) and redraw once when the drag ends or pauses.
      dragOffset.px += mid.px - gesture.last.px;
      dragOffset.py += mid.py - gesture.last.py;
      const shift = `translate(${dragOffset.px}px, ${dragOffset.py}px)`;
      for (const layer of movingLayers) layer.style.transform = shift;
      clearTimeout(dragTimer);
      dragTimer = setTimeout(commitDrag, 250);
      gesture.last = mid;
      return;
    }
    commitDrag();
    if (pointers.size === 2) {
      const distance = pinchDistance();
      if (gesture.distance) {
        const rect = surface.getBoundingClientRect();
        zoomBy(distance / gesture.distance, { px: mid.px - rect.left, py: mid.py - rect.top });
      }
      gesture.distance = distance;
    }
    gesture.last = mid;
  });
  const endPointer = (event) => {
    pointers.delete(event.pointerId);
    commitDrag();
    if (gesture?.moved) suppressClick = true;
    if (!pointers.size) {
      surface.classList.remove("is-dragging");
      gesture = null;
    } else {
      gesture.distance = pinchDistance();
      gesture.last = midpoint();
    }
  };
  surface.addEventListener("pointerup", endPointer);
  surface.addEventListener("pointercancel", endPointer);
  function midpoint() {
    const list = [...pointers.values()];
    return { px: list.reduce((s, p) => s + p.px, 0) / list.length, py: list.reduce((s, p) => s + p.py, 0) / list.length };
  }
  function pinchDistance() {
    if (pointers.size !== 2) return 0;
    const [a, b] = [...pointers.values()];
    return Math.hypot(a.px - b.px, a.py - b.py);
  }

  // A drag that ends on a pin must not also press it.
  surface.addEventListener("click", (event) => {
    if (suppressClick) {
      suppressClick = false;
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (mode === "pick" && !event.target.closest("button")) {
      const rect = surface.getBoundingClientRect();
      pick(fromScreen({ px: event.clientX - rect.left, py: event.clientY - rect.top }, camera, size.width, size.height));
    }
  }, true);

  surface.addEventListener("dblclick", (event) => {
    if (event.target.closest("button") || mode === "pick") return;
    const rect = surface.getBoundingClientRect();
    zoomBy(ZOOM_STEP, { px: event.clientX - rect.left, py: event.clientY - rect.top });
  });

  surface.addEventListener("wheel", (event) => {
    if (!camera) return;
    event.preventDefault();
    const rect = surface.getBoundingClientRect();
    const delta = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY;
    zoomBy(Math.exp(-delta * 0.0022), { px: event.clientX - rect.left, py: event.clientY - rect.top });
  }, { passive: false });

  surface.addEventListener("keydown", (event) => {
    if (event.target !== surface || event.altKey || event.ctrlKey || event.metaKey) return;
    const moves = { ArrowLeft: [1, 0], ArrowRight: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
    if (moves[event.key]) {
      const [dx, dy] = moves[event.key];
      panBy(dx * size.width * PAN_STEP, dy * size.height * PAN_STEP);
    } else if (event.key === "+" || event.key === "=") {
      zoomBy(ZOOM_STEP);
    } else if (event.key === "-" || event.key === "_") {
      zoomBy(1 / ZOOM_STEP);
    } else if (event.key === "0" || event.key === "Home") {
      fitAll();
    } else if (mode === "pick" && (event.key === "Enter" || event.key === " ")) {
      pick({ x: camera.x, y: camera.y }, "Centro del mapa elegido");
    } else {
      return;
    }
    event.preventDefault();
  });

  if ("ResizeObserver" in window) new ResizeObserver(() => { if (camera) schedule(); }).observe(container);

  return {
    // `sites` from map-sites.js; each gets a projected `point` and an
    // accessible `description` from the caller.
    setSites(next, { fit = true } = {}) {
      sites = next.map((site) => ({ ...site, point: project(site) }));
      markerNodes.forEach((button) => button.remove());
      markerNodes.clear();
      if (selectedId && !sites.some((site) => site.id === selectedId)) selectedId = null;
      measure();
      if (fit || !camera) camera = fitCamera(sites.map((site) => site.point), size.width, size.height);
      schedule();
    },
    // `offsetPx`: how far right of the centre the site should sit, to stay
    // clear of a card drawn over the left of the map.
    select(id, { focusView = false, offsetPx = 0 } = {}) {
      selectedId = id;
      const site = sites.find((s) => s.id === id);
      if (site && focusView) {
        measure();
        // Zoom in to the site's stretch of coast (~330 m per pixel, the same on
        // a phone and a desktop so nearby sites separate), never out.
        const scaleTo = Math.min(maxScale(), Math.max(camera.scale, 1 / (SITE_DEGREES_PER_PX * WORLD_SCALE)));
        setCamera({ x: site.point.x - offsetPx / scaleTo, y: site.point.y, scale: scaleTo }, { animate: true });
      } else {
        schedule();
      }
    },
    focusPin(id) {
      markers.querySelector(`[data-site-id="${CSS.escape(id)}"]`)?.focus();
    },
    showPoint(point, { zoom = true } = {}) {
      picked = point;
      measure();
      const target = project(point);
      setCamera({ x: target.x, y: target.y, scale: zoom ? Math.max(camera?.scale || 0, maxScale() / 12) : camera.scale });
    },
    clearPick() {
      picked = null;
      schedule();
    },
    fitAll,
    zoomBy,
    focus() { surface.focus(); },
    get camera() { return camera; }
  };
}

// Roving tab stop for the zoom toolbar where native `focusgroup` is missing.
function installToolbarFallback(bar) {
  if ("focusGroup" in HTMLElement.prototype) return;
  const items = () => [...bar.querySelectorAll("button")];
  items().forEach((button, i) => { button.tabIndex = i ? -1 : 0; });
  bar.addEventListener("focusin", ({ target }) => {
    if (items().includes(target)) items().forEach((button) => { button.tabIndex = button === target ? 0 : -1; });
  });
  bar.addEventListener("keydown", (event) => {
    const list = items();
    const index = list.indexOf(document.activeElement);
    if (index < 0) return;
    const next = { ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: list.length - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    list[(next + list.length) % list.length].focus();
  });
}
