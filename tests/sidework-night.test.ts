// The side work HEAT prepares every day for the manager to approve (lib/sidework-plan.ts, planNight).
import { test } from "node:test";
import assert from "node:assert/strict";
import { canDo, jobFor, nightRole, planNight, type NightJob, type OnShift } from "../lib/sidework-plan.ts";

const at = (name: string, position: string, hour = 16): OnShift => ({user_id: name.toLowerCase(), name, shift_position: position, starts_at: new Date(2026, 11, 29, hour).toISOString()});
const servers = ["Ana", "Ben", "Cleo", "Dan"].map(n => at(n, "Server"));
const sas = ["Eva", "Fay", "Gus"].map(n => at(n, "Server Assistant"));
const make = (phase: NightJob["phase"], who: "server" | "sa" | "both", n: number): NightJob[] => Array.from({length: n}, (_, i) => ({key: `${phase}-${who}-${i}`, phase, for: who === "both" ? ["server", "sa"] : [who], rule: "one" as const}));
const jobs = [...make("opening", "server", 4), ...make("opening", "sa", 5), ...make("during", "both", 5), ...make("closing", "server", 4), ...make("closing", "sa", 3)];
const partOf = (plan: {key: string; user_id: string}[], id: string, phase: string) => plan.filter(g => g.user_id === id && g.key.startsWith(phase)).length;

test("everyone gets something before, during and after", () => {
  const plan = planNight(jobs, [...servers, ...sas], "2026-12-29");
  for (const p of [...servers, ...sas]) for (const phase of ["opening", "during", "closing"]) assert.ok(partOf(plan, p.user_id, phase) >= 1, `${p.name} has nothing ${phase}`);
  // Every job has somebody, and only during reminders are shared.
  for (const j of jobs) assert.ok(plan.some(g => g.key === j.key), `${j.key} was left out`);
  for (const j of jobs.filter(x => x.phase !== "during")) assert.equal(plan.filter(g => g.key === j.key).length, 1);
  // Five S.A. jobs for three S.A.s: nobody gets three.
  assert.ok(sas.every(p => partOf(plan, p.user_id, "opening") <= 2));
});

test("a server's jobs never go to an S.A., nor the other way round", () => {
  const plan = planNight(jobs, [...servers, ...sas], "2026-12-29");
  const isServer = new Set(servers.map(p => p.user_id));
  for (const g of plan) if (/-server-/.test(g.key)) assert.ok(isServer.has(g.user_id)); else if (/-sa-/.test(g.key)) assert.ok(!isServer.has(g.user_id));
});

test("it changes every day: nobody repeats yesterday's side work", () => {
  let history: {key: string; user_id: string; day: string}[] = [];
  for (let d = 1; d <= 20; d++) {
    const day = `2026-12-${String(d).padStart(2, "0")}`;
    const plan = planNight(jobs, [...servers, ...sas], day, history);
    const yesterday = history.filter(h => h.day === `2026-12-${String(d - 1).padStart(2, "0")}`);
    // S.A.s have five opening jobs for three people, still no repeats.
    assert.deepEqual(plan.filter(g => yesterday.some(h => h.key === g.key && h.user_id === g.user_id)), [], day);
    history = [...history, ...plan.map(g => ({...g, day}))].slice(-200);
  }
});

test("the same day gives the same answer every time", () => {
  assert.deepEqual(planNight(jobs, [...servers, ...sas], "2026-12-29"), planNight(jobs, [...servers, ...sas].reverse(), "2026-12-29"));
});

test("everyone and closer jobs follow Setup; nobody on is fine", () => {
  const late = [...servers, at("Zed", "Server", 18)];
  const plan = planNight([{key: "all", phase: "closing", for: ["server"], rule: "all"}, {key: "lock", phase: "closing", for: ["server"], rule: "closer"}], late, "2026-12-29");
  assert.equal(plan.filter(g => g.key === "all").length, 5);
  assert.deepEqual(plan.filter(g => g.key === "lock").map(g => g.user_id), ["zed"]);
  assert.deepEqual(planNight(jobs, [], "2026-12-29"), []);
  assert.deepEqual(planNight([], servers, "2026-12-29"), []);
});

test("with fewer jobs than people, whoever has less gets the next one", () => {
  const plan = planNight([...make("opening", "server", 2), ...make("closing", "server", 2)], servers, "2026-12-29");
  for (const p of servers) assert.equal(plan.filter(g => g.user_id === p.user_id).length, 1, p.name);
});

test("runners get none on their own", () => {
  assert.equal(nightRole("Food Runner"), null);
  assert.equal(nightRole("Server"), "server");
  assert.equal(nightRole("Server Assistant"), "sa");
  assert.equal(nightRole("Runner", {sa_positions: ["Runner"]}), "sa", "a restaurant that saved it decides");
});

test("a job can be for any position, and several at once", () => {
  const runner = at("Mia", "Food Runner"), host = at("Hal", "Hostess"), chef = at("Sam", "Sushi Chef");
  const team = [...servers, ...sas, runner, host, chef];
  const list: NightJob[] = [...jobs.filter(j => j.phase !== "during"), {key: "stand", phase: "opening", for: ["host"]}, {key: "trays", phase: "opening", for: ["server", "runner"]},
    ...["coffee", "water"].map(key => ({key, phase: "during" as const, for: ["server", "sa"]})), {key: "pass", phase: "during", for: ["runner"]}, {key: "menus", phase: "during", for: ["server", "host"]}];
  const plan = planNight(list, team, "2026-12-29");
  const has = (key: string) => plan.filter(g => g.key === key).map(g => g.user_id);
  assert.deepEqual(has("stand"), ["hal"]);
  assert.deepEqual(has("trays"), ["mia"], "every server already has something before service");
  assert.deepEqual(has("pass"), ["mia"]);
  assert.ok(has("menus").includes("hal"));
  for (const p of [...servers, ...sas]) assert.equal(plan.filter(g => g.user_id === p.user_id && ["coffee", "water", "menus"].includes(g.key)).length, 1, `${p.name}'s reminder`);
  assert.equal(plan.filter(g => g.user_id === "sam").length, 0, "nothing for the kitchen");
});

test("a job without a list keeps meaning what it meant", () => {
  assert.deepEqual(jobFor({phase: "opening", role: "sa", positions: []}), ["sa"]);
  assert.deepEqual(jobFor({phase: "during", role: "server"}), ["server", "sa"]);
  assert.deepEqual(jobFor({phase: null, role: null}), []);
  assert.deepEqual(jobFor({phase: "during", role: "server", positions: ["host"]}), ["host"]);
  assert.ok(canDo(["sa"], "Runner", {sa_positions: ["Runner"]}) && canDo(["runner"], "Runner", {sa_positions: ["Runner"]}));
  assert.ok(canDo(["server"], "Captain", {server_positions: ["Captain"]}) && !canDo(["server"], "Host"));
});
