// Inmersiones: the paginated list of dive cards with its search, filters and
// sort (TD-045), its status messages, the delete confirmation and where focus
// goes after the list is redrawn. The newest dives also feed Inicio and the
// offline copy. Saves and deletions are confirmed through the app-wide notice
// (notice.js), which is seen from any tab.

import { deleteDive, getDiveFilterOptions, getDives, searchDives } from "./api.js?v=20261130-3";
import { guardDialogClose } from "./dialogs.js?v=20261126-2";
import { conditionChips } from "./conditions.js?v=20261202-1";
import { ownershipLabel } from "./dive-labels.js?v=20261126-2";
import { formatNumber } from "./format.js?v=20261126-2";
import { clearFormErrors, setMessage, validateForm } from "./forms.js?v=20261202-1";
import {
  DEFAULT_SORT,
  apiQuery,
  filterChips,
  filtersFromHash,
  hasActiveFilters,
  hashForFilters,
  isLogbookHash,
  sameFilters,
  withoutFilters
} from "./logbook-filters.js?v=20261130-3";
import {
  applyOfflineMode,
  readOfflineSnapshot,
  setOffline,
  updateOfflineSnapshot
} from "./offline.js?v=20261202-1";
import { countLabel, escapeHtml, formatDate } from "./text.js?v=20261126-2";

const PAGE_SIZE = 12;
// Inicio shows the latest dive and the next four.
const HOME_SIZE = 5;
// Search while typing, once the diver pauses.
const SEARCH_DELAY_MS = 350;
// The depth bar is full at 40 m, the recreational limit.
const DEPTH_BAR_FULL_METERS = 40;

// Conditions identify a dive better than its ballast (M-2 of the expert
// review): when the dive has them they take the chips' place.
function cardChips(dive) {
  const chips = conditionChips(dive);
  if (chips.length) return chips.map((chip) => `<span>${escapeHtml(chip)}</span>`).join("");
  return [
    dive.ballastKg === null ? "" : `<span>${escapeHtml(formatNumber(dive.ballastKg))} kg de lastre</span>`,
    dive.equipmentOwnership ? `<span>${ownershipLabel(dive.equipmentOwnership)}</span>` : ""
  ].join("\n              ");
}

function diveCard(dive, index) {
  return `
        <article
          class="dive-card"
          style="--delay: ${index * 70}ms"
          data-dive-id="${escapeHtml(dive.id)}"
        >
          <div class="dive-date">
            ${dive.diveNumber ? `<span class="dive-number"><abbr title="Número de inmersión">Nº</abbr> ${escapeHtml(dive.diveNumber)}</span>` : ""}
            <span>${escapeHtml(formatDate(dive.date))}</span>
            <strong>${escapeHtml(formatNumber(dive.maxDepthMeters))} m</strong>
            <span class="depth-bar" style="--depth: ${Math.min(100, Math.round((Number(dive.maxDepthMeters) / DEPTH_BAR_FULL_METERS) * 100))}%" aria-hidden="true"></span>
          </div>
          <div class="dive-main">
            <h3><button
              class="dive-open"
              type="button"
              data-dive-id="${escapeHtml(dive.id)}"
              aria-label="${escapeHtml(dive.name)}: ver toda la información${dive.diveNumber ? ` de la inmersión nº ${escapeHtml(dive.diveNumber)}` : ""}"
            >${escapeHtml(dive.name)}</button></h3>
            <p>${escapeHtml(dive.diveCenter || "Centro no indicado")}</p>
            <div class="dive-equipment">
              ${cardChips(dive)}
            </div>
            ${dive.buddies.length ? `<p class="dive-buddies">Con ${escapeHtml(dive.buddies.join(", "))}</p>` : ""}
            ${dive.photos.length ? `<span class="photo-count">${escapeHtml(countLabel(dive.photos.length, "foto", "fotos"))}</span>` : ""}
          </div>
          <div class="dive-duration">
            <strong>${escapeHtml(formatNumber(dive.durationMinutes))}</strong>
            <span>min</span>
          </div>
          <p class="dive-comments">
            ${escapeHtml(dive.comments || "Sin comentarios")}
          </p>
          <div class="dive-actions">
            <button
              class="card-action"
              type="button"
              data-action="edit"
              data-dive-id="${escapeHtml(dive.id)}"
              aria-label="Editar ${escapeHtml(dive.name)}"
            >
              Editar
            </button>
            <button
              class="card-action card-action-danger"
              type="button"
              data-action="delete"
              data-dive-id="${escapeHtml(dive.id)}"
              data-dive-name="${escapeHtml(dive.name)}"
              aria-label="Eliminar ${escapeHtml(dive.name)}"
            >
              Eliminar
            </button>
          </div>
          <span class="card-open-hint" aria-hidden="true">Ver detalle →</span>
        </article>
      `;
}

