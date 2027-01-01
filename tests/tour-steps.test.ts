import { test } from "node:test";
import assert from "node:assert/strict";
import { SANDBOX, tourSteps } from "../lib/tour-steps.ts";
import { translateText } from "../lib/i18n-es.ts";
import { mayOpen } from "../lib/last-screen.ts";

const ALL = ["library", "words", "standards", "preshift", "team", "schedule_foh", "schedule_boh"];
const SETS = [[], ALL, ["preshift"], ["team"], ["library"], ["schedule_foh"]];
const PLACES = ["Osaka - Miami", "Sandbox - Osaka Miami"];

test("nobody's tour goes to a screen they can't open", () => {
  for (const access of SETS) for (const step of tourSteps({access, demo: false, restaurantName: PLACES[1]}))
    if (step.view) assert.ok(mayOpen(step.view, false, access), `${step.title} with ${access.join(", ") || "no access"}`);
});

test("every sentence of the tour reads in Spanish", () => {
  for (const access of SETS) for (const restaurantName of PLACES) for (const demo of [false, true])
    for (const step of tourSteps({access, demo, restaurantName})) for (const text of [step.title, step.body, step.tryIt])
      // The same word in both languages comes back as it is.
      if (text && text !== "Chat" && text !== "Side work") assert.ok(translateText(text) && translateText(text) !== text, `no Spanish for: ${text}`);
});

test("things to try show only in a sandbox, and a demo copy skips what it doesn't have", () => {
  assert.ok(SANDBOX.test(PLACES[1]) && !SANDBOX.test(PLACES[0]));
  assert.equal(tourSteps({access: ALL, demo: false, restaurantName: PLACES[0]}).filter(s => s.tryIt).length, 0);
  assert.ok(tourSteps({access: ALL, demo: false, restaurantName: PLACES[1]}).filter(s => s.tryIt).length > 10);
  const demo = tourSteps({access: ALL, demo: true, restaurantName: "Demo"}).map(s => s.view);
  for (const view of ["events", "chat", "files"] as const) assert.ok(!demo.includes(view), view);
});

test("no tour repeats a title, because closing it remembers the step by its title", () => {
  for (const access of SETS) { const titles = tourSteps({access, demo: false, restaurantName: PLACES[1]}).map(s => s.title); assert.equal(new Set(titles).size, titles.length, titles.join(", ")); }
});
