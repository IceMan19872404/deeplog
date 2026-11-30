// Regenerates DeepLog's private map data from Natural Earth (public domain).
//
// Everything this writes is served by DeepLog's own Nginx: the browser never
// asks a map provider for anything, so no coordinate leaves DeepLog (TD-030,
// TD-033, TD-043). Nothing in tools/ ships to the browser.
//
// Outputs (all under frontend/):
//   js/world-map-data.js     world overview, loaded with the Mapa tab: land and
//                            borders at ~0.1°, sea and country label points,
//                            and the index of detail tiles that exist.
//   assets/map/d1/C-R.json   detail level 1 (Natural Earth 1:50m, 0.01°),
//                            30° tiles, fetched only when the view zooms in.
//   assets/map/d2/C-R.json   detail level 2 (Natural Earth 1:10m, ~0.003°),
//                            5° tiles, fetched only at close zoom.
//   assets/map/regions.json  coarse country and sea areas with Spanish names,
//                            for the "where you have dived" summary.
//
// Reproduce:
//   cd tools/map-data
//   npm ci                       # build-time packages, exact versions in package-lock.json
//   sh fetch-sources.sh          # Natural Earth v5.1.2 GeoJSON into tools/map-data/sources/
//   node build.mjs 20261129-4    # the argument is the ?v= of the generated data
//
// Projection: equirectangular. A level with K units per degree stores
// x = round((lon + 180) * K), y = round((90 - lat) * K) as SVG path data with
// relative integer commands; the map scales each level to its own units.
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { clipPolygon, clipPolyline } from "lineclip";

const require = createRequire(import.meta.url);
const topojson = require("topojson-client");
const simplify = require("topojson-simplify");
const polylabel = require("polylabel");

const here = path.dirname(fileURLToPath(import.meta.url));
const frontend = path.resolve(here, "../../frontend");
const sources = path.join(here, "sources");
const version = process.argv[2] || "dev";

const readJson = (file) => JSON.parse(fs.readFileSync(file, "utf8"));
const atlas = (name) => readJson(require.resolve(`world-atlas/${name}.json`));
const natural = (name) => {
  const file = path.join(sources, `${name}.geojson`);
  if (!fs.existsSync(file)) throw new Error(`Falta ${file}: ejecuta antes sh fetch-sources.sh`);
  return readJson(file);
};

// Level settings. `weight` is the Visvalingam triangle area (deg²) below which
// a vertex is dropped; `k` the integer units per degree.
const OVERVIEW = { k: 10, weight: 0.018 };
const LEVELS = [
  { id: "d1", land: "land-50m", countries: "countries-50m", weight: 0.0002, k: 100, size: 30, margin: 0.3, placeRank: 2 },
  { id: "d2", land: "land-10m", countries: "countries-10m", weight: 0.000004, k: 300, size: 10, margin: 0.05, placeRank: 8 }
];
const REGIONS = { k: 20, tolerance: 0.12 };

function simplified(topo, weight) {
  const pre = simplify.presimplify(topo, simplify.planarTriangleArea);
  return simplify.simplify(pre, weight);
}

function polygonsOf(geometry) {
  if (!geometry) return [];
  if (geometry.type === "Polygon") return [geometry.coordinates];
  if (geometry.type === "MultiPolygon") return geometry.coordinates;
  if (geometry.type === "GeometryCollection") return geometry.geometries.flatMap(polygonsOf);
  return [];
}

function linesOf(geometry) {
  if (geometry.type === "LineString") return [geometry.coordinates];
  if (geometry.type === "MultiLineString") return geometry.coordinates;
  return [];
}

// Rings crossing the antimeridian are unwrapped so they stay continuous, and
// a copy shifted by one world width is added so both edges of the map draw them.
function unwrappedCopies(polygon) {
  const unwrapped = polygon.map((ring) => {
    let offset = 0;
    return ring.map(([lon, lat], i) => {
      if (i > 0) {
        const prev = ring[i - 1][0];
        if (lon - prev > 180) offset -= 360;
        else if (prev - lon > 180) offset += 360;
      }
      return [lon + offset, lat];
    });
  });
  const lons = unwrapped.flat().map(([lon]) => lon);
  if (!lons.some((lon) => lon > 180 || lon < -180)) return [unwrapped];
  const shift = lons.some((lon) => lon > 180) ? -360 : 360;
  return [unwrapped, unwrapped.map((ring) => ring.map(([lon, lat]) => [lon + shift, lat]))];
}