// The unfiltered newest dives go to `home`; `onChanged()` reloads every
// dashboard section after a dive is saved or deleted.
export function createLogbookView({ getUser, handleUnauthorized, home, notice, openDiveDetail, openEditDiveForm, onChanged }) {
  let focusFirstCardAfterLoad = false; // set by the page buttons (U10)
  const list = document.querySelector("#dives-list");
  const loading = document.querySelector("#dives-loading");
  const empty = document.querySelector("#dives-empty");
  const noResults = document.querySelector("#dives-no-results");
  const message = document.querySelector("#dashboard-message");
  const total = document.querySelector("#dives-total");
  const count = document.querySelector("#dives-count");
  const tabLink = document.querySelector('[data-tab-link="inmersiones"]');
  const pagination = {
    root: document.querySelector("#pagination"),
    previous: document.querySelector("#previous-page"),
    next: document.querySelector("#next-page"),
    label: document.querySelector("#page-label")
  };
  const search = {
    form: document.querySelector("#logbook-search-form"),
    input: document.querySelector("#logbook-search-input"),
    sort: document.querySelector("#logbook-sort"),
    openFilters: document.querySelector("#open-filters"),
    filtersCount: document.querySelector("#filters-count"),
    active: document.querySelector("#active-filters"),
    chips: document.querySelector("#filter-chips"),
    clear: document.querySelector("#clear-filters"),
    noResultsClear: document.querySelector("#no-results-clear")
  };
  const panel = {
    dialog: document.querySelector("#filters-dialog"),
    form: document.querySelector("#filters-form"),
    close: document.querySelector("#close-filters"),
    reset: document.querySelector("#reset-filters")
  };
  const deletion = {
    dialog: document.querySelector("#delete-dialog"),
    name: document.querySelector("#delete-dive-name"),
    message: document.querySelector("#delete-message"),
    cancel: document.querySelector("#cancel-delete-button"),
    confirm: document.querySelector("#confirm-delete-button")
  };
  // The current search, filters, sort and page (logbook-filters.js).
  let filters = filtersFromHash(location.hash);
  let totalPages = 0;
  let deletingDive = null;
  let filterOptions = null;
  let latestRequest = 0;
  let searchTimer = null;
  // While the diver keeps typing, each pause replaces the same history entry.
  let typingEntry = false;

  function showMessage(text, type) {
    setMessage(message, text, type);
  }

  const isDefaultList = () =>
    !hasActiveFilters(filters) && filters.sort === DEFAULT_SORT && filters.page === 1;

  // --- Address and controls -------------------------------------------

  function renderControls() {
    if (!searchTimer && search.input.value.trim() !== (filters.q || "")) {
      search.input.value = filters.q || "";
    }
    search.sort.value = filters.sort;
    const chips = filterChips(filters);
    search.filtersCount.textContent = chips.length;
    search.filtersCount.hidden = chips.length === 0;
    search.openFilters.setAttribute("aria-label", chips.length ? `Filtros (${chips.length} activos)` : "Filtros");
    search.chips.innerHTML = chips.map((chip, index) => `
      <li><button class="filter-chip" type="button" data-chip="${index}" aria-label="Quitar filtro: ${escapeHtml(chip.label)}">
        <span class="filter-chip-label">${escapeHtml(chip.label)}</span><span class="filter-chip-remove" aria-hidden="true">×</span>
      </button></li>`).join("");
    search.active.hidden = !hasActiveFilters(filters);
    // Coming back through the tab keeps the search.
    tabLink?.setAttribute("href", hashForFilters(filters));
  }

  // Shows `next` and records it in the address: a new history entry, or the
  // current one replaced (typing, corrections nobody wants to go back to).
  function navigate(next, { replace = false } = {}) {
    filters = next;
    const hash = hashForFilters(filters);
    if (isLogbookHash(location.hash) && location.hash !== hash) {
      if (replace) history.replaceState(history.state, "", hash);
      else history.pushState(history.state, "", hash);
    }
    renderControls();
    return load({ refreshHome: false });
  }

  // Back/Forward, a bookmark or a link from another view (the map's «near»).
  function handleHashChange() {
    if (!isLogbookHash(location.hash)) return;
    const next = filtersFromHash(location.hash);
    if (sameFilters(next, filters)) return;
    clearTimeout(searchTimer);
    searchTimer = null;
    filters = next;
    renderControls();
    // Signed out: the dashboard loads these filters when it opens.
    if (getUser()) load({ refreshHome: false });
  }

  function applySearch() {
    clearTimeout(searchTimer);
    searchTimer = null;
    const q = search.input.value.trim() || undefined;
    if (q === filters.q) return;
    navigate({ ...filters, q, page: 1 }, { replace: typingEntry });
    typingEntry = true;
  }

  // Focus after a chip is removed: the chip now in its place, else the one
  // before, else «Quitar filtros», else the search box.
  function focusAfterChipRemoval(index) {
    const chips = search.chips.querySelectorAll(".filter-chip");
    const target = chips[Math.min(index, chips.length - 1)]
      || (search.active.hidden ? search.input : search.clear);
    target.focus();
  }

  function clearAll() {
    clearTimeout(searchTimer);
    searchTimer = null;
    navigate({ sort: filters.sort, page: 1 });
    search.input.focus();
  }

  // --- Filters dialog ---------------------------------------------------

  function fillSelect(select, values, current, emptyLabel) {
    const names = [...new Set([...values, ...(current ? [current] : [])])]
      .sort((a, b) => a.localeCompare(b, "es", { sensitivity: "base" }));
    select.innerHTML = `<option value="">${escapeHtml(emptyLabel)}</option>`
      + names.map((name) => `<option>${escapeHtml(name)}</option>`).join("");
    select.value = current || "";
  }

  async function loadFilterOptions() {
    try {
      filterOptions = (await getDiveFilterOptions()).data.filterOptions;
    } catch (error) {
      handleUnauthorized(error);
    }
  }

  function fillFiltersForm() {
    const { elements } = panel.form;
    for (const name of ["from", "to", "minDepth", "maxDepth", "minDuration", "maxDuration"]) {
      elements[name].value = filters[name] ?? "";
    }
    elements.photos.checked = Boolean(filters.photos);
    elements.reflection.checked = Boolean(filters.reflection);
    fillSelect(elements.center, (filterOptions?.centers || []).map(({ name }) => name), filters.center, "Todos los centros");
    fillSelect(elements.buddy, (filterOptions?.buddies || []).map(({ name }) => name), filters.buddy, "Cualquier compañero");
  }

  async function openFiltersPanel() {
    if (!filterOptions) await loadFilterOptions();
    clearFormErrors(panel.form);
    fillFiltersForm();
    panel.dialog.showModal();
  }

  function rangeErrors(form) {
    const errors = [];
    const value = (name) => form.elements[name].value;
    if (value("from") && value("to") && value("from") > value("to")) {
      errors.push(["to", "La fecha final no puede ser anterior a la inicial."]);
    }
    for (const [min, max] of [["minDepth", "maxDepth"], ["minDuration", "maxDuration"]]) {
      if (value(min) !== "" && value(max) !== "" && Number(value(min)) > Number(value(max))) {
        errors.push([max, "El máximo no puede ser menor que el mínimo."]);
      }
    }
    return errors;
  }

  function applyFiltersPanel(event) {
    event.preventDefault();
    if (!validateForm(panel.form, rangeErrors)) return;
    const { elements } = panel.form;
    const read = (name) => elements[name].value.trim() || undefined;
    const number = (name) => (read(name) === undefined ? undefined : Number(read(name)));
    const next = {
      q: filters.q,
      from: read("from"),
      to: read("to"),
      minDepth: number("minDepth"),
      maxDepth: number("maxDepth"),
      minDuration: number("minDuration"),
      maxDuration: number("maxDuration"),
      center: read("center"),
      buddy: read("buddy"),
      photos: elements.photos.checked || undefined,
      reflection: elements.reflection.checked || undefined,
      near: filters.near,
      sort: filters.sort,
      page: 1
    };
    panel.dialog.close();
    navigate(Object.fromEntries(Object.entries(next).filter(([, value]) => value !== undefined)));
  }

  function resetFiltersPanel() {
    panel.form.reset();
    clearFormErrors(panel.form);
    panel.form.elements.center.value = "";
    panel.form.elements.buddy.value = "";
  }

  // --- List -------------------------------------------------------------

  // Without a new history entry: used after saving and deleting.
  function setPage(page) {
    filters = { ...filters, page };
    if (isLogbookHash(location.hash)) history.replaceState(history.state, "", hashForFilters(filters));
    renderControls();
  }

  function resetPage() {
    setPage(1);
  }

  function renderDives(dives, logbookTotal) {
    list.replaceChildren();
    // Cards drawn while offline must start disabled too.
    queueMicrotask(applyOfflineMode);
    empty.hidden = logbookTotal > 0;
    noResults.hidden = dives.length > 0 || logbookTotal === 0;
    if (dives.length === 0) return;
    list.innerHTML = dives.map(diveCard).join("");
  }

  function renderCount(meta, logbookTotal) {
    if (!logbookTotal) {
      count.textContent = "";
    } else if (hasActiveFilters(filters)) {
      count.textContent = `${meta.total} de ${countLabel(logbookTotal, "inmersión", "inmersiones")}`;
    } else {
      count.textContent = countLabel(logbookTotal, "inmersión", "inmersiones");
    }
  }

  function renderPagination(meta) {
    totalPages = meta.totalPages;
    pagination.root.hidden = meta.totalPages <= 1;
    pagination.label.textContent = `Página ${meta.page} de ${meta.totalPages}`;
    pagination.previous.disabled = meta.page <= 1;
    pagination.next.disabled = meta.page >= meta.totalPages;
  }

  // A page button that just became disabled would drop focus to <body>.
  function keepPaginationFocus() {
    const focused = document.activeElement;
    if (focused !== pagination.previous && focused !== pagination.next) return;
    if (!focused.disabled) return;
    const other = focused === pagination.next ? pagination.previous : pagination.next;
    (other.disabled || pagination.root.hidden ? search.input : other).focus();
  }

  async function refreshHome() {
    try {
      home.render((await getDives(1, HOME_SIZE)).data.dives);
    } catch (_error) {
      // The logbook request reports the failure.
    }
  }

  // `refreshHome` is false when only the search changed: Inicio and the
  // filter options cannot have changed then.
  async function load({ refreshHome: refreshOthers = true } = {}) {
    const request = ++latestRequest;
    const firstLoad = list.children.length === 0;
    if (firstLoad) {
      loading.hidden = false;
      list.hidden = true;
      empty.hidden = true;
      noResults.hidden = true;
    }
    list.setAttribute("aria-busy", "true");
    showMessage("");
    if (refreshOthers) {
      filterOptions = null;
      if (!isDefaultList()) refreshHome();
    }

    try {
      const response = await searchDives(apiQuery(filters, PAGE_SIZE));
      if (request !== latestRequest) return;
      const { dives } = response.data;
      const { meta } = response;
      // A page past the end (the last dive of it was deleted elsewhere).
      if (!dives.length && meta.total > 0 && filters.page > meta.totalPages) {
        navigate({ ...filters, page: meta.totalPages }, { replace: true });
        return;
      }
      const logbookTotal = meta.logbookTotal ?? meta.total;
      renderDives(dives, logbookTotal);
      renderPagination(meta);
      renderCount(meta, logbookTotal);
      total.textContent = logbookTotal;
      if (isDefaultList()) home.render(dives.slice(0, HOME_SIZE));
      if (!hasActiveFilters(filters) && filters.sort === DEFAULT_SORT) {
        updateOfflineSnapshot({ dives, meta }, getUser());
      }
      if (focusFirstCardAfterLoad) focusFirstCard();
      else keepPaginationFocus();
    } catch (error) {
      if (request !== latestRequest) return;
      if (handleUnauthorized(error)) return;
      const cached = readOfflineSnapshot();
      if (cached?.dives) {
        setOffline(true);
        renderDives(cached.dives, cached.meta?.logbookTotal ?? cached.meta?.total ?? cached.dives.length);
        renderPagination(cached.meta || { page: 1, totalPages: 1 });
        count.textContent = "";
        home.render(cached.dives);
        showMessage(hasActiveFilters(filters)
          ? "Sin conexión: la búsqueda necesita conexión. Se muestra la última copia sincronizada, sin filtrar."
          : "Mostrando la última copia sincronizada. La edición requiere conexión.", "success");
      } else {
        showMessage("No se pudieron cargar las inmersiones.");
      }
    } finally {
      if (request === latestRequest) {
        loading.hidden = true;
        list.hidden = false;
        list.removeAttribute("aria-busy");
        home.markLoaded();
      }
    }
  }

  // After a save or delete the list is re-rendered and the card that opened
  // the dialog is gone, so focus would fall to <body>. Move it to the
  // matching card control, else the card now in the same position, else the
  // list heading.
  function restoreFocus(selector, index = 0) {
    if (document.activeElement && document.activeElement !== document.body) return;
    const cards = list.querySelectorAll(".dive-card");
    const card = cards[Math.min(index, cards.length - 1)];
    const target = (selector && list.querySelector(selector))
      || (card && (card.tabIndex >= 0 ? card : card.querySelector("button")))
      || document.querySelector("#inmersiones-title");
    if (!target) return;
    if (target.tabIndex < 0 && !target.hasAttribute("tabindex")) target.setAttribute("tabindex", "-1");
    target.focus();
  }

  // Called by the dive form once its dialog has closed.
  async function afterSave({ isEditing, savedId }) {
    await onChanged();
    if (isEditing) restoreFocus(`[data-action="edit"][data-dive-id="${CSS.escape(String(savedId))}"]`);
    notice.show(isEditing ? "Inmersión actualizada correctamente." : "Inmersión añadida a tu bitácora.");
  }

  function openDeleteDialog(id, name) {
    deletingDive = { id, name };
    deletion.name.textContent = name;
    setMessage(deletion.message, "");
    deletion.dialog.showModal();
  }

  async function handleDelete() {
    if (!deletingDive) return;

    deletion.confirm.disabled = true;
    deletion.confirm.classList.add("is-loading");
    deletion.cancel.disabled = true;
    setMessage(deletion.message, "");

    const cardIndex = [...list.querySelectorAll(".dive-card")]
      .findIndex((card) => card.dataset.diveId === String(deletingDive.id));

    try {
      await deleteDive(deletingDive.id);
      deletion.dialog.close();
      // The last card of a later page is gone: show the previous page.
      if (filters.page > 1 && list.children.length === 1) setPage(filters.page - 1);
      await onChanged();
      restoreFocus(null, Math.max(cardIndex, 0));
      notice.show("Inmersión eliminada de tu bitácora.");
    } catch (error) {
      if (handleUnauthorized(error)) return;
      setMessage(deletion.message, "No se pudo eliminar la inmersión.");
    } finally {
      deletion.confirm.disabled = false;
      deletion.confirm.classList.remove("is-loading");
      deletion.cancel.disabled = false;
    }
  }

  function handleListClick(event) {
    const button = event.target.closest("[data-action]");
    if (!button) {
      const card = event.target.closest(".dive-card");
      if (card) openDiveDetail(card.dataset.diveId);
      return;
    }
    if (button.dataset.action === "edit") openEditDiveForm(button.dataset.diveId);
    if (button.dataset.action === "delete") openDeleteDialog(button.dataset.diveId, button.dataset.diveName);
  }

  list.addEventListener("click", handleListClick);
  deletion.cancel.addEventListener("click", () => deletion.dialog.close());
  deletion.confirm.addEventListener("click", handleDelete);
  guardDialogClose(deletion.dialog, { isBusy: () => deletion.confirm.disabled });
  // One `close` listener holds the cleanup, whatever closed the dialog.
  deletion.dialog.addEventListener("close", () => { deletingDive = null; });
  // A new page starts at its first card (U10). Without this, «Siguiente» on
  // the last page is disabled with focus inside and focus falls to <body>.
  function goToPage(page) {
    focusFirstCardAfterLoad = true;
    navigate({ ...filters, page });
  }
  function focusFirstCard() {
    focusFirstCardAfterLoad = false;
    const first = list.querySelector(".dive-card .dive-open");
    const target = first || document.querySelector("#inmersiones-title");
    if (!first && !target.hasAttribute("tabindex")) target.setAttribute("tabindex", "-1");
    target.focus();
  }
  pagination.previous.addEventListener("click", () => {
    if (filters.page > 1) goToPage(filters.page - 1);
  });
  pagination.next.addEventListener("click", () => {
    if (filters.page < totalPages) goToPage(filters.page + 1);
  });

  window.addEventListener("hashchange", handleHashChange);
  window.addEventListener("popstate", handleHashChange);
  search.input.addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(applySearch, SEARCH_DELAY_MS);
  });
  search.input.addEventListener("blur", () => { typingEntry = false; });
  // Enter submits the form natively (and IME-safely, see TD-045).
  search.form.addEventListener("submit", (event) => {
    event.preventDefault();
    applySearch();
    typingEntry = false;
  });
  search.sort.addEventListener("change", () => {
    navigate({ ...filters, sort: search.sort.value, page: 1 });
  });
  search.openFilters.addEventListener("click", openFiltersPanel);
  search.chips.addEventListener("click", (event) => {
    const chip = event.target.closest("[data-chip]");
    if (!chip) return;
    const index = Number(chip.dataset.chip);
    navigate(withoutFilters(filters, filterChips(filters)[index].keys));
    focusAfterChipRemoval(index);
  });
  search.clear.addEventListener("click", clearAll);
  search.noResultsClear.addEventListener("click", clearAll);
  panel.form.addEventListener("submit", applyFiltersPanel);
  panel.close.addEventListener("click", () => panel.dialog.close());
  panel.reset.addEventListener("click", resetFiltersPanel);
  renderControls();

  // Only a list filtered by «Con reflexión» depends on the journal. Redrawing
  // it otherwise would replace the card the detail dialog returns focus to.
  function reflectionChanged() {
    return filters.reflection ? load() : undefined;
  }

  return { load, resetPage, restoreFocus, afterSave, showMessage, reflectionChanged };
}
