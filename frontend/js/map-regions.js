// "Where you have dived": countries and seas of the diver's sites, worked out
// in the browser from Natural Earth areas (assets/map/regions.json, built by
// tools/map-data/build.mjs). The file comes from DeepLog's own server; no
// coordinate is sent anywhere to name a place (TD-047).

// A dive just off the coast is in no country polygon (the areas are coarse):
// it takes the nearest country within this distance.
const COUNTRY_REACH_KM = 60;
const SEA_REACH_KM = 80;
// Deeper inland than this (a lake, a quarry, a cenote) it is in no sea.
const INLAND_KM = 4;
const KM_PER_DEGREE = 111.2;

// Rings arrive as [x0, y0, dx1, dy1, ...] in 1/k degree units.
function decodeRing(deltas, k) {
  const points = new Float64Array(deltas.length);
  let x = 0, y = 0;
  for (let i = 0; i < deltas.length; i += 2) {
    x += deltas[i];
    y += deltas[i + 1];
    points[i] = x / k - 180;
    points[i + 1] = 90 - y / k;
  }
  return points;
}

function decodeAreas(entries, k) {
  return entries.map(([name, ...encoded]) => {
    const rings = encoded.map((ring) => decodeRing(ring, k));
    let west = Infinity, south = Infinity, east = -Infinity, north = -Infinity, area = 0;
    for (const ring of rings) {
      for (let i = 0; i < ring.length; i += 2) {
        west = Math.min(west, ring[i]); east = Math.max(east, ring[i]);
        south = Math.min(south, ring[i + 1]); north = Math.max(north, ring[i + 1]);
      }
      for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
        area += (ring[j] + ring[i]) * (ring[j + 1] - ring[i + 1]);
      }
    }
    return { name, rings, box: [west, south, east, north], area: Math.abs(area / 2) };
  });
}

export function parseRegions(data) {
  return { countries: decodeAreas(data.countries, data.k), seas: decodeAreas(data.seas, data.k) };
}

function contains(area, lon, lat) {
  let inside = false;
  for (const ring of area.rings) {
    for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
      const xi = ring[i], yi = ring[i + 1], xj = ring[j], yj = ring[j + 1];
      if ((yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
    }
  }
  return inside;
}

// Distance (km) from the point to the area's outline, on a local flat
// approximation: fine at the tens of kilometres this is used for.
function edgeDistanceKm(area, lon, lat) {
  const scaleX = Math.cos((lat * Math.PI) / 180);
  let best = Infinity;
  for (const ring of area.rings) {
    for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
      const ax = (ring[j] - lon) * scaleX, ay = ring[j + 1] - lat;
      const bx = (ring[i] - lon) * scaleX, by = ring[i + 1] - lat;
      const dx = bx - ax, dy = by - ay;
      const t = dx || dy ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy))) : 0;
      best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
    }
  }
  return best * KM_PER_DEGREE;
}

function near(area, lon, lat, km) {
  const margin = km / KM_PER_DEGREE / Math.max(0.2, Math.cos((lat * Math.PI) / 180));
  const [west, south, east, north] = area.box;
  return lon >= west - margin && lon <= east + margin && lat >= south - km / KM_PER_DEGREE && lat <= north + km / KM_PER_DEGREE;
}

function nearest(areas, lon, lat, km) {
  let best = null;
  for (const area of areas) {
    if (!near(area, lon, lat, km)) continue;
    const distance = edgeDistanceKm(area, lon, lat);
    if (distance <= km && (!best || distance < best.distance)) best = { area, distance };
  }
  return best?.area || null;
}

export function placeOf(regions, { latitude: lat, longitude: lon }) {
  const country = regions.countries.find((area) => near(area, lon, lat, 0) && contains(area, lon, lat));
  const inland = country && edgeDistanceKm(country, lon, lat) > INLAND_KM;
  let sea = null;
  if (!inland) {
    // Seas overlap (the Balearic Sea lies inside the Mediterranean): the
    // smallest one that holds the point is the most specific name.
    const holding = regions.seas.filter((area) => near(area, lon, lat, 0) && contains(area, lon, lat));
    sea = holding.sort((a, b) => a.area - b.area)[0] || nearest(regions.seas, lon, lat, SEA_REACH_KM);
  }
  return {
    country: (country || nearest(regions.countries, lon, lat, COUNTRY_REACH_KM))?.name || null,
    sea: sea?.name || null
  };
}

// [{ name, sites, dives }] for countries and seas, most dives first.
export function travelSummary(regions, sites) {
  const tally = (key) => {
    const totals = new Map();
    for (const site of sites) {
      const name = site.place?.[key];
      if (!name) continue;
      const entry = totals.get(name) || { name, sites: 0, dives: 0 };
      entry.sites += 1;
      entry.dives += site.count;
      totals.set(name, entry);
    }
    return [...totals.values()].sort((a, b) => b.dives - a.dives || a.name.localeCompare(b.name, "es"));
  };
  sites.forEach((site) => { site.place ||= placeOf(regions, site); });
  return { countries: tally("country"), seas: tally("sea") };
}
