import { test } from "node:test";
import assert from "node:assert/strict";
import { aboutAllergens, checkImproved, checkQuestion, checkQuestions, checkWrong, onCard, quizCardText, type QuizCard } from "../lib/quiz-ai.ts";
import type { CardFieldRow } from "../lib/card-fields.ts";

const card: QuizCard = {
  name: "Hamachi Crudo", kind: "food", category: "Raw bar",
  description: "Thin slices of yellowtail with yuzu-kosho and crispy shallots.",
  ingredients: ["hamachi", "yuzu kosho", "shallot", "ponzu"], allergens: ["fish", "soy"],
  details: {x_aaaa0001: "Served on a chilled slate"}, price: "$24", table_setting: "Chopsticks", fire_minutes: 6,
};
const rows: CardFieldRow[] = [{content_type: "food", field_key: "x_aaaa0001", custom: true, label: "Plating", kind: "text", hidden: false, on_card: true, show_team: true, sort_order: 1} as CardFieldRow];
const text = quizCardText(card, rows);

test("the card text has every fact the team sees, the restaurant's own fields included", () => {
  for (const part of ["Hamachi Crudo", "yuzu-kosho", "ponzu", "Chopsticks", "$24", "Plating: Served on a chilled slate", "Fire time: 6 minutes"]) assert.ok(text.includes(part), part);
  assert.ok(!text.includes("(card"));
});

test("a quote counts only when its words are on the card", () => {
  assert.equal(onCard("yellowtail with Yuzu Kosho", text), true);
  assert.equal(onCard("served on a chilled slate", text), true);
  assert.equal(onCard("marinated for 24 hours", text), false);
  assert.equal(onCard("ow", text), false);
  assert.equal(onCard("ellowtail", text), false, "part of a word is not a quote");
});

test("allergen questions are left to the fixed allergen question", () => {
  assert.equal(aboutAllergens({topic: "Allergens", prompt: "Which allergen?"}), true);
  assert.equal(aboutAllergens({topic: "Ingredientes", prompt: "¿Qué alérgenos tiene?"}), true);
  assert.equal(aboutAllergens({topic: "Ingredients", prompt: "What sauce?"}), false);
});

const good = {prompt: "What is the fish?", topic: "Ingredients", options: ["Yellowtail", "Salmon", "Tuna"], correct: 0, explanation: "The card says yellowtail.", basis: "Thin slices of yellowtail"};

test("a good question keeps its right answer when the choices move", () => {
  const q = checkQuestion(good, text, () => 0.9)!;
  assert.equal(q.options[q.correct], "Yellowtail");
  assert.equal(q.correct, 2);
  assert.equal(q.source, "ai");
  assert.equal(checkQuestion(good, text, () => 0)!.correct, 0);
});

test("questions that break a rule are dropped", () => {
  assert.equal(checkQuestion({...good, basis: "aged for ten days"}, text), null, "not on the card");
  assert.equal(checkQuestion({...good, topic: "Allergens"}, text), null, "allergens");
  assert.equal(checkQuestion({...good, options: ["Yellowtail", "Salmon"]}, text), null, "too few choices");
  assert.equal(checkQuestion({...good, options: ["Yellowtail", "yellowtail", "Tuna"]}, text), null, "repeated choice");
  assert.equal(checkQuestion({...good, correct: 3}, text), null, "no right answer");
  assert.equal(checkQuestion({...good, prompt: " "}, text), null, "empty");
  assert.equal(checkQuestion("nope", text), null);
});

test("the list drops repeats and questions the dish already has, and stops at the limit", () => {
  const second = {...good, prompt: "What is on top?", options: ["Crispy shallots", "Sesame", "Nori"], basis: "crispy shallots"};
  const third = {...good, prompt: "How is it plated?", topic: "Serving", options: ["On a chilled slate", "In a bowl", "On a board"], basis: "Served on a chilled slate"};
  const out = checkQuestions({questions: [good, {...good}, second, {...good, basis: "made up"}, third]}, text, ["what is on top"]);
  assert.deepEqual(out.questions.map(q => q.prompt), ["What is the fish?", "How is it plated?"]);
  assert.equal(out.dropped, 3);
  assert.equal(checkQuestions({questions: [good, third]}, text, [], 1).questions.length, 1);
  assert.deepEqual(checkQuestions(null, text), {questions: [], dropped: 0});
});

test("an improved question keeps the manager's question even when the card doesn't say it", () => {
  const q = checkImproved({prompt: "Which plate?", topic: "Serving", options: ["Slate", "Bowl"], correct: 0, explanation: "", basis: "not on this card", conflict: ""}, text)!;
  assert.equal(q.basis, "");
  assert.equal(checkImproved({...q, basis: "chilled slate"}, text)!.basis, "chilled slate");
  assert.equal(checkImproved({...q, correct: 5}, text), null);
});

test("wrong choices skip the ones already written and stop at three", () => {
  assert.deepEqual(checkWrong({wrong: ["Salmon", "tuna", "Eel", "Cod", "Bass"]}, ["Yellowtail", "Tuna"]), ["Salmon", "Eel", "Cod"]);
  assert.deepEqual(checkWrong({}, []), []);
});
