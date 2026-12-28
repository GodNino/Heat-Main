// A quiet line wherever AI writes: it can be wrong, and what to do about it. Always on screen, never behind an
// (i): Anthropic's terms ask us to tell people, and about food it is a safety warning.
const NOTES = {
  food: "AI can make mistakes. For allergies, always confirm with the kitchen.",
  work: "AI can make mistakes. Check what matters before you act on it.",
  quiz: "AI can make mistakes. Read each question before you use it.",
} as const;

export function AiNote({about}: {about: keyof typeof NOTES}) {
  return <p className="ai-note" role="note">{NOTES[about]}</p>;
}
