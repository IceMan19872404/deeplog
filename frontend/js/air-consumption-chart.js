// Estadísticas: the «Consumo de aire» card (TD-046). The API sends the trend
// (`insights.airConsumption`: average, comparison and the 30 most recent
// dives with a consumption); this module turns it into the headline figure,
// a sentence comparing the first and latest dives, and an SVG chart with one
// point per dive (hollow when the mean depth was estimated) and a 3-dive
// moving average.

import { escapeHtml, formatCalendarDate, formatNumber } from "./format.js?v=20261126-2";

export const MOVING_WINDOW = 3;

// Mean of each value with the ones before it, up to `window` values.
export function movingAverage(values, window = MOVING_WINDOW) {
  return values.map((_value, index) => {
    const slice = values.slice(Math.max(0, index - window + 1), index + 1);
    return Math.round((slice.reduce((sum, value) => sum + value, 0) / slice.length) * 10) / 10;
  });
}

const litres = (value) => `${formatNumber(value)} L/min`;

// «≈ 17,4 L/min» (with ≈ when any dive in the average is an estimate).
export function averageText(trend) {
  if (!trend?.sampleSize) return "—";
  return `${trend.estimatedCount ? "≈ " : ""}${litres(trend.averageLitersPerMinute)}`;
}

export function trendSentence(trend) {
  if (!trend?.sampleSize) {
    return "Anota la presión inicial y final y la capacidad de la botella para ver tu consumo de aire.";
  }
  const sample = trend.sampleSize === 1 ? "1 inmersión" : `${trend.sampleSize} inmersiones`;
  const estimated = trend.estimatedCount
    ? ` En ${trend.estimatedCount === trend.sampleSize ? "todas" : trend.estimatedCount} la profundidad media es estimada.`
    : "";
  if (!trend.comparison) return `Media de ${sample}. Con más registros verás cómo evoluciona.${estimated}`;
  const { window, firstLitersPerMinute: first, recentLitersPerMinute: recent, changePercent } = trend.comparison;
  const change = changePercent === 0
    ? "el mismo consumo"
    : `${formatNumber(Math.abs(changePercent))} % ${changePercent < 0 ? "menos" : "más"}`;
  return `Media de ${sample}. Tus ${window} primeras: ${litres(first)}; tus ${window} últimas: ${litres(recent)} (${change}).${estimated}`;
}

const WIDTH = 600;
const HEIGHT = 170;
const PAD = { top: 12, right: 12, bottom: 12, left: 12 };

function shortDate(date) {
  return formatCalendarDate(date, { month: "short", year: "2-digit" }).replace(".", "");
}

/**
 * The chart markup: an SVG described by its aria-label, plus the value range
 * and the first and last dates as text (the SVG scales with the card).
 */
export function consumptionChartMarkup(series) {
  if (!series?.length) return "";
  const values = series.map((item) => item.litersPerMinute);
  const average = movingAverage(values);
  const low = Math.floor(Math.min(...values) - 1);
  const high = Math.ceil(Math.max(...values) + 1);
  const x = (index) => series.length === 1
    ? WIDTH / 2
    : PAD.left + (index / (series.length - 1)) * (WIDTH - PAD.left - PAD.right);
  const y = (value) => PAD.top + ((high - value) / (high - low)) * (HEIGHT - PAD.top - PAD.bottom);
  const line = average.map((value, index) => `${index ? "L" : "M"}${x(index).toFixed(1)} ${y(value).toFixed(1)}`).join(" ");
  // The SVG stretches to the card (preserveAspectRatio="none"), so points are
  // zero-length round-capped strokes with a non-scaling stroke: they stay
  // round. An estimated dive gets a hole drawn on top.
  const points = series.map((item, index) => {
    const at = `M${x(index).toFixed(1)} ${y(item.litersPerMinute).toFixed(1)}h0`;
    const title = `${item.name} · ${formatCalendarDate(item.date, { day: "numeric", month: "short", year: "numeric" })}: ${item.estimated ? "≈ " : ""}${litres(item.litersPerMinute)}${item.estimated ? " (estimado)" : ""}`;
    return `
      <g><title>${escapeHtml(title)}</title><path class="consumption-point" d="${at}"/>${item.estimated ? `<path class="consumption-point-hole" d="${at}"/>` : ""}</g>`;
  }).join("");
  const latest = series[series.length - 1];
  const label = `Consumo de aire en ${series.length === 1 ? "1 inmersión" : `${series.length} inmersiones`}, de ${shortDate(series[0].date)} a ${shortDate(latest.date)}: entre ${litres(Math.min(...values))} y ${litres(Math.max(...values))}; la más reciente, ${litres(latest.litersPerMinute)}. La línea es la media de cada ${MOVING_WINDOW} inmersiones seguidas.`;
  return `
    <div class="consumption-chart-frame">
      <span class="consumption-axis consumption-axis-high" aria-hidden="true">${escapeHtml(formatNumber(high))}</span>
      <svg class="consumption-chart" viewBox="0 0 ${WIDTH} ${HEIGHT}" preserveAspectRatio="none" role="img" aria-label="${escapeHtml(label)}">
        <line class="consumption-grid" x1="0" x2="${WIDTH}" y1="${HEIGHT - PAD.bottom}" y2="${HEIGHT - PAD.bottom}"/>
        ${series.length > 1 ? `<path class="consumption-trend" d="${line}"/>` : ""}
        ${points}
      </svg>
      <span class="consumption-axis consumption-axis-low" aria-hidden="true">${escapeHtml(formatNumber(low))} L/min</span>
    </div>
    <div class="consumption-dates" aria-hidden="true"><span>${escapeHtml(shortDate(series[0].date))}</span><span>${escapeHtml(shortDate(latest.date))}</span></div>`;
}
