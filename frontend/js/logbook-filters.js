// The logbook's search and filters as data (TD-045). They live in the address
// (#/inmersiones?q=…&from=…), so Back/Forward, reloads and bookmarks keep
// them, and other views can link to a filtered logbook. The contract:
//   q            text (name, centre, buddies, notes; accents ignored)
//   from, to     YYYY-MM-DD
//   minDepth, maxDepth        metres
//   minDuration, maxDuration  minutes
//   center       exact centre   buddy  exact buddy name
//   photos=1     reflection=1
//   near=<lat>,<lng>,<km>
//   sort         date-desc (default), date-asc, depth-desc, duration-desc
//   page         1-based
// Anything malformed in the address is dropped, never sent to the API.

import { formatNumber } from "./format.js?v=20261126-2";
import { formatDate } from "./text.js?v=20261126-2";

export const LOGBOOK_ROUTE = "#/inmersiones";
export const DEFAULT_SORT = "date-desc";
export const SORTS = [
  { value: "date-desc", label: "Más recientes" },
  { value: "date-asc", label: "Más antiguas" },
  { value: "depth-desc", label: "Más profundas" },
  { value: "duration-desc", label: "Más largas" }
];

// Address order of the parameters.
const KEYS = ["q", "from", "to", "minDepth", "maxDepth", "minDuration", "maxDuration",
  "center", "buddy", "photos", "reflection", "near", "sort", "page"];

const MAX_DEPTH = 150;
const MAX_DURATION = 300;

function isCalendarDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function numberIn(value, min, max, { integer = false } = {}) {
  if (value === null || value.trim() === "") return undefined;
  const number = Number(value);
  if (!Number.isFinite(number) || number < min || number > max) return undefined;
  if (integer && !Number.isInteger(number)) return undefined;
  return number;
}

function text(value, max) {
  const trimmed = (value ?? "").trim().replace(/\s+/g, " ");
  return trimmed ? trimmed.slice(0, max) : undefined;
}

function parseNear(value) {
  if (!value || !/^-?\d+(\.\d+)?,-?\d+(\.\d+)?,\d+(\.\d+)?$/.test(value)) return undefined;
  const [lat, lng, km] = value.split(",").map(Number);
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180 || km <= 0 || km > 20000) return undefined;
  return value;
}

const flag = (value) => (value === "1" || value === "true" ? true : undefined);

// Puts a reversed range («from 30 to 10 m») the right way round.
function ordered(filters, minKey, maxKey) {
  const min = filters[minKey];
  const max = filters[maxKey];
  if (min !== undefined && max !== undefined && min > max) {
    filters[minKey] = max;
    filters[maxKey] = min;
  }
}

// Filters from a query string («q=medes&photos=1») or URLSearchParams.
export function parseFilters(query = "") {
  const params = query instanceof URLSearchParams ? query : new URLSearchParams(query);
  const get = (key) => params.get(key);
  const filters = {
    q: text(get("q"), 100),
    from: isCalendarDate(get("from") || "") ? get("from") : undefined,
    to: isCalendarDate(get("to") || "") ? get("to") : undefined,
    minDepth: numberIn(get("minDepth"), 0.01, MAX_DEPTH),
    maxDepth: numberIn(get("maxDepth"), 0.01, MAX_DEPTH),
    minDuration: numberIn(get("minDuration"), 1, MAX_DURATION, { integer: true }),
    maxDuration: numberIn(get("maxDuration"), 1, MAX_DURATION, { integer: true }),
    center: text(get("center"), 120),
    buddy: text(get("buddy"), 80),
    photos: flag(get("photos")),
    reflection: flag(get("reflection")),
    near: parseNear(get("near")),
    sort: SORTS.some((sort) => sort.value === get("sort")) ? get("sort") : DEFAULT_SORT,
    page: numberIn(get("page"), 1, Number.MAX_SAFE_INTEGER, { integer: true }) ?? 1
  };
  ordered(filters, "from", "to");
  ordered(filters, "minDepth", "maxDepth");
  ordered(filters, "minDuration", "maxDuration");
  return Object.fromEntries(Object.entries(filters).filter(([, value]) => value !== undefined));
}

