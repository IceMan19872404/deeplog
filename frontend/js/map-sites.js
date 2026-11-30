// Dive sites for the private map (TD-043): dives logged at the same place are
// one site, named from the dives themselves, with the figures the map shows
// (how many dives, the deepest, the latest) and the depth band of its pin.
// Pure functions: no DOM, no network.

// Depth bands of the pins, shallow to deep. The same wording appears in the
// legend, the site card and each pin's accessible name, so colour is never
// the only cue.
export const DEPTH_BANDS = [
  { max: 18, label: "Hasta 18 m" },
  { max: 30, label: "De 18 a 30 m" },
  { max: 40, label: "De 30 a 40 m" },
  { max: Infinity, label: "Más de 40 m" }
];

export function depthBand(meters) {
  const depth = Number(meters);
  if (!Number.isFinite(depth) || depth <= 0) return -1;
  return DEPTH_BANDS.findIndex((band) => depth <= band.max);
}

// Pin size steps by number of dives at the site.
export function sizeStep(count) {
  if (count >= 8) return 3;
  if (count >= 4) return 2;
  if (count >= 2) return 1;
  return 0;
}

const EARTH_RADIUS_KM = 6371;
const toRadians = (degrees) => (degrees * Math.PI) / 180;

export function distanceKm(a, b) {
  const dLat = toRadians(b.latitude - a.latitude);
  const dLon = toRadians(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2
    + Math.cos(toRadians(a.latitude)) * Math.cos(toRadians(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

// Two dives belong to the same site when they are this close. An approximate
// location is rounded to 0.01° before it is stored (up to ~0.8 km away from
// the real spot), so a pair with an approximate point gets that slack on top.
export const SITE_DISTANCE_KM = { exact: 0.5, approximate: 1.6 };

function linkDistance(a, b) {
  return a.precision === "exact" && b.precision === "exact" ? SITE_DISTANCE_KM.exact : SITE_DISTANCE_KM.approximate;
}

// «Cova de la Vaca · Illes Medes» → ["Cova de la Vaca", "Illes Medes"].
export function splitDiveName(name = "") {
  const [place = "", ...rest] = String(name).split(/\s+[·•|]\s+|\s+[–—-]\s+/);
  return [place.trim(), rest.join(" · ").trim()];
}

function mostCommon(values) {
  const counts = new Map();
  values.forEach((value) => counts.set(value, (counts.get(value) || 0) + 1));
  let best = null;
  for (const [value, count] of counts) if (!best || count > best[1]) best = [value, count];
  return best?.[0] ?? "";
}

const same = (values) => values.length > 0 && values.every((value) => value && value.toLocaleLowerCase("es") === values[0].toLocaleLowerCase("es"));

// The site's name, from the usual «Site · Area» dive names: the shared site,
// else the shared area (two spots of the same islands), else the shared dive
// centre, else the most frequent site name. `dives` is newest first.
export function siteName(dives) {
  const parts = dives.map((dive) => splitDiveName(dive.name));
  const places = parts.map(([place]) => place);
  const areas = parts.map(([, area]) => area);
  const centers = dives.map((dive) => dive.diveCenter || "");
  if (same(places)) return places[0];
  if (same(areas)) return areas[0];
  if (same(centers)) return centers[0];
  return mostCommon(places.filter(Boolean)) || "Sitio sin nombre";
}

const byDateDesc = (a, b) => String(b.date).localeCompare(String(a.date)) || b.id - a.id;

function validPoints(dives) {
  return dives
    .map((dive) => ({ ...dive, latitude: Number(dive.latitude), longitude: Number(dive.longitude) }))
    .filter((dive) => Number.isFinite(dive.latitude) && Number.isFinite(dive.longitude)
      && Math.abs(dive.latitude) <= 90 && Math.abs(dive.longitude) <= 180);
}

export function summarizeSite(dives) {
  const sorted = dives.toSorted(byDateDesc);
  const latitude = sorted.reduce((sum, dive) => sum + dive.latitude, 0) / sorted.length;
  const longitude = sorted.reduce((sum, dive) => sum + dive.longitude, 0) / sorted.length;
  const center = { latitude, longitude };
  const deepest = sorted.reduce((best, dive) => (Number(dive.maxDepthMeters) > Number(best.maxDepthMeters ?? -1) ? dive : best), sorted[0]);
  const maxDepth = Number(deepest.maxDepthMeters);
  return {
    id: `s${Math.min(...sorted.map((dive) => dive.id))}`,
    name: siteName(sorted),
    dives: sorted,
    count: sorted.length,
    latitude,
    longitude,
    precision: sorted.every((dive) => dive.precision === "exact") ? "exact" : "approximate",
    latest: sorted[0],
    deepest: Number.isFinite(maxDepth) ? deepest : null,
    maxDepth: Number.isFinite(maxDepth) ? maxDepth : null,
    radiusKm: Math.max(0, ...sorted.map((dive) => distanceKm(center, dive)))
  };
}

// Single-linkage grouping: a dive joins every site it is close enough to.
// Sorting by latitude bounds the comparisons, so hundreds of dives stay cheap.
export function groupSites(dives) {
  const points = validPoints(dives).sort((a, b) => a.latitude - b.latitude);
  const parent = points.map((_p, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const maxLatitudeGap = SITE_DISTANCE_KM.approximate / 111;
  for (let i = 0; i < points.length; i += 1) {
    for (let j = i + 1; j < points.length && points[j].latitude - points[i].latitude <= maxLatitudeGap; j += 1) {
      if (distanceKm(points[i], points[j]) <= linkDistance(points[i], points[j])) parent[find(j)] = find(i);
    }
  }
  const groups = new Map();
  points.forEach((point, i) => {
    const root = find(i);
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root).push(point);
  });
  return [...groups.values()].map(summarizeSite).sort((a, b) => byDateDesc(a.latest, b.latest));
}

// Summary of several sites (a group of pins, or the whole list).
export function summarizeSites(sites) {
  const dives = sites.flatMap((site) => site.dives);
  const summary = summarizeSite(dives);
  return { ...summary, name: sites.length === 1 ? sites[0].name : summary.name, sites };
}

// Link to the logbook filtered around a place (contract `near=<lat>,<lng>,<km>`).
// The radius covers every dive of the site plus the rounding of approximate
// locations, never less than 1 km.
export function nearLink(site) {
  const slack = site.precision === "exact" ? SITE_DISTANCE_KM.exact : SITE_DISTANCE_KM.approximate;
  const km = Math.max(1, Math.ceil((site.radiusKm + slack) * 10) / 10);
  return `#/inmersiones?near=${site.latitude.toFixed(5)},${site.longitude.toFixed(5)},${km}`;
}

// Client-side filters of the Mapa tab. Empty values do not filter.
export function filterDives(dives, { year = "", minDepth = "", maxDepth = "", center = "" } = {}) {
  const min = minDepth === "" ? -Infinity : Number(minDepth);
  const max = maxDepth === "" ? Infinity : Number(maxDepth);
  return dives.filter((dive) => {
    if (year && !String(dive.date).startsWith(`${year}-`)) return false;
    const depth = Number(dive.maxDepthMeters);
    if ((minDepth !== "" || maxDepth !== "") && !(depth >= min && depth <= max)) return false;
    if (center && (dive.diveCenter || "") !== center) return false;
    return true;
  });
}

export function filterChoices(dives) {
  const years = [...new Set(dives.map((dive) => String(dive.date).slice(0, 4)).filter((y) => /^\d{4}$/.test(y)))].sort().reverse();
  const centers = [...new Set(dives.map((dive) => dive.diveCenter).filter(Boolean))].sort((a, b) => a.localeCompare(b, "es"));
  return { years, centers };
}
