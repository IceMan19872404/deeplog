import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir, stat } from "node:fs/promises";
import {
  clampCamera, clusterSites, fitCamera, levelFor, maxScale, project, scaleBar, tilesForView,
  toScreen, unproject, viewOf
} from "../js/dive-map.js";

const medas = project({ latitude: 42.0472, longitude: 3.2241 });
const cadaques = project({ latitude: 42.3191, longitude: 3.3187 });
const bali = project({ latitude: -8.2742, longitude: 115.593 });
const mexico = project({ latitude: 20.3548, longitude: -87.0286 });

const onScreen = (point, camera, width, height) => {
  const { px, py } = toScreen(point, camera, width, height);
  return px >= 0 && px <= width && py >= 0 && py <= height;
};

test("projection round-trips", () => {
  const back = unproject(project({ latitude: 42.04721, longitude: 3.22411 }));
  assert.ok(Math.abs(back.latitude - 42.04721) < 1e-9);
  assert.ok(Math.abs(back.longitude - 3.22411) < 1e-9);
});

test("the fitted view keeps every site visible on wide and narrow screens", () => {
  for (const [width, height] of [[1200, 420], [390, 480], [700, 700]]) {
    const camera = fitCamera([medas, bali, mexico], width, height);
    for (const point of [medas, bali, mexico]) assert.ok(onScreen(point, camera, width, height), `${width}×${height}`);
  }
});

test("one coast is shown in detail but never closer than the data allows", () => {
  const camera = fitCamera([medas, cadaques], 900, 500);
  const view = viewOf(camera, 900, 500);
  assert.ok(view.width / 10 < 4, "a regional view, a few degrees wide");
  assert.ok(view.width / 10 >= 2, "at least the minimum fitted span");
  assert.ok(camera.scale <= maxScale());
  assert.deepEqual(levelFor(camera), ["d1", "d2"], "close views use the 1:10m detail");
  const zoomed = clampCamera({ ...camera, scale: camera.scale * 1000 }, 900, 500);
  assert.equal(zoomed.scale, maxScale());
});

test("regional views correct the east-west stretch, world views do not", () => {
  const regional = viewOf(fitCamera([medas, cadaques], 900, 500), 900, 500);
  assert.ok(Math.abs(regional.ky - 1 / Math.cos((42.2 * Math.PI) / 180)) < 0.02);
  const world = viewOf(fitCamera([medas, bali, mexico], 900, 500), 900, 500);
  assert.ok(world.ky < 1.05);
});

test("the camera never leaves the world", () => {
  const camera = clampCamera({ x: -5000, y: 99999, scale: 0.0001 }, 800, 400);
  const view = viewOf(camera, 800, 400);
  assert.ok(view.width <= 3600 + 1e-9);
  assert.ok(view.x >= -1e-9);
});

test("sites whose pins would touch are grouped and distant ones stay apart", () => {
  const sites = [medas, cadaques, bali, mexico].map((point, i) => ({ id: `s${i}`, count: 1, point }));
  const world = fitCamera(sites.map((s) => s.point), 1000, 400);
  const clusters = clusterSites(sites, world, 1000, 400);
  assert.deepEqual(clusters.map((c) => c.sites.length).sort(), [1, 1, 2]);
  const close = fitCamera([medas, cadaques], 1000, 400);
  assert.equal(clusterSites(sites, close, 1000, 400).filter((c) => c.sites.length > 1).length, 0);
});

test("detail tiles are chosen by zoom and only where there is land", () => {
  const world = fitCamera([medas, bali, mexico], 1280, 500);
  assert.deepEqual(levelFor(world), []);
  const costaBrava = fitCamera([medas, cadaques], 900, 500);
  const keys = tilesForView("d2", viewOf(costaBrava, 900, 500));
  assert.ok(keys.includes("18-4"), "the 0–10°E, 40–50°N tile");
  const ocean = viewOf({ x: (-115 + 180) * 10, y: (90 + 45) * 10, scale: 20 }, 400, 300);
  assert.deepEqual(tilesForView("d2", ocean), [], "open Pacific has no tiles");
});

test("the scale bar uses round distances", () => {
  const bar = scaleBar(fitCamera([medas, cadaques], 900, 500), 900);
  assert.match(bar.label, /^(1|2|5)0* (km|m)$|^\d+ km$/);
  assert.ok(bar.px > 20 && bar.px <= 110);
});

test("the map ships its own Natural Earth data instead of calling a provider", async () => {
  for (const file of ["dive-map.js", "map-panel.js", "map-picker.js", "map-regions.js", "map-sites.js"]) {
    const source = await readFile(new URL(`../js/${file}`, import.meta.url), "utf8");
    // The only URL allowed is the SVG namespace identifier, which is never fetched.
    assert.doesNotMatch(source.replaceAll("http://www.w3.org/2000/svg", ""), /https?:\/\//, file);
  }
  const data = await readFile(new URL("../js/world-map-data.js", import.meta.url), "utf8");
  assert.match(data, /Natural Earth/);
  assert.doesNotMatch(data, /https?:\/\/(?!www\.naturalearthdata\.com)/);
});

test("the overview data is not heavier than the old single file, and tiles stay small", async () => {
  const overview = await stat(new URL("../js/world-map-data.js", import.meta.url));
  assert.ok(overview.size <= 140347, `world-map-data.js weighs ${overview.size} bytes`);
  for (const level of ["d1", "d2"]) {
    const dir = new URL(`../assets/map/${level}/`, import.meta.url);
    const files = await readdir(dir);
    assert.ok(files.length > 10);
    for (const name of files) {
      const { size } = await stat(new URL(name, dir));
      assert.ok(size < 64 * 1024, `${level}/${name} weighs ${size} bytes`);
    }
  }
});
