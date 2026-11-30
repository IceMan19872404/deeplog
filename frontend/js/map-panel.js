// The Mapa tab around the map itself (TD-047): filters, the list of sites
// (also the map's text alternative), the site card, the legend and the
// "where you have dived" summary. Loaded on demand by view-map.js.
import { createDiveMap } from "./dive-map.js?v=20261130-4";
import {
  DEPTH_BANDS, depthBand, filterChoices, filterDives, groupSites, nearLink, summarizeSites
} from "./map-sites.js?v=20261130-4";
import { escapeHtml, formatNumber } from "./format.js?v=20261126-2";
import { countLabel, formatDate } from "./text.js?v=20261126-2";
import { prefersReducedMotion } from "./motion.js?v=20261121-1";

const depthText = (meters) => (meters === null || meters === undefined ? "sin profundidad" : `${formatNumber(meters)} m`);
const bandText = (meters) => DEPTH_BANDS[depthBand(meters)]?.label.toLocaleLowerCase("es") || "sin profundidad";

function describeSite(site) {
  const place = site.place?.country ? `, ${site.place.country}` : "";
  return `${site.name}${place}: ${countLabel(site.count, "inmersión", "inmersiones")}, máxima ${depthText(site.maxDepth)} (${bandText(site.maxDepth)}), última el ${formatDate(site.latest.date)}`;
}

function placeLine(site) {
  return [site.place?.country, site.place?.sea].filter(Boolean).join(" · ");
}

