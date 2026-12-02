import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_SORT,
  apiQuery,
  filterChips,
  filtersFromHash,
  hasActiveFilters,
  hashForFilters,
  isLogbookHash,
  parseFilters,
  sameFilters,
  withoutFilters
} from "../js/logbook-filters.js";

test("the address contract round-trips every parameter", () => {
  const hash = "#/inmersiones?q=illes+medes&from=2024-01-01&to=2025-12-31&minDepth=10&maxDepth=30.5"
    + "&minDuration=30&maxDuration=60&center=Centre+d%27Immersi%C3%B3&buddy=Jos%C3%A9&photos=1&reflection=1"
    + "&near=42.04%2C3.22%2C10&sort=depth-desc&page=2";
  const filters = filtersFromHash(hash);
  assert.deepEqual(filters, {
    q: "illes medes", from: "2024-01-01", to: "2025-12-31", minDepth: 10, maxDepth: 30.5,
    minDuration: 30, maxDuration: 60, center: "Centre d'Immersió", buddy: "José",
    photos: true, reflection: true, near: "42.04,3.22,10", sort: "depth-desc", page: 2
  });
  assert.deepEqual(filtersFromHash(hashForFilters(filters)), filters);
});

test("defaults stay out of the address", () => {
  assert.deepEqual(filtersFromHash("#/inmersiones"), { sort: DEFAULT_SORT, page: 1 });
  assert.equal(hashForFilters({ sort: DEFAULT_SORT, page: 1 }), "#/inmersiones");
  assert.equal(hashForFilters({ q: "medes", sort: "date-asc", page: 1 }), "#/inmersiones?q=medes&sort=date-asc");
  assert.deepEqual(filtersFromHash("#/mapa?q=x"), { sort: DEFAULT_SORT, page: 1 });
});

test("only the logbook route carries filters", () => {
  assert.equal(isLogbookHash("#/inmersiones"), true);
  assert.equal(isLogbookHash("#/inmersiones?q=a"), true);
  assert.equal(isLogbookHash("#/inmersiones/"), true);
  assert.equal(isLogbookHash("#/inmersionesx"), false);
  assert.equal(isLogbookHash("#/inicio"), false);
});

test("malformed values are dropped and reversed ranges put right", () => {
  assert.deepEqual(parseFilters("from=2025-02-30&to=hoy&minDepth=-3&maxDepth=200&minDuration=1.5&sort=name&page=0&photos=yes&near=1,2&q=%20%20"),
    { sort: DEFAULT_SORT, page: 1 });
  assert.deepEqual(parseFilters("from=2025-06-01&to=2024-01-01&minDepth=30&maxDepth=10&minDuration=60&maxDuration=20"), {
    from: "2024-01-01", to: "2025-06-01", minDepth: 10, maxDepth: 30, minDuration: 20, maxDuration: 60,
    sort: DEFAULT_SORT, page: 1
  });
  assert.equal(parseFilters("near=95,0,10").near, undefined);
  assert.equal(parseFilters("near=40,0,0").near, undefined);
  assert.equal(parseFilters(`q=${"x".repeat(150)}`).q.length, 100);
});

test("the API query uses the server's parameter names", () => {
  const query = new URLSearchParams(apiQuery(parseFilters("q=medes&from=2024-01-01&to=2024-12-31&photos=1&reflection=1&near=1,2,3&page=3"), 12));
  assert.deepEqual(Object.fromEntries(query), {
    page: "3", limit: "12", q: "medes", dateFrom: "2024-01-01", dateTo: "2024-12-31",
    hasPhotos: "true", hasReflection: "true", near: "1,2,3"
  });
  assert.equal(apiQuery(parseFilters(""), 12), "page=1&limit=12");
  assert.match(apiQuery(parseFilters("sort=duration-desc"), 12), /sort=duration-desc/);
});

test("chips describe each active filter and name what they remove", () => {
  const chips = filterChips(parseFilters("q=x&minDepth=10&maxDepth=30&maxDuration=45&center=Medes&buddy=Ana&photos=1&reflection=1&near=42,3,10&from=2025-01-01"));
  assert.deepEqual(chips.map((chip) => chip.label), [
    "Desde el 01 ene 2025", "Profundidad de 10 a 30 m", "Duración hasta 45 min", "Centro: Medes",
    "Con Ana", "Con fotos", "Con reflexión", "Cerca de este punto (10 km)"
  ]);
  assert.deepEqual(chips[1].keys, ["minDepth", "maxDepth"]);
  assert.deepEqual(filterChips(parseFilters("q=solo-texto")), []);
});

test("active filters, removal and comparison", () => {
  const filters = parseFilters("q=medes&photos=1&page=3&sort=date-asc");
  assert.equal(hasActiveFilters(filters), true);
  assert.equal(hasActiveFilters(parseFilters("sort=depth-desc&page=4")), false);
  assert.deepEqual(withoutFilters(filters, ["photos"]), { q: "medes", sort: "date-asc", page: 1 });
  assert.equal(sameFilters(filters, parseFilters("sort=date-asc&photos=true&q=medes&page=3")), true);
  assert.equal(sameFilters(filters, withoutFilters(filters, [])), false);
});
