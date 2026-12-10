import { test } from "node:test";
import assert from "node:assert/strict";
import { boardLine, pushMessage } from "../lib/push-messages.ts";

test("each notification speaks the language its phone was set to", () => {
  assert.deepEqual(pushMessage("preshift_posted", "es", "Osaka Miami"), {
    title: "Ya está el pre-turno", body: "El pre-turno de hoy en Osaka Miami está publicado. Léelo antes del servicio.", url: "/app", tag: "preshift_posted",
  });
  assert.equal(pushMessage("urgent_report", "en", "Osaka Chicago").title, "Urgent shift report");
  assert.equal(pushMessage("study_assigned", "fr", "Osaka").title, "New dishes to study", "an unknown language falls back to English");
  assert.match(pushMessage("retake_requested", "en", "").body, /at HEAT/, "a missing restaurant name still reads well");
});

test("a pre-shift notification says what's on the board, what's out first", () => {
  const board = {out: 1, low: 2, push: 1, changed: 0, added: 0, note: true};
  assert.equal(boardLine(board, "en"), "1 out · 2 running low · 1 to push · and a note");
  assert.equal(boardLine(board, "es"), "1 agotado · 2 por acabarse · 1 para recomendar · y una nota");
  assert.equal(boardLine({out: 0, low: 0, push: 0, changed: 1, added: 2, note: false}, "es"), "1 con cambios · 2 nuevos");
  assert.equal(boardLine({out: 0, low: 0, push: 0, changed: 0, added: 0, note: true}, "en"), "A note from your manager");
  assert.equal(pushMessage("preshift_posted", "en", "Osaka", board).body, "1 out · 2 running low · 1 to push · and a note. Read it before service.");
  assert.match(pushMessage("preshift_posted", "en", "Osaka", {out: 0, low: 0, push: 0, changed: 0, added: 0, note: false}).body, /Today's board at Osaka/, "an empty count keeps the plain message");
  assert.match(pushMessage("preshift_posted", "es", "Osaka").body, /está publicado/, "without counts, the plain message");
});