export function createMapPanel({ container, openDiveDetail }) {
  const panel = container.closest(".map-panel");
  const form = panel.querySelector("#map-filters");
  const resetButton = panel.querySelector("#map-filters-reset");
  const filterSummary = panel.querySelector("#map-filter-summary");
  const card = panel.querySelector("#map-card");
  const legend = panel.querySelector("#map-legend");
  const sitesSection = panel.querySelector(".map-sites");
  const list = panel.querySelector("#map-site-list");
  const travel = panel.querySelector("#map-travel");
  const announcer = panel.querySelector("#map-announcer");
  const stage = panel.querySelector(".map-stage");

  let allDives = [];
  let sites = [];
  let selectedId = null;
  let returnFocus = null;
  let regions = null; // parsed Natural Earth areas, loaded once
  let regionsRequest = null;

  let announceTimer = 0;
  const announce = (text) => {
    // Clear first so the same sentence twice is still read.
    clearTimeout(announceTimer);
    announcer.textContent = "";
    announceTimer = setTimeout(() => { announcer.textContent = text; }, 60);
  };

  const map = createDiveMap(container, {
    label: "Mapa de tus sitios de buceo",
    onSiteSelect: (site) => selectSite(site.id, { from: "map" }),
    onGroupSelect: (group, { zoomed }) => showGroup(group, { zoomed }),
    announce
  });

  // Filters -------------------------------------------------------------------
  function currentFilters() {
    const [minDepth = "", maxDepth = ""] = (form.elements.depth.value || "").split("-");
    return { year: form.elements.year.value, minDepth, maxDepth, center: form.elements.center.value };
  }

  function fillChoices() {
    const { years, centers } = filterChoices(allDives);
    const keep = (select, values) => {
      const value = select.value;
      select.replaceChildren(select.options[0], ...values.map((v) => new Option(v, v)));
      select.value = values.includes(value) ? value : "";
    };
    keep(form.elements.year, years);
    keep(form.elements.center, centers);
  }

  form.addEventListener("change", () => refresh({ fit: true, announceResult: true }));
  form.addEventListener("submit", (event) => event.preventDefault());
  form.addEventListener("reset", () => setTimeout(() => refresh({ fit: true, announceResult: true })));

  // Sites, list and map -------------------------------------------------------
  function refresh({ fit = false, announceResult = false } = {}) {
    const filters = currentFilters();
    const active = Boolean(filters.year || filters.minDepth || filters.maxDepth || filters.center);
    const dives = filterDives(allDives, filters);
    const previous = new Map(sites.map((site) => [site.id, site.place]));
    sites = groupSites(dives);
    sites.forEach((site) => {
      if (previous.get(site.id)) site.place = previous.get(site.id);
      site.description = describeSite(site);
    });
    resetButton.hidden = !active;
    const text = active
      ? `${countLabel(dives.length, "inmersión", "inmersiones")} de ${allDives.length} en ${countLabel(sites.length, "sitio", "sitios")}.`
      : `${countLabel(dives.length, "inmersión", "inmersiones")} en ${countLabel(sites.length, "sitio", "sitios")}.`;
    filterSummary.textContent = text;
    if (announceResult) announce(sites.length ? text : "Ningún sitio coincide con los filtros.");
    if (!sites.some((site) => site.id === selectedId)) closeCard({ restoreFocus: false });
    map.setSites(sites, { fit });
    map.select(selectedId);
    renderList();
    renderTravel(active);
  }

  function renderList() {
    if (!sites.length) {
      list.innerHTML = '<li class="map-site-empty">Ningún sitio coincide con los filtros.</li>';
      return;
    }
    list.innerHTML = sites.map((site) => `
      <li>
        <button class="map-site" type="button" data-site-id="${escapeHtml(site.id)}"${site.id === selectedId ? ' aria-current="true"' : ""}>
          <span class="map-swatch" data-band="${depthBand(site.maxDepth)}" aria-hidden="true">${site.count}</span>
          <span class="map-site-text">
            <strong>${escapeHtml(site.name)}</strong>
            <span>${escapeHtml(countLabel(site.count, "inmersión", "inmersiones"))} · última ${escapeHtml(formatDate(site.latest.date))} · máx. ${escapeHtml(depthText(site.maxDepth))}</span>
            ${placeLine(site) ? `<span class="map-site-place">${escapeHtml(placeLine(site))}</span>` : ""}
          </span>
          <span class="visually-hidden">. Profundidad ${escapeHtml(bandText(site.maxDepth))}.</span>
        </button>
      </li>`).join("");
  }

  list.addEventListener("click", (event) => {
    const button = event.target.closest(".map-site");
    if (button) selectSite(button.dataset.siteId, { from: "list" });
  });

  function markListSelection() {
    for (const button of list.querySelectorAll(".map-site")) {
      if (button.dataset.siteId === selectedId) {
        button.setAttribute("aria-current", "true");
        // Bring it into view inside the list only, never scrolling the page.
        const top = button.offsetTop - list.offsetTop;
        if (top < list.scrollTop || top + button.offsetHeight > list.scrollTop + list.clientHeight) {
          list.scrollTop = top - list.clientHeight / 3;
        }
      } else {
        button.removeAttribute("aria-current");
      }
    }
  }

  function selectSite(id, { from }) {
    const site = sites.find((s) => s.id === id);
    if (!site) return;
    selectedId = id;
    returnFocus = from === "map" ? () => map.focusPin(id) : () => list.querySelector(`[data-site-id="${CSS.escape(id)}"]`)?.focus();
    showSiteCard(site, { moveFocus: from === "map" });
    // On a wide map the card covers its left side: centre the site in the rest.
    const wide = container.clientWidth >= 560;
    map.select(id, { focusView: from === "list", offsetPx: wide ? (card.offsetWidth + 12) / 2 : 0 });
    markListSelection();
    if (from === "list") {
      // On a phone the list sits below the map: bring the map back into view.
      if (stage.getBoundingClientRect().top < 0) stage.scrollIntoView({ block: "start", behavior: prefersReducedMotion() ? "auto" : "smooth" });
      announce(`${site.description}. Ficha abierta encima del mapa.`);
    }
  }

  // Card ----------------------------------------------------------------------
  function diveFacts(summary) {
    const deepest = summary.deepest
      ? `${depthText(summary.maxDepth)} <span class="map-card-band"><span class="map-swatch" data-band="${depthBand(summary.maxDepth)}" aria-hidden="true"></span>${escapeHtml(DEPTH_BANDS[depthBand(summary.maxDepth)]?.label || "")}</span>${summary.count > 1 ? `<small>${escapeHtml(summary.deepest.name)} · ${escapeHtml(formatDate(summary.deepest.date))}</small>` : ""}`
      : "Sin profundidad";
    return `
      <dl class="map-card-facts">
        <div><dt>Inmersiones</dt><dd>${summary.count}</dd></div>
        <div><dt>La más profunda</dt><dd>${deepest}</dd></div>
        <div><dt>La última</dt><dd>${escapeHtml(formatDate(summary.latest.date))}${summary.count > 1 ? `<small>${escapeHtml(summary.latest.name)}</small>` : ""}</dd></div>
      </dl>`;
  }

  function cardShell({ eyebrow, title, body }) {
    card.innerHTML = `
      <div class="map-card-head">
        <div><p class="eyebrow">${escapeHtml(eyebrow)}</p><h2 id="map-card-title" tabindex="-1">${escapeHtml(title)}</h2></div>
        <button class="map-card-close" type="button" aria-label="Cerrar ficha" title="Cerrar ficha">×</button>
      </div>
      ${body}`;
    card.hidden = false;
  }

  function showSiteCard(site, { moveFocus }) {
    const dives = site.dives.slice(0, 5).map((dive) => `
      <li><button type="button" class="map-card-dive" data-dive-id="${dive.id}">${escapeHtml(dive.name)}<span>${escapeHtml(formatDate(dive.date))} · ${escapeHtml(depthText(dive.maxDepthMeters))}</span></button></li>`).join("");
    const more = site.count > 5 ? `<p class="map-card-more">y ${countLabel(site.count - 5, "inmersión más", "inmersiones más")} en la bitácora.</p>` : "";
    cardShell({
      eyebrow: ["Sitio", placeLine(site)].filter(Boolean).join(" · "),
      title: site.name,
      body: `${diveFacts(site)}
        <ul class="map-card-dives" aria-label="Inmersiones en ${escapeHtml(site.name)}">${dives}</ul>${more}
        <p class="map-card-note">${site.precision === "exact" ? "Ubicación exacta y privada." : "Ubicación aproximada (unos 1 km)."}</p>
        <a class="primary-button map-card-link" href="${escapeHtml(nearLink(site))}">Ver en la bitácora</a>`
    });
    if (moveFocus) card.querySelector("#map-card-title").focus();
  }

  function showGroup(group, { zoomed }) {
    const summary = summarizeSites(group);
    selectedId = null;
    map.select(null);
    markListSelection();
    const first = group[0]?.id;
    returnFocus = () => (first ? map.focusPin(first) : map.focus());
    const items = group.map((site) => `
      <li><button type="button" class="map-card-dive" data-site-id="${escapeHtml(site.id)}">${escapeHtml(site.name)}<span>${escapeHtml(countLabel(site.count, "inmersión", "inmersiones"))} · máx. ${escapeHtml(depthText(site.maxDepth))}</span></button></li>`).join("");
    cardShell({
      eyebrow: zoomed ? "Zona ampliada" : "Sitios muy juntos",
      title: `${countLabel(group.length, "sitio", "sitios")} cercanos`,
      body: `${diveFacts(summary)}
        <ul class="map-card-dives" aria-label="Sitios de esta zona">${items}</ul>
        <a class="primary-button map-card-link" href="${escapeHtml(nearLink(summary))}">Ver en la bitácora</a>`
    });
  }

  card.addEventListener("click", (event) => {
    if (event.target.closest(".map-card-close")) { closeCard({ restoreFocus: true }); return; }
    const dive = event.target.closest("[data-dive-id]");
    if (dive) { openDiveDetail(Number(dive.dataset.diveId)); return; }
    const site = event.target.closest("[data-site-id]");
    if (site) selectSite(site.dataset.siteId, { from: "list" });
  });
  card.addEventListener("keydown", (event) => {
    if (event.key === "Escape") { event.preventDefault(); closeCard({ restoreFocus: true }); }
  });

  function closeCard({ restoreFocus }) {
    if (card.hidden) return;
    card.hidden = true;
    card.replaceChildren();
    selectedId = null;
    map.select(null);
    markListSelection();
    if (restoreFocus) returnFocus?.();
  }

  // Travel summary ----------------------------------------------------------------
  function loadRegions() {
    regionsRequest ||= Promise.all([
      import("./map-regions.js?v=20261130-4"),
      import("./world-map-data.js?v=20261130-4")
    ]).then(async ([module, { MAP_DATA_VERSION }]) => {
      const response = await fetch(new URL(`../assets/map/regions.json?v=${MAP_DATA_VERSION}`, import.meta.url), { priority: "low" });
      if (!response.ok) throw new Error("regions");
      regions = { ...module, data: module.parseRegions(await response.json()) };
    }).catch(() => { regionsRequest = null; });
    return regionsRequest;
  }

  // «España (12), Malta (1)»: compact, the list below has the detail.
  function names(entries) {
    return entries.map((entry) => `${escapeHtml(entry.name)} <span>(${entry.dives})</span>`).join(", ");
  }

  async function renderTravel(filtered) {
    if (!sites.length) { travel.replaceChildren(); return; }
    if (!regions) {
      travel.innerHTML = '<p class="map-travel-pending">Calculando países y mares…</p>';
      await loadRegions();
      if (!regions) {
        travel.innerHTML = '<p class="map-travel-pending">Los países y mares no están disponibles sin conexión.</p>';
        return;
      }
      // Places are new: refresh the list and the pins' names too.
    }
    const before = sites.map((site) => site.place);
    const summary = regions.travelSummary(regions.data, sites);
    if (sites.some((site, i) => site.place !== before[i])) {
      sites.forEach((site) => { site.description = describeSite(site); });
      map.setSites(sites, { fit: false });
      map.select(selectedId);
      renderList();
    }
    const { countries, seas } = summary;
    travel.innerHTML = `
      <p class="map-travel-total">${filtered ? "Con estos filtros: " : "Has buceado en "}<strong>${countLabel(countries.length, "país", "países")}</strong> y <strong>${countLabel(seas.length, "mar u océano", "mares y océanos")}</strong>.</p>
      ${countries.length ? `<p class="map-travel-names"><span class="map-travel-kind">Países:</span> ${names(countries)}</p>` : ""}
      ${seas.length ? `<p class="map-travel-names"><span class="map-travel-kind">Mares:</span> ${names(seas)}</p>` : ""}`;
  }

  return {
    update(dives) {
      allDives = dives;
      const empty = !dives.length;
      form.hidden = empty;
      legend.hidden = empty;
      sitesSection.hidden = empty;
      container.setAttribute("aria-label", empty ? "Sin ubicaciones registradas" : "Mapa de tus sitios de buceo");
      container.classList.toggle("is-empty", empty);
      container.querySelector(":scope > .map-empty")?.remove();
      if (empty) {
        const note = document.createElement("p");
        note.className = "map-empty";
        note.textContent = "Añade coordenadas a una inmersión para situarla en tu mapa privado.";
        container.append(note);
      }
      fillChoices();
      closeCard({ restoreFocus: false });
      refresh({ fit: true });
    }
  };
}
