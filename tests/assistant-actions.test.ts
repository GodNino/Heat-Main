import { test } from "node:test";
import assert from "node:assert/strict";
import { addDays, cardSummary, checkTraining, messageCard, noticeCard, trainingCard, weeklyText, whenText, zonedIso, type TrainingFacts, type TrainingInput } from "../lib/assistant-actions.ts";

const TZ = "America/New_York";

test("a wall-clock time in the restaurant's zone becomes the right moment, also across daylight saving", () => {
  assert.equal(zonedIso("2026-12-24", "13:00", TZ), "2026-12-24T18:00:00.000Z");
  assert.equal(zonedIso("2026-07-04", "13:00", TZ), "2026-07-04T17:00:00.000Z");
  assert.equal(zonedIso("2026-12-25", "00:00", TZ), "2026-12-25T05:00:00.000Z");
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
});

test("dates read in the manager's language", () => {
  const from = zonedIso("2026-12-24", "13:00", TZ), to = zonedIso("2026-12-24", "15:00", TZ);
  assert.match(whenText(from, to, TZ, "en"), /^Thursday, Dec 24 · 1:00\sPM – 3:00\sPM$/);
  assert.match(whenText(from, to, TZ, "es"), /^Jueves, 24 de dic/);
  assert.equal(weeklyText(1, null, null, "en"), "Every Monday · all day");
  assert.equal(weeklyText(1, null, null, "es"), "Todos los lunes · todo el día");
});

const base = {title: "Entrenamiento FOH", day: "2026-12-24", start: "13:00", end: "", audience: "foh", positions: [], user_ids: [], place: "", note: ""};

test("a training without a length gets two hours and says so; bad input is explained to the assistant", () => {
  const t = checkTraining(base, "2026-12-18") as TrainingInput;
  assert.equal(t.end, "15:00");
  assert.equal(t.assumedLength, true);
  assert.equal(typeof checkTraining({...base, day: "2026-12-17"}, "2026-12-18"), "string");
  assert.equal(typeof checkTraining({...base, start: "1 pm"}, "2026-12-18"), "string");
  assert.equal(typeof checkTraining({...base, end: "12:00"}, "2026-12-18"), "string");
  assert.equal(typeof checkTraining({...base, audience: "people"}, "2026-12-18"), "string");
  assert.equal((checkTraining({...base, start: "23:00"}, "2026-12-18") as TrainingInput).end, "23:59");
});

const facts = (over: Partial<TrainingFacts> = {}): TrainingFacts => ({
  invited: [{id: "n", name: "Nina"}, {id: "m", name: "Marco"}, {id: "c", name: "Carla"}],
  offApproved: new Set(["c"]), offPending: new Set(), unavailable: new Set(), onShift: new Set(),
  weekHours: new Map([["n", 30], ["m", 41]]), weeklyLimit: 40, ...over,
});

test("the training card leaves out who has the day off and warns about overtime, by code", () => {
  const card = trainingCard(checkTraining(base, "2026-12-18") as TrainingInput, facts(), TZ, "en");
  assert.ok(typeof card !== "string");
  assert.equal(card.run.kind, "training");
  if (card.run.kind !== "training") return;
  assert.deepEqual(card.run.people, ["n", "m"]);
  assert.equal(card.run.row.starts_at, "2026-12-24T18:00:00.000Z");
  assert.equal(card.run.row.ends_at, "2026-12-24T20:00:00.000Z");
  assert.deepEqual(card.people, [{name: "Nina"}, {name: "Marco"}, {name: "Carla", out: true}]);
  const text = card.warnings.map(w => w.text).join(" | ");
  assert.match(text, /2 hours/);
  assert.match(text, /left out: Carla/);
  assert.match(text, /Marco would reach 41 h/);
  assert.doesNotMatch(text, /Nina would/);
  assert.equal(card.warnings.at(-1)?.tone, "ok");
  assert.ok(card.facts.some(f => f.label === "For" && f.value === "Front of house · 2 people"));
});

test("a training nobody can go to is not shown", () => {
  assert.equal(typeof trainingCard(checkTraining(base, "2026-12-18") as TrainingInput, facts({offApproved: new Set(["n", "m", "c"])}), TZ, "en"), "string");
});

test("the training card speaks Spanish", () => {
  const card = trainingCard(checkTraining({...base, end: "14:30"}, "2026-12-18") as TrainingInput, facts({onShift: new Set(["n"])}), TZ, "es");
  assert.ok(typeof card !== "string");
  const text = card.warnings.map(w => w.text).join(" | ");
  assert.match(text, /Tienen el día libre aprobado/);
  assert.match(text, /Ya tienen turno a esa hora: Nina/);
  assert.ok(card.facts.some(f => f.value === "Pagas · 1.5 h por persona"));
});

test("a notice leaves the dashboards the day after its date", () => {
  const card = noticeCard({title: "Fiesta de Navidad", body: "¡Los esperamos!", day: "2026-12-21", time: "13:00", phones: true}, "2026-12-18", new Date("2026-12-18T15:00:00Z"), TZ, "es");
  assert.ok(typeof card !== "string");
  assert.equal(card.run.kind, "notice");
  if (card.run.kind !== "notice") return;
  assert.equal(card.run.row.event_at, "2026-12-21T18:00:00.000Z");
  assert.equal(card.run.row.expires_at, "2026-12-22T05:00:00.000Z");
  assert.equal(card.run.phones, true);
  assert.equal(typeof noticeCard({title: "x", body: "", day: "", time: "13:00", phones: true}, "2026-12-18", new Date(), TZ, "en"), "string");
  const undated = noticeCard({title: "New menu", body: "", day: "", time: "", phones: false}, "2026-12-18", new Date("2026-12-18T15:00:00Z"), TZ, "en");
  assert.ok(typeof undated !== "string" && undated.run.kind === "notice" && undated.run.row.expires_at === "2026-12-25T15:00:00.000Z" && undated.run.row.event_at === null);
});

test("a message goes only to someone on the team, never to the manager", () => {
  const team = [{user_id: "n", name: "Nina"}, {user_id: "me", name: "Diego"}];
  assert.equal(typeof messageCard({user_id: "x", text: "hi"}, team, "me"), "string");
  assert.equal(typeof messageCard({user_id: "me", text: "hi"}, team, "me"), "string");
  assert.equal(typeof messageCard({user_id: "n", text: "  "}, team, "me"), "string");
  const card = messageCard({user_id: "n", text: "Llega a las 4, por favor"}, team, "me");
  assert.ok(typeof card !== "string");
  assert.deepEqual(card.run, {kind: "message", to: "n", body: "Llega a las 4, por favor"});
});

test("the conversation tells the assistant what each card said and what happened", () => {
  const card = messageCard({user_id: "n", text: "Hola"}, [{user_id: "n", name: "Nina"}], "me");
  assert.ok(typeof card !== "string");
  assert.equal(cardSummary(card, "done"), "[Card shown: Private message \"Nina\". Send to: Nina; Message: Hola. Status: confirmed and done.]");
});
