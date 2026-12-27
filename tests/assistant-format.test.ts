import { test } from "node:test";
import assert from "node:assert/strict";
import { boldPieces, chipsFor, readReply } from "../lib/assistant-format.ts";

const team = [{name: "Andrés Vega", role: "Server assistant"}, {name: "Elena Duarte", role: "Host"}, {name: "Diego, Sushi 1", role: "Kitchen"}, {name: "Guti"}];

test("a list line of team names becomes chips, with details", () => {
  const chips = chipsFor("Andres Vega (server assistant), Elena Duarte (host) and Guti (Nov 17).", team);
  assert.deepEqual(chips, [{name: "Andrés Vega", detail: "server assistant"}, {name: "Elena Duarte", detail: "host"}, {name: "Guti", detail: "Nov 17"}]);
});
test("a line with anything that isn't a person stays text", () => {
  assert.equal(chipsFor("Guti and the managers have none", team), null);
});
test("paragraphs, a labelled list, a quiet source line and Next", () => {
  const r = readReply("Nobody has studied since **Nov 17**.\n\n- **Never taken a quiz:** Andrés Vega, Elena Duarte\n- **Note:** the kitchen is busy\n\nFrom the team study data.\nNext: Who needs review? | Assign them study", team);
  assert.equal(r.blocks.length, 3);
  assert.equal(r.blocks[1].kind, "list");
  const items = r.blocks[1].kind === "list" ? r.blocks[1].items : [];
  assert.equal(items[0].label, "Never taken a quiz");
  assert.equal(items[0].chips?.length, 2);
  assert.equal(items[1].chips, null);
  assert.deepEqual(r.blocks[2], {kind: "p", text: "From the team study data.", quiet: true});
  assert.deepEqual(r.next, ["Who needs review?", "Assign them study"]);
});
test("bold pieces", () => {
  assert.deepEqual(boldPieces("since **Nov 17**, ok"), [{text: "since ", bold: false}, {text: "Nov 17", bold: true}, {text: ", ok", bold: false}]);
});
