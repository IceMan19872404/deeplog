import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  depthBand, filterChoices, filterDives, groupSites, nearLink, siteName, sizeStep, splitDiveName
} from "../js/map-sites.js";
import { parseRegions, placeOf, travelSummary } from "../js/map-regions.js";

const dive = (id, name, latitude, longitude, extra = {}) => ({
  id, name, latitude, longitude, date: `2026-0${(id % 9) + 1}-10`, precision: "approximate",
  maxDepthMeters: 20, diveCenter: "Unisub", ...extra
});

const dives = [
  dive(1, "Cova de la Vaca · Illes Medes", 42.04721, 3.22411, { maxDepthMeters: 24.6, date: "2026-10-12" }),
  dive(4, "Dofí Nord · Illes Medes", 42.05048, 3.22332, { maxDepthMeters: 28.2, date: "2026-08-19" }),
  dive(3, "Mar Menuda · Tossa de Mar", 41.71641, 2.93688, { precision: "exact", maxDepthMeters: 17.4, diveCenter: "Andreas" }),
  dive(18, "USAT Liberty · Tulamben", -8.27418, 115.59302, { maxDepthMeters: 41, date: "2025-04-09", diveCenter: "Tulamben" })
];

test("dive names split into site and area", () => {
  assert.deepEqual(splitDiveName("Cova de la Vaca · Illes Medes"), ["Cova de la Vaca", "Illes Medes"]);
  assert.deepEqual(splitDiveName("Blue Hole"), ["Blue Hole", ""]);
});

test("dives a few hundred metres apart are one site named after their shared area", () => {
  const sites = groupSites(dives);
  assert.equal(sites.length, 3);
  const medes = sites.find((site) => site.count === 2);
  assert.equal(medes.name, "Illes Medes");
  assert.equal(medes.latest.id, 1);
  assert.equal(medes.deepest.id, 4);
  assert.equal(medes.maxDepth, 28.2);
  assert.equal(sites[0].id, medes.id, "most recent site first");
});

test("exact locations need to be closer than approximate ones to merge", () => {
  const a = dive(1, "A · X", 41.0, 2.0, { precision: "exact" });
  const b = dive(2, "B · Y", 41.009, 2.0, { precision: "exact" }); // ~1 km
  assert.equal(groupSites([a, b]).length, 2);
  assert.equal(groupSites([a, { ...b, precision: "approximate" }]).length, 1);
});

test("site names fall back to the shared centre and then the most frequent name", () => {
  assert.equal(siteName([{ name: "Mañana", diveCenter: "Sub" }, { name: "Tarde", diveCenter: "Sub" }]), "Sub");
  assert.equal(siteName([{ name: "A" }, { name: "B" }, { name: "B" }]), "B");
  assert.equal(siteName([{ name: "" }]), "Sitio sin nombre");
});

test("the logbook link follows the near=<lat>,<lng>,<km> contract", () => {
  const [medes] = groupSites(dives);
  assert.match(nearLink(medes), /^#\/inmersiones\?near=42\.0488\d,3\.2237\d,\d+(\.\d)?$/);
  const radius = Number(nearLink(medes).split(",")[2]);
  assert.ok(radius >= 1 && radius < 3);
});

test("depth bands and pin sizes", () => {
  assert.deepEqual([12, 18, 18.1, 30, 39, 41, null].map(depthBand), [0, 0, 1, 1, 2, 3, -1]);
  assert.deepEqual([1, 2, 3, 4, 7, 8, 30].map(sizeStep), [0, 1, 1, 2, 2, 3, 3]);
});

test("filters by year, depth range and centre", () => {
  assert.deepEqual(filterDives(dives, { year: "2025" }).map((d) => d.id), [18]);
  assert.deepEqual(filterDives(dives, { minDepth: "18", maxDepth: "30" }).map((d) => d.id), [1, 4]);
  assert.deepEqual(filterDives(dives, { minDepth: "40" }).map((d) => d.id), [18]);
  assert.deepEqual(filterDives(dives, { center: "Andreas" }).map((d) => d.id), [3]);
  assert.deepEqual(filterChoices(dives), { years: ["2026", "2025"], centers: ["Andreas", "Tulamben", "Unisub"] });
});

test("the travel summary names countries and seas from Natural Earth", async () => {
  const data = JSON.parse(await readFile(new URL("../assets/map/regions.json", import.meta.url), "utf8"));
  const regions = parseRegions(data);
  assert.deepEqual(placeOf(regions, { latitude: 42.0488, longitude: 3.2237 }).country, "España");
  assert.equal(placeOf(regions, { latitude: -8.27418, longitude: 115.59302 }).country, "Indonesia");
  // Inland water (Silfra) is in a country but in no sea.
  assert.deepEqual(placeOf(regions, { latitude: 64.25591, longitude: -21.12374 }), { country: "Islandia", sea: null });
  const summary = travelSummary(regions, groupSites(dives));
  assert.deepEqual(summary.countries.map((c) => c.name), ["España", "Indonesia"]);
  assert.equal(summary.countries[0].dives, 3);
  assert.ok(summary.seas.length >= 2);
});