function quantize(points, k) {
  const out = [];
  for (const [lon, lat] of points) {
    const p = [Math.round((lon + 180) * k), Math.round((90 - lat) * k)];
    const last = out[out.length - 1];
    if (!last || last[0] !== p[0] || last[1] !== p[1]) out.push(p);
  }
  return out;
}

function pathOf(points, closed) {
  let d = `M${points[0][0]} ${points[0][1]}l`;
  for (let i = 1; i < points.length; i += 1) {
    const dx = points[i][0] - points[i - 1][0];
    const dy = points[i][1] - points[i - 1][1];
    d += `${i > 1 && dx >= 0 ? " " : ""}${dx}${dy >= 0 ? " " : ""}${dy}`;
  }
  return closed ? `${d}z` : d;
}

function encodeRings(rings, k) {
  let d = "";
  for (const ring of rings) {
    const pts = quantize(ring, k);
    if (pts.length >= 3) d += pathOf(pts, true);
  }
  return d;
}

function encodeLines(lines, k) {
  let d = "";
  for (const line of lines) {
    const pts = quantize(line, k);
    if (pts.length >= 2) d += pathOf(pts, false);
  }
  return d;
}

const bboxOf = (points) => {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of points) {
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
  }
  return [minX, minY, maxX, maxY];
};
const overlaps = (a, b) => a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];
const round = (value, digits) => Number(value.toFixed(digits));
const capitalize = (text) => text.charAt(0).toLocaleUpperCase("es") + text.slice(1);

function landRings(topo) {
  const land = topojson.feature(topo, topo.objects.land);
  const geometries = land.features ? land.features.map((f) => f.geometry) : [land.geometry];
  return geometries.flatMap(polygonsOf).flatMap(unwrappedCopies).flat();
}

function borderLines(topo) {
  return linesOf(topojson.mesh(topo, topo.objects.countries, (a, b) => a !== b));
}

// Coastal check for city labels: a city is shown only near the sea, where a
// diver would look for it.
function coastIndex(rings) {
  const cells = new Map();
  for (const ring of rings) {
    for (const [lon, lat] of ring) {
      const key = `${Math.floor(lon * 4)},${Math.floor(lat * 4)}`;
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push([lon, lat]);
    }
  }
  return (lon, lat, maxDegrees) => {
    const cx = Math.floor(lon * 4), cy = Math.floor(lat * 4);
    for (let dx = -1; dx <= 1; dx += 1) for (let dy = -1; dy <= 1; dy += 1) {
      for (const [x, y] of cells.get(`${cx + dx},${cy + dy}`) || []) {
        if (Math.hypot((x - lon) * Math.cos((lat * Math.PI) / 180), y - lat) <= maxDegrees) return true;
      }
    }
    return false;
  };
}

function writeFile(relative, content) {
  const file = path.join(frontend, relative);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
  return Buffer.byteLength(content);
}

// --- Overview, labels and tile index --------------------------------------
const report = [];
const countriesNe = natural("ne_50m_admin_0_countries");
const marine = natural("ne_10m_geography_marine_polys");
const places = natural("ne_10m_populated_places_simple");

const overviewLand = encodeRings(landRings(simplified(atlas("land-50m"), OVERVIEW.weight)), OVERVIEW.k);
const overviewBorders = encodeLines(borderLines(simplified(atlas("countries-110m"), OVERVIEW.weight / 4)), OVERVIEW.k);

// [name, lon, lat, minimum web-map zoom at which Natural Earth labels it]
const countryLabels = countriesNe.features
  .filter((f) => f.properties.NAME_ES && Number.isFinite(f.properties.LABEL_X))
  .map((f) => [f.properties.NAME_ES, round(f.properties.LABEL_X, 1), round(f.properties.LABEL_Y, 1), round(f.properties.MIN_LABEL, 1)])
  .sort((a, b) => a[3] - b[3]);

