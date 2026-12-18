// How a dish's question bank changes from the manager's screens (app/quiz-questions.tsx).
//
// build_menu_quiz (migration 093) gives the quiz with `custom` true once the dish has questions of
// its own; the allergen question ("Allergen notes") is always first and is built from the card, so it
// is never edited or saved here. Until then the dish uses the automatic questions: they show as
// "Auto", and editing or adding a question keeps them as the manager's own.
export const ALLERGEN_TOPIC = "Allergen notes";
export const DEFAULT_TOPIC = "Menu knowledge";
export const PICK = 6;

export type BankQuestion = {prompt: string; topic: string; options: string[]; correct?: number; explanation?: string; basis?: string; source?: string};
export type BankQuiz = {version: string; custom?: boolean; pick?: number; questions: BankQuestion[]};

export const allergenQuestion = (quiz: BankQuiz) => quiz.questions.find(q => q.topic === ALLERGEN_TOPIC);

// The questions the manager can see and change, allergen question left out.
export function editableQuestions(quiz: BankQuiz): BankQuestion[] {
  const rest = quiz.questions.filter(q => q.topic !== ALLERGEN_TOPIC);
  return quiz.custom ? rest : rest.map(q => ({...q, source: "auto"}));
}

// What manage_menu_quiz stores: "auto" is only a label on this screen.
export function forSaving(list: readonly BankQuestion[]): BankQuestion[] {
  return list.map(({source, ...q}) => source === "ai" || source === "manager" ? {...q, source} : q);
}

// Publishing what the AI wrote replaces the AI's earlier questions and the automatic ones, and
// keeps everything the manager wrote or changed.
export function withAiQuestions(quiz: BankQuiz, ai: readonly BankQuestion[]): BankQuestion[] {
  const mine = quiz.custom ? quiz.questions.filter(q => q.topic !== ALLERGEN_TOPIC && q.source !== "ai") : [];
  return forSaving([...mine, ...ai.map(q => ({...q, source: "ai"}))]);
}

// The manager's own questions, which the AI must not repeat.
export function managerPrompts(quiz: BankQuiz) {
  return quiz.custom ? quiz.questions.filter(q => q.topic !== ALLERGEN_TOPIC && q.source !== "ai").map(q => q.prompt) : [];
}

export const aiCount = (quiz: BankQuiz) => quiz.custom ? quiz.questions.filter(q => q.source === "ai").length : 0;
