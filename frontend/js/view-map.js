// Mapa: the private map of dive sites (TD-030, TD-033, TD-047). The map, its
// site list and its Natural Earth data are imported only when the Mapa tab is
// shown with dives to place (they stay in the offline shell), so the app's
// start-up does not pay for them.

import { getDiveMap } from "./api.js?v=20261202-2";
import { readOfflineSnapshot, updateOfflineSnapshot } from "./offline.js?v=20261202-1";

// `isVisible()` tells whether the Mapa tab is on screen; `priority()` the
// fetch priority for its data.
export function createMapView({ getUser, handleUnauthorized, openDiveDetail, isVisible, priority }) {
  const container = document.querySelector("#dive-map");
  const status = document.querySelector("#map-status");
  let panel = null;
  let pending = null; // dives waiting to be drawn when the tab is shown
  let latest = [];

  function render(dives = []) {
    latest = dives;
    if (!dives.length) {
      pending = null;
      panel?.update([]);
      if (!panel) {
        container.innerHTML = '<p class="map-empty">Añade coordenadas a una inmersión para situarla en tu mapa privado.</p>';
        container.setAttribute("aria-label", "Sin ubicaciones registradas");
      }
      return;
    }
    pending = dives;
    if (isVisible()) draw();
  }

  async function draw() {
    if (!pending) return;
    try {
      if (!panel) {
        const { createMapPanel } = await import("./map-panel.js?v=20261130-4");
        panel ||= createMapPanel({ container, openDiveDetail });
      }
    } catch (_error) {
      status.textContent = "No se pudo cargar el mapa. Inténtalo de nuevo más tarde.";
      return;
    }
    // Another call may have drawn these dives while the module loaded.
    if (!pending) return;
    panel.update(pending);
    pending = null;
  }

  async function load() {
    try {
      const response = await getDiveMap({ priority: priority() });
      render(response.data.dives);
      updateOfflineSnapshot({ map: response.data.dives }, getUser());
    } catch (error) {
      const cached = readOfflineSnapshot()?.map;
      if (cached) {
        render(cached);
        status.textContent = "Mapa guardado en este dispositivo · modo sin conexión.";
      } else if (!handleUnauthorized(error)) {
        render([]);
      }
    }
  }

  // The dives with a location, for the editor's "Elegir en el mapa".
  return { load, draw, dives: () => latest };
}
