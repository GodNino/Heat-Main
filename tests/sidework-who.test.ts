import { test } from "node:test";
import assert from "node:assert/strict";
import { isFOH, whoLabel, whoOptions, whoWords } from "../lib/sidework-who.ts";

test("only front of house can be picked, and nobody twice", () => {
  assert.deepEqual(whoOptions().map(o => o.label), ["Servers", "S.A.s", "Runners", "Hosts", "Bartenders", "Barbacks", "Bussers", "Sommeliers"]);
  const labels = whoOptions({server_positions: ["Server", "Captain"], kitchen_positions: ["Expo"]}, ["Food Runner", "Hostess", "Captain", "Coat Check", "Sushi 1", "Expo", "Floor Manager", "bartender"]).map(o => o.label);
  assert.deepEqual(labels, ["Servers", "S.A.s", "Runners", "Hosts", "Bartenders", "Barbacks", "Bussers", "Sommeliers", "Coat Checks"]);
  assert.ok(isFOH("Host") && !isFOH("Line Cook") && !isFOH("Sushi 2"));
  assert.ok(isFOH("Sushi bar server", {server_positions: ["Sushi bar server"]}));
});

test("how it reads under a job", () => {
  assert.equal(whoWords(["server"]), "Servers");
  assert.equal(whoWords(["server", "sa"]), "Servers and S.A.s");
  assert.equal(whoWords(["server", "sa", "runner"]), "Servers, S.A.s, Runners");
  assert.equal(whoLabel("coat check", ["Coat Check"]), "Coat Checks");
});