const planarArea = (ring) => {
  let area = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) area += (ring[j][0] + ring[i][0]) * (ring[j][1] - ring[i][1]);
  return Math.abs(area / 2);
};
const seaLabels = marine.features
  .filter((f) => f.properties.name_es && ["ocean", "sea", "gulf", "bay", "channel", "strait", "sound"].includes(f.properties.featurecla))
  .filter((f) => f.properties.scalerank <= 6)
  .map((f) => {
    const largest = polygonsOf(f.geometry).sort((a, b) => planarArea(b[0]) - planarArea(a[0]))[0];
    const [lon, lat] = polylabel(largest, 0.05);
    return [capitalize(f.properties.name_es.trim().replace(/\.$/, "")), round(lon, 1), round(lat, 1), round(f.properties.min_label, 1), f.properties.featurecla === "ocean" ? 1 : 0];
  })
  .sort((a, b) => a[3] - b[3]);

// --- Detail tiles ------------------------------------------------------------
const tileIndex = {};
for (const level of LEVELS) {
  const land = landRings(simplified(atlas(level.land), level.weight)).map((ring) => ({ ring, box: bboxOf(ring) }));
  const borders = borderLines(simplified(atlas(level.countries), level.weight)).map((line) => ({ line, box: bboxOf(line) }));
  const nearCoast = coastIndex(land.map(({ ring }) => ring));
  const levelPlaces = places.features
    .map((f) => f.properties)
    .filter((p) => p.scalerank <= level.placeRank && nearCoast(p.longitude, p.latitude, 0.15))
    .map((p) => [p.name, round(p.longitude, 3), round(p.latitude, 3), p.scalerank]);
  const keys = [];
  let bytes = 0;
  fs.rmSync(path.join(frontend, "assets/map", level.id), { recursive: true, force: true });
  for (let col = 0; col < 360 / level.size; col += 1) {
    for (let row = 0; row < 180 / level.size; row += 1) {
      const west = -180 + col * level.size;
      const north = 90 - row * level.size;
      const box = [west - level.margin, north - level.size - level.margin, west + level.size + level.margin, north + level.margin];
      const rings = land.filter((r) => overlaps(r.box, box)).map((r) => clipPolygon(r.ring, box)).filter((r) => r.length >= 3);
      const lines = borders.filter((b) => overlaps(b.box, box)).flatMap((b) => clipPolyline(b.line, box));
      const landPath = encodeRings(rings, level.k);
      if (!landPath) continue; // open ocean: the overview already draws nothing there
      const tilePlaces = levelPlaces.filter(([, lon, lat]) => lon >= west && lon < west + level.size && lat <= north && lat > north - level.size);
      const tile = { k: level.k, land: landPath, borders: encodeLines(lines, level.k), places: tilePlaces };
      bytes += writeFile(`assets/map/${level.id}/${col}-${row}.json`, JSON.stringify(tile));
      keys.push(`${col}-${row}`);
    }
  }
  // Bitmap of the tiles that exist, column-major, base64.
  const columns = 360 / level.size, rows = 180 / level.size;
  const bits = new Uint8Array(Math.ceil((columns * rows) / 8));
  for (const key of keys) {
    const [col, row] = key.split("-").map(Number);
    const bit = col * rows + row;
    bits[bit >> 3] |= 1 << (bit & 7);
  }
  tileIndex[level.id] = { size: level.size, k: level.k, bitmap: Buffer.from(bits).toString("base64") };
  report.push(`${level.id}: ${keys.length} teselas, ${(bytes / 1024).toFixed(0)} KB en total`);
}

