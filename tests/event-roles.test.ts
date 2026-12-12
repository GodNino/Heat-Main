import { test } from "node:test";
import assert from "node:assert/strict";
import { eventRole } from "../lib/schedule.ts";

// On an event, every kitchen position reads "Kitchen" (with the chef's name beside it); the floor keeps its own.
test("event roles: kitchen stations read Kitchen, the floor keeps its position", () => {
  const usual = {kitchen_positions: null};
  for (const p of ["Sushi 1", "Sushi Chef", "Sous Chef", "Line Cook", "Prep AM", "Grill", "Pastry Chef", "Dishwasher", "Kitchen Manager", " head chef "]) assert.equal(eventRole(p, usual), "Kitchen", p);
  for (const p of ["Server", "Server Assistant", "Bartender", "Host", "Manager", "Busser", "Runner", "Sommelier"]) assert.equal(eventRole(p, usual), p, p);
  // The restaurant's own kitchen list counts too, whatever the name.
  assert.equal(eventRole("Robata", {kitchen_positions: ["Robata", "Sushi Bar"]}), "Kitchen");
  assert.equal(eventRole("Robata", usual), "Robata");
  assert.equal(eventRole("  ", usual), "");
});