// Only "#/inmersiones" and "#/inmersiones?…" carry logbook filters.
export function isLogbookHash(hash = "") {
  return /^#\/inmersiones\/?(?:\?|$)/.test(hash);
}

export function filtersFromHash(hash = "") {
  if (!isLogbookHash(hash)) return parseFilters("");
  const index = hash.indexOf("?");
  return parseFilters(index < 0 ? "" : hash.slice(index + 1));
}

// The address of a filtered logbook; defaults (date-desc, page 1) are left out.
export function hashForFilters(filters = {}) {
  const params = new URLSearchParams();
  for (const key of KEYS) {
    const value = filters[key];
    if (value === undefined || value === "" || value === false) continue;
    if (key === "sort" && value === DEFAULT_SORT) continue;
    if (key === "page" && Number(value) <= 1) continue;
    params.set(key, value === true ? "1" : String(value));
  }
  const query = params.toString();
  return query ? `${LOGBOOK_ROUTE}?${query}` : LOGBOOK_ROUTE;
}

// The GET /api/v1/dives query for these filters.
export function apiQuery(filters, limit) {
  const params = new URLSearchParams({ page: String(filters.page || 1), limit: String(limit) });
  const names = { from: "dateFrom", to: "dateTo", photos: "hasPhotos", reflection: "hasReflection" };
  for (const key of KEYS) {
    if (key === "page" || filters[key] === undefined) continue;
    if (key === "sort" && filters.sort === DEFAULT_SORT) continue;
    params.set(names[key] || key, filters[key] === true ? "true" : String(filters[key]));
  }
  return params.toString();
}

// Any filter or search that narrows the list (sort and page do not).
export function hasActiveFilters(filters) {
  return KEYS.some((key) => key !== "sort" && key !== "page" && filters[key] !== undefined);
}

export function sameFilters(a, b) {
  return hashForFilters(a) === hashForFilters(b);
}

// A copy without `keys`, back on page 1.
export function withoutFilters(filters, keys) {
  const next = { ...filters, page: 1 };
  keys.forEach((key) => delete next[key]);
  return next;
}

function range(min, max, unit, { from, to, between }) {
  const value = (number) => `${formatNumber(number)} ${unit}`;
  if (min !== undefined && max !== undefined) {
    return min === max ? `${between} ${value(min)}` : `${between} ${formatNumber(min)} a ${value(max)}`;
  }
  return min !== undefined ? `${from} ${value(min)}` : `${to} ${value(max)}`;
}

// One chip per active filter (the search text has its own box). Each chip
// names the keys it removes.
export function filterChips(filters) {
  const chips = [];
  if (filters.from || filters.to) {
    const label = filters.from && filters.to
      ? `Del ${formatDate(filters.from)} al ${formatDate(filters.to)}`
      : filters.from ? `Desde el ${formatDate(filters.from)}` : `Hasta el ${formatDate(filters.to)}`;
    chips.push({ keys: ["from", "to"], label });
  }
  if (filters.minDepth !== undefined || filters.maxDepth !== undefined) {
    chips.push({
      keys: ["minDepth", "maxDepth"],
      label: `Profundidad ${range(filters.minDepth, filters.maxDepth, "m", { from: "desde", to: "hasta", between: "de" })}`
    });
  }
  if (filters.minDuration !== undefined || filters.maxDuration !== undefined) {
    chips.push({
      keys: ["minDuration", "maxDuration"],
      label: `Duración ${range(filters.minDuration, filters.maxDuration, "min", { from: "desde", to: "hasta", between: "de" })}`
    });
  }
  if (filters.center) chips.push({ keys: ["center"], label: `Centro: ${filters.center}` });
  if (filters.buddy) chips.push({ keys: ["buddy"], label: `Con ${filters.buddy}` });
  if (filters.photos) chips.push({ keys: ["photos"], label: "Con fotos" });
  if (filters.reflection) chips.push({ keys: ["reflection"], label: "Con reflexión" });
  if (filters.near) {
    const km = Number(filters.near.split(",")[2]);
    chips.push({ keys: ["near"], label: `Cerca de este punto (${formatNumber(km)} km)` });
  }
  return chips;
}
