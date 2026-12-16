import test from "node:test";
import assert from "node:assert/strict";
import { dayIn, isDone, type Assignment } from "../lib/study-due.ts";
import { studyDueMessage, pushMessage } from "../lib/push-messages.ts";

test("study reminders: tomorrow in the restaurant's time zone", () => {
  const late = new Date("2026-12-17T03:30:00Z"); // 10:30pm Dec 16 in Miami
  assert.equal(dayIn("America/New_York", 1, late), "2026-12-17");
  assert.equal(dayIn("UTC", 1, late), "2026-12-18");
});

test("study reminders: only a pass after the assignment, on the current quiz, counts", () => {
  const a: Assignment = {id: "a", restaurant_id: "r", user_id: "u", menu_item_id: "m", due_on: "2026-12-18", created_at: "2026-12-10T00:00:00Z"};
  const item = "2026-12-01T00:00:00Z";
  const t = (correct: number, at: string, version = item) => ({user_id: "u", menu_item_id: "m", correct, total: 5, menu_updated_at: version, created_at: at});
  assert.equal(isDone(a, [], item), false);
  assert.equal(isDone(a, [t(5, "2026-12-09T00:00:00Z")], item), false, "a pass before it was assigned");
  assert.equal(isDone(a, [t(4, "2026-12-11T00:00:00Z")], item), true);
  assert.equal(isDone(a, [t(4, "2026-12-11T00:00:00Z"), t(2, "2026-12-12T00:00:00Z")], item), false, "the newest attempt decides");
  assert.equal(isDone(a, [t(5, "2026-12-11T00:00:00Z", "2026-11-01T00:00:00Z")], item), false, "an old version of the quiz");
});

test("study reminders: the words", () => {
  assert.equal(studyDueMessage("en", "Osaka", ["A", "B"]).body, "2 dishes to study at Osaka by tomorrow: A, B.");
  assert.match(studyDueMessage("es", "Osaka", ["A", "B", "C", "D"]).body, /y 1 más/);
  assert.equal(pushMessage("study_reminder", "es", "Osaka").title, "Recordatorio: platos para estudiar");
});
