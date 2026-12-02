import test from "node:test";
import assert from "node:assert/strict";
import {
  comfortMarkup,
  goalsMarkup,
  reflectionsFromDives,
  skillsMarkup,
  summarizeLearning,
  timelineMarkup
} from "../js/learning-summary.js";

const dive = (id, date, reflection, name = `Inmersión ${id}`) => ({ id, date, name, reflection });

const dives = [
  dive(1, "2026-05-01", { practicedSkill: "Flotabilidad", comfort: "challenging", nextGoal: "Bajar el lastre" }),
  dive(2, "2026-06-01", null),
  dive(3, "2026-07-01", { practicedSkill: " flotabilidad ", comfort: "comfortable", nextGoal: "" }),
  dive(4, "2026-07-01", { practicedSkill: "Navegación", comfort: "comfortable", nextGoal: "Seguir el rumbo" }),
  dive(5, "2026-08-01", { wentWell: "", improveNext: "  ", practicedSkill: null, comfort: null, incidents: null, nextGoal: null })
];

test("only dives with something written count, newest first", () => {
  const items = reflectionsFromDives(dives);
  assert.deepEqual(items.map((item) => item.diveId), [4, 3, 1]);
  assert.equal(items[1].practicedSkill, "flotabilidad");
});

test("the summary groups skills, counts comfort and lists goals", () => {
  const summary = summarizeLearning(dives, 5);
  assert.equal(summary.totalDives, 5);
  assert.equal(summary.reflections.length, 3);
  assert.deepEqual(summary.skills.map(({ name, total }) => [name, total]), [["flotabilidad", 2], ["Navegación", 1]]);
  assert.deepEqual(summary.comfort, { comfortable: 2, mixed: 0, challenging: 1 });
  assert.deepEqual(summary.goals.map((item) => item.nextGoal), ["Seguir el rumbo", "Bajar el lastre"]);
  // Timeline: the latest reflections, oldest first.
  assert.deepEqual(summary.timeline.map((item) => item.diveId), [1, 3, 4]);
});

test("the timeline keeps only the eight most recent reflections", () => {
  const many = Array.from({ length: 11 }, (_, index) => dive(index + 1, `2026-01-${String(index + 1).padStart(2, "0")}`, { practicedSkill: `S${index}` }));
  const { timeline } = summarizeLearning(many);
  assert.equal(timeline.length, 8);
  assert.equal(timeline[0].diveId, 4);
  assert.equal(timeline.at(-1).diveId, 11);
});

test("an empty journal gives friendly texts, not empty boxes", () => {
  const summary = summarizeLearning([dive(1, "2026-01-01", null)], 1);
  assert.equal(summary.reflections.length, 0);
  assert.match(goalsMarkup(summary.goals), /próximo objetivo/);
  assert.match(skillsMarkup(summary.skills), /habilidad/);
  assert.match(comfortMarkup(summary.comfort), /cómo te sentiste/);
  assert.match(timelineMarkup(summary.timeline), /Añade una reflexión/);
});

test("the markup escapes what the diver wrote", () => {
  const summary = summarizeLearning([dive(1, "2026-01-01", { practicedSkill: "<b>x</b>", nextGoal: "<img src=x>", comfort: "mixed" }, "<script>")]);
  const html = goalsMarkup(summary.goals) + skillsMarkup(summary.skills) + timelineMarkup(summary.timeline);
  assert.doesNotMatch(html, /<b>|<img|<script>/);
  assert.match(comfortMarkup(summary.comfort), /--value:100%/);
});

test("goals show the current one first and up to three earlier ones", () => {
  const goals = summarizeLearning(Array.from({ length: 6 }, (_, index) => dive(index + 1, `2026-02-0${index + 1}`, { nextGoal: `Objetivo ${index + 1}` }))).goals;
  const html = goalsMarkup(goals);
  assert.match(html, /<blockquote class="learning-goal">\s*<p>Objetivo 6<\/p>/);
  assert.equal((html.match(/<li>/g) || []).length, 3);
});

test("more than eight skills end with how many are left", () => {
  const skills = summarizeLearning(Array.from({ length: 10 }, (_, index) => dive(index + 1, "2026-03-01", { practicedSkill: `Habilidad ${index}` }))).skills;
  assert.match(skillsMarkup(skills), /Y 2 habilidades más\./);
});
