// Surface air consumption (SAC/RMV, litres per minute) of a dive (TD-046).
// Started on the parked branch feature/consumo-aire.
//
//   SAC = (start bar − end bar) × cylinder litres ÷ (minutes × mean ambient bar)
//   mean ambient bar = 1 + mean depth ÷ 10 (salt water) or ÷ 10.3 (fresh water)
//
// The mean depth is the one the diver typed (some computers give it). Without
// it, it is estimated from the same schematic profile drawn on Inicio
// (frontend/js/dive-profile.js): descent ~18 m/min, a bottom phase rising
// slowly, ascent ~9 m/min and a 3-min stop at 5 m below 10 m. Every estimated
// dive uses the same method, so the trend stays comparable, and the result
// says it is an estimate. Water type not recorded counts as salt water.

const DESCENT_RATE = 18;
const ASCENT_RATE = 9;
const STOP_DEPTH = 5;
const STOP_MINUTES = 3;
const METRES_PER_BAR = { salt: 10, fresh: 10.3 };

// Same points as approximateProfile() in frontend/js/dive-profile.js.
function approximateProfile(maxDepth, duration) {
  const depth = Number(maxDepth);
  const minutes = Number(duration);
  if (!(depth > 0) || !(minutes > 0)) return [];
  const withStop = depth > 10;
  const descent = Math.max(1, depth / DESCENT_RATE);
  const ascentToStop = (depth - (withStop ? STOP_DEPTH : 0)) / ASCENT_RATE;
  const finalAscent = withStop ? STOP_DEPTH / ASCENT_RATE : 0;
  const stop = withStop ? STOP_MINUTES : 0;
  const fixed = descent + ascentToStop + stop + finalAscent;
  const scale = fixed > minutes * 0.85 ? (minutes * 0.85) / fixed : 1;
  const bottom = minutes - fixed * scale;
  const points = [[0, 0], [descent * scale, depth]];
  let t = descent * scale;
  points.push([t + bottom * 0.35, depth * 0.93]);
  t += bottom;
  points.push([t, depth * 0.72]);
  if (withStop) {
    t += ascentToStop * scale * 0.72;
    points.push([t, STOP_DEPTH]);
    t += stop * scale;
    points.push([t, STOP_DEPTH]);
  }
  points.push([minutes, 0]);
  return points;
}

// Time-weighted mean depth of the schematic profile (trapezoids).
function approximateAverageDepth(maxDepth, duration) {
  const points = approximateProfile(maxDepth, duration);
  if (points.length < 2) return null;
  let area = 0;
  for (let i = 1; i < points.length; i += 1) {
    const [t0, d0] = points[i - 1];
    const [t1, d1] = points[i];
    area += ((d0 + d1) / 2) * (t1 - t0);
  }
  return area / Number(duration);
}

const round1 = (value) => Math.round(value * 10) / 10;
const present = (value) => value !== null && value !== undefined && value !== "";

/**
 * @returns {null | { litersPerMinute: number, averageDepthMeters: number, averageDepthEstimated: boolean }}
 *   null unless both pressures, the cylinder volume and the duration exist.
 */
function airConsumption({
  startPressureBar, endPressureBar, durationMinutes, maxDepthMeters,
  averageDepthMeters, cylinderVolumeLiters, waterType
}) {
  if (![startPressureBar, endPressureBar, cylinderVolumeLiters, durationMinutes].every(present)) return null;
  const used = Number(startPressureBar) - Number(endPressureBar);
  const minutes = Number(durationMinutes);
  const volume = Number(cylinderVolumeLiters);
  const estimated = !present(averageDepthMeters);
  const depth = estimated ? approximateAverageDepth(maxDepthMeters, minutes) : Number(averageDepthMeters);
  if (!(used > 0) || !(minutes > 0) || !(volume > 0) || depth === null || !(depth >= 0)) return null;
  const ambient = 1 + depth / (METRES_PER_BAR[waterType] || METRES_PER_BAR.salt);
  return {
    litersPerMinute: round1((used * volume) / (minutes * ambient)),
    averageDepthMeters: round1(depth),
    averageDepthEstimated: estimated
  };
}

// The 30 most recent dives are enough for the chart; the average uses all.
const SERIES_LIMIT = 30;

// Consumption over the diver's history. `dives` are oldest first, with the
// fields airConsumption() reads plus id, name and date.
function airConsumptionTrend(dives) {
  const all = dives
    .map((dive) => ({ dive, consumption: airConsumption(dive) }))
    .filter((item) => item.consumption)
    .map(({ dive, consumption }) => ({
      id: dive.id,
      name: dive.name,
      date: dive.date,
      litersPerMinute: consumption.litersPerMinute,
      estimated: consumption.averageDepthEstimated
    }));
  const average = (items) => items.length
    ? round1(items.reduce((sum, item) => sum + item.litersPerMinute, 0) / items.length)
    : null;
  // First and latest dives compared once there are enough to mean something.
  const window = all.length >= 6 ? 3 : all.length >= 4 ? 2 : 0;
  const first = window ? average(all.slice(0, window)) : null;
  const recent = window ? average(all.slice(-window)) : null;
  return {
    sampleSize: all.length,
    estimatedCount: all.filter((item) => item.estimated).length,
    averageLitersPerMinute: average(all),
    latestLitersPerMinute: all.length ? all[all.length - 1].litersPerMinute : null,
    comparison: window ? {
      window,
      firstLitersPerMinute: first,
      recentLitersPerMinute: recent,
      changePercent: Math.round(((recent - first) / first) * 100)
    } : null,
    series: all.slice(-SERIES_LIMIT)
  };
}

module.exports = { approximateAverageDepth, airConsumption, airConsumptionTrend };