// --- Regions for the travel summary ---------------------------------------
// Douglas-Peucker on each ring: the summary only asks "which area is this
// point in or next to", so shared borders need not stay topologically exact.
function douglasPeucker(points, tolerance) {
  if (points.length <= 4) return points;
  const keep = new Uint8Array(points.length);
  // A closed ring starts and ends on the same point: anchor it also at the
  // point farthest from the start, or every chord would have zero length.
  let far = 0;
  points.forEach(([x, y], i) => { if (Math.hypot(x - points[0][0], y - points[0][1]) > Math.hypot(points[far][0] - points[0][0], points[far][1] - points[0][1])) far = i; });
  keep[0] = keep[far] = keep[points.length - 1] = 1;
  const stack = [[0, far], [far, points.length - 1]];
  while (stack.length) {
    const [first, last] = stack.pop();
    const [ax, ay] = points[first], [bx, by] = points[last];
    const length = Math.hypot(bx - ax, by - ay) || 1e-12;
    let worst = 0, index = 0;
    for (let i = first + 1; i < last; i += 1) {
      const distance = Math.abs((bx - ax) * (ay - points[i][1]) - (ax - points[i][0]) * (by - ay)) / length;
      if (distance > worst) { worst = distance; index = i; }
    }
    if (worst > tolerance) { keep[index] = 1; stack.push([first, index], [index, last]); }
  }
  const out = points.filter((_p, i) => keep[i]);
  // Tiny islands keep at least a triangle, so nearby dives still find them.
  return out.length >= 4 ? out : [points[0], points[Math.floor(points.length / 3)], points[Math.floor((2 * points.length) / 3)], points[0]];
}

function regionEntries(features, nameOf) {
  return features.map((feature) => {
    const rings = polygonsOf(feature.geometry).flat()
      .map((ring) => quantize(douglasPeucker(ring, REGIONS.tolerance), REGIONS.k))
      .filter((ring) => ring.length >= 2)
      .map((ring) => ring.flatMap(([x, y], i) => (i ? [x - ring[i - 1][0], y - ring[i - 1][1]] : [x, y])));
    return [nameOf(feature.properties), ...rings];
  }).filter((entry) => entry.length > 1);
}
const regions = {
  k: REGIONS.k,
  countries: regionEntries(countriesNe.features.filter((f) => f.properties.NAME_ES), (p) => p.NAME_ES),
  seas: regionEntries(marine.features.filter((f) => f.properties.name_es), (p) => capitalize(p.name_es.trim().replace(/\.$/, "")))
};
const regionsBytes = writeFile("assets/map/regions.json", JSON.stringify(regions));
report.push(`regions.json: ${regions.countries.length} países, ${regions.seas.length} mares, ${(regionsBytes / 1024).toFixed(0)} KB`);

const overviewBytes = writeFile("js/world-map-data.js", `// Generated by tools/map-data/build.mjs from Natural Earth (public domain,
// https://www.naturalearthdata.com/). Do not edit by hand.
// Equirectangular projection: x = (longitude + 180) * ${OVERVIEW.k}, y = (90 - latitude) * ${OVERVIEW.k}.
// Served by DeepLog's own Nginx, like the detail tiles: no coordinate leaves DeepLog.
export const WORLD_SCALE = ${OVERVIEW.k};
export const MAP_DATA_VERSION = ${JSON.stringify(version)};
export const WORLD_LAND_PATH = "${overviewLand}";
export const WORLD_BORDERS_PATH = "${overviewBorders}";
// [name, longitude, latitude, minimum zoom, is ocean]
export const SEA_LABELS = ${JSON.stringify(seaLabels)};
// [name, longitude, latitude, minimum zoom]
export const COUNTRY_LABELS = ${JSON.stringify(countryLabels)};
// Detail tiles that contain land: bit (column * rows + row) of the bitmap, for
// size° tiles counted from 180°W (column) and 90°N (row).
export const DETAIL_TILES = ${JSON.stringify(tileIndex)};
`);
report.unshift(`world-map-data.js: ${(overviewBytes / 1024).toFixed(1)} KB (tierra ${(overviewLand.length / 1024).toFixed(0)} KB, fronteras ${(overviewBorders.length / 1024).toFixed(0)} KB, ${seaLabels.length} mares, ${countryLabels.length} países)`);
console.log(report.join("\n"));
