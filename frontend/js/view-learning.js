// Aprendizaje tab: a summary of the learning journal (reflections written in
// each dive's detail) and its timeline, which used to live in Estadísticas.
// It reads the same GET /dives the logbook uses, every page, only when the
// tab is opened (or refreshed while it has been opened), so the rest of the
// dashboard does not wait for it.

import { getDives } from "./api.js?v=20261126-2";
import { isNetworkError } from "./offline.js?v=20261126-2";
import { comfortMarkup, goalsMarkup, skillsMarkup, summarizeLearning, timelineMarkup } from "./learning-summary.js?v=20261129-1";
import { countLabel } from "./text.js?v=20261126-2";

const PAGE_SIZE = 100; // the API's maximum
const MAX_PAGES = 50;

async function fetchAllDives() {
  const dives = [];
  let total = 0;
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const response = await getDives(page, PAGE_SIZE);
    dives.push(...response.data.dives);
    total = response.meta?.total ?? dives.length;
    if (page >= (response.meta?.totalPages ?? 1)) break;
  }
  return { dives, total };
}

export function createLearningView({ handleUnauthorized, isVisible }) {
  const loading = document.querySelector("#learning-loading");
  const empty = document.querySelector("#learning-empty");
  const emptyText = document.querySelector("#learning-empty-text");
  const error = document.querySelector("#learning-error");
  const content = document.querySelector("#learning-content");
  const figures = {
    reflections: document.querySelector("#learning-reflections"),
    reflectionsNote: document.querySelector("#learning-reflections-note"),
    skills: document.querySelector("#learning-skills-total"),
    goals: document.querySelector("#learning-goals-total")
  };
  const goals = document.querySelector("#learning-goals");
  const skills = document.querySelector("#learning-skills");
  const comfort = document.querySelector("#learning-comfort");
  const timeline = document.querySelector("#reflection-evolution");
  // Whether the shown data is current (or being fetched): set when a load
  // starts, cleared when it fails or something changes off screen.
  let current = false;
  let request = 0;

  function render(summary) {
    const hasReflections = summary.reflections.length > 0;
    empty.hidden = hasReflections;
    content.hidden = !hasReflections;
    if (!hasReflections) {
      emptyText.textContent = summary.totalDives
        ? "Abre cualquier inmersión de tu bitácora y escribe qué practicaste, cómo te sentiste y qué quieres probar la próxima vez. Aquí verás cómo evoluciona tu experiencia."
        : "Cuando registres tu primera inmersión, podrás escribir una reflexión en su ficha. Aquí verás cómo evoluciona tu experiencia.";
      return;
    }
    figures.reflections.textContent = summary.reflections.length;
    figures.reflectionsNote.textContent = `de ${countLabel(summary.totalDives, "inmersión", "inmersiones")}`;
    figures.skills.textContent = summary.skills.length;
    figures.goals.textContent = summary.goals.length;
    goals.innerHTML = goalsMarkup(summary.goals);
    skills.innerHTML = skillsMarkup(summary.skills);
    comfort.innerHTML = comfortMarkup(summary.comfort);
    timeline.innerHTML = timelineMarkup(summary.timeline);
  }

  async function load() {
    const id = ++request;
    current = true;
    loading.hidden = false;
    error.hidden = true;
    try {
      const { dives, total } = await fetchAllDives();
      if (id !== request) return;
      render(summarizeLearning(dives, total));
    } catch (failure) {
      if (id !== request) return;
      current = false;
      if (handleUnauthorized(failure)) return;
      error.textContent = isNetworkError(failure)
        ? "Sin conexión: tu diario de aprendizaje se mostrará al recuperar la conexión."
        : "No se pudo leer tu diario de aprendizaje en este momento.";
      error.hidden = false;
    } finally {
      if (id === request) loading.hidden = true;
    }
  }

  return {
    load,
    // The first visit loads; later visits keep what is shown.
    show() {
      if (!current) load();
    },
    // After a change elsewhere (new reflection, deleted dive, «Actualizar»):
    // reload now if the tab is on screen, otherwise on the next visit.
    refresh() {
      if (isVisible()) load();
      else current = false;
    },
    // Signing out: forget the data and drop any answer still on its way.
    reset() {
      request += 1;
      current = false;
      loading.hidden = true;
    }
  };
}
