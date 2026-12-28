import { test } from "node:test";
import assert from "node:assert/strict";
import { filesIn, readMe, toCsv } from "../lib/restaurant-export.ts";

const ana = "00000000-0000-0000-0000-000000000002";
const names = new Map([[ana, "Ana"]]);

test("a sheet reads names, lists and quotes, and never runs a formula", () => {
  const csv = toCsv([{user_id: ana, allergens: ["Fish", "Soy"], note: "Says \"hi\", ok", sum: -4, phone: "+1 305 555 0100"}, {user_id: "x", note: "=HYPERLINK(1)", allergens: ["=1+1", "Soy"], extra: {a: ana}}], names);
  assert.equal(csv, "\uFEFFuser_id,allergens,note,sum,phone,extra\r\nAna,Fish; Soy,\"Says \"\"hi\"\", ok\",-4,+1 305 555 0100,\r\nx,'=1+1; Soy,'=HYPERLINK(1),,,\"{\"\"a\"\":\"\"Ana\"\"}\"\r\n");
});

test("photos and files keep their names and never overwrite each other", () => {
  const files = filesIn(new Map([["menu_items", [{name: "Toro", photo_path: "r/1.jpg"}, {name: "Toro", photo_path: "r/2.jpg"}, {name: "No photo", photo_path: null}]], ["files", [{name: "../a/Recipe.PDF", path: "r/9.pdf", folder: "Bar"}]]]));
  assert.deepEqual(files.map(f => f.as), ["photos/menu/Toro.jpg", "photos/menu/Toro (2).jpg", "files/Bar/-a-Recipe.pdf"]);
});

test("the note says what is missing", () => {
  assert.match(readMe("Osaka", "2026-12-27", ["events/events"], true, 2), /could not be downloaded[\s\S]*events\/events/);
});
