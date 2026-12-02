// Aprendizaje: what the learning journal says, built only from the dives the
// API already returns with their reflection (GET /dives). Pure functions, so
// the grouping and the markup can be tested without a page. The wording
// describes; it never scores or compares (TD-022).

import { COMFORT_LABELS } from "./dive-labels.js?v=20261126-2";
import { countLabel, escapeHtml, formatDate } from "./text.js?v=20261126-2";

export const COMFORT_ORDER = ["comfortable", "mixed", "challenging"];

// The timeline shows the most recent reflections, oldest first, as before.
export const TIMELINE_SIZE = 8;
export const SKILLS_SHOWN = 8;

const clean = (value) => (typeof value === "string" ? value.trim() : "");

function hasContent(reflection) {
  return Boolean(reflection) && ["wentWell", "improveNext", "practicedSkill", "comfort", "incidents", "nextGoal"]
    .some((key) => clean(reflection[key]));
}

// Newest first (same order as the logbook: date, then id).
export function reflectionsFromDives(dives = []) {
  return dives
    .filter((dive) => hasContent(dive.reflection))
    .map((dive) => ({
      diveId: dive.id,
      date: dive.date,
      diveName: dive.name,
      practicedSkill: clean(dive.reflection.practicedSkill),
      comfort: COMFORT_ORDER.includes(dive.reflection.comfort) ? dive.reflection.comfort : null,
      nextGoal: clean(dive.reflection.nextGoal)
    }))
    .sort((a, b) => (a.date === b.date ? b.diveId - a.diveId : a.date < b.date ? 1 : -1));
}

// Skills written the same way except for case or spaces count as one; the
// most recent spelling is the one shown.
function groupSkills(reflections) {
  const skills = new Map();
  for (const item of reflections) {
    if (!item.practicedSkill) continue;
    const key = item.practicedSkill.toLocaleLowerCase("es").replace(/\s+/g, " ");
    const skill = skills.get(key) || { name: item.practicedSkill, total: 0, lastDate: item.date };
    skill.total += 1;
    skills.set(key, skill);
  }
  return [...skills.values()].sort((a, b) => b.total - a.total || (a.lastDate < b.lastDate ? 1 : -1));
}

export function summarizeLearning(dives = [], totalDives = dives.length) {
  const reflections = reflectionsFromDives(dives);
  const comfort = Object.fromEntries(COMFORT_ORDER.map((key) => [key, 0]));
  reflections.forEach((item) => { if (item.comfort) comfort[item.comfort] += 1; });
  return {
    totalDives,
    reflections,
    skills: groupSkills(reflections),
    comfort,
    goals: reflections.filter((item) => item.nextGoal),
    timeline: reflections.slice(0, TIMELINE_SIZE).reverse()
  };
}

// --- Markup ------------------------------------------------------------

const written = (item) => `${escapeHtml(item.diveName)} · ${escapeHtml(formatDate(item.date))}`;

export function goalsMarkup(goals) {
  if (!goals.length) {
    return '<p class="frequency-empty">Cuando anotes un próximo objetivo en una reflexión, aparecerá aquí.</p>';
  }
  const [current, ...previous] = goals;
  const earlier = previous.slice(0, 3).map((item) => `
      <li><p>${escapeHtml(item.nextGoal)}</p><small>${written(item)}</small></li>`).join("");
  return `
    <blockquote class="learning-goal">
      <p>${escapeHtml(current.nextGoal)}</p>
      <footer>Escrito tras ${written(current)}</footer>
    </blockquote>
    ${earlier ? `<h4>Objetivos anteriores</h4><ol class="learning-goal-list">${earlier}</ol>` : ""}`;
}

export function skillsMarkup(skills) {
  if (!skills.length) {
    return '<p class="frequency-empty">Anota qué habilidad practicaste en tus reflexiones para reunirlas aquí.</p>';
  }
  const shown = skills.slice(0, SKILLS_SHOWN);
  const more = skills.length - shown.length;
  return `<ol class="learning-skills">${shown.map((skill) => `
      <li><span>${escapeHtml(skill.name)}</span><strong>${escapeHtml(countLabel(skill.total, "vez", "veces"))}</strong></li>`).join("")}</ol>${
    more > 0 ? `<p class="learning-more">Y ${escapeHtml(countLabel(more, "habilidad más", "habilidades más"))}.</p>` : ""}`;
}

export function comfortMarkup(comfort) {
  const total = COMFORT_ORDER.reduce((sum, key) => sum + comfort[key], 0);
  if (!total) {
    return '<p class="frequency-empty">Indica cómo te sentiste en tus reflexiones para verlo aquí.</p>';
  }
  return `<ul class="learning-comfort">${COMFORT_ORDER.map((key) => `
      <li data-comfort="${key}">
        <span>${escapeHtml(COMFORT_LABELS[key])}</span>
        <span class="learning-comfort-bar" aria-hidden="true"><i style="--value:${Math.round(comfort[key] / total * 100)}%"></i></span>
        <strong>${escapeHtml(countLabel(comfort[key], "reflexión", "reflexiones"))}</strong>
      </li>`).join("")}</ul>`;
}

// Moved from Estadísticas: one entry per reflection, oldest first.
export function timelineMarkup(items) {
  if (!items.length) return '<p class="frequency-empty">Añade una reflexión desde el detalle de una inmersión.</p>';
  return items.map((item) => `
      <article class="reflection-moment">
        <time datetime="${escapeHtml(item.date)}">${escapeHtml(formatDate(item.date))}</time>
        <div><strong>${escapeHtml(item.diveName)}</strong>
          ${item.practicedSkill ? `<span>Practiqué: ${escapeHtml(item.practicedSkill)}</span>` : ""}
          ${item.comfort ? `<span>${escapeHtml(COMFORT_LABELS[item.comfort])}</span>` : ""}
          ${item.nextGoal ? `<p>Próximo objetivo: ${escapeHtml(item.nextGoal)}</p>` : ""}
        </div>
      </article>`).join("");
}
