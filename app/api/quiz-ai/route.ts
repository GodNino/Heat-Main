// Quiz questions written with AI, for managers who edit the menu.
//
//   generate  drafts questions for one dish
//   improve   rewrites a question the manager wrote so it reads clearly
//   wrong     suggests wrong answer choices for a question
//
// The AI reads one dish card and nothing else: quiz_ai_card (migration 093) returns the dish only to
// managers who can edit the menu, and card_fields adds the restaurant's own fields, so the text is
// what the team sees on the card. Every drafted question must quote the card (lib/quiz-ai.ts) or it
// is dropped. The route never saves: the screen saves drafts or questions with the manager's own
// sign-in, under the database's rules.
//
// The manager's sign-in token goes to Supabase with every query; no service key is involved. Until
// ANTHROPIC_API_KEY is set this route answers {configured: false}.
import Anthropic from "@anthropic-ai/sdk";
import { createClient } from "@supabase/supabase-js";
import type { CardFieldRow } from "@/lib/card-fields";
import { claimRequest } from "@/lib/request-limit";
import {
  GENERATE_SCHEMA, IMPROVE_SCHEMA, MAX_AI_QUESTIONS, QUIZ_AI_MODELS, WRONG_SCHEMA, cardMessage, checkImproved, checkQuestions, checkWrong,
  generateSystem, improveSystem, quizCardText, wrongSystem, type QuizAiAction, type QuizCard,
} from "@/lib/quiz-ai";

type Body = {
  action?: string;
  menuItemId?: string;
  count?: number;
  avoid?: unknown;
  question?: {prompt?: unknown; topic?: unknown; options?: unknown; correct?: unknown; explanation?: unknown};
};

const strings = (value: unknown, max: number) => Array.isArray(value) ? value.filter((v): v is string => typeof v === "string").map(v => v.slice(0, 2000)).slice(0, max) : [];

class AiProblem extends Error {
  constructor(message: string, public status = 502) { super(message); }
}

async function ask(client: Anthropic, action: QuizAiAction, system: string, content: string, schema: object, effort: "low" | "medium") {
  const model = QUIZ_AI_MODELS[action];
  // Sonnet retries a declined answer on another model; Haiku has no server-side fallback (a
  // fallbacks list is refused), so its requests go without it.
  const fallback = model.startsWith("claude-sonnet") ? {betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const} : {};
  let message;
  try {
    message = await client.beta.messages.create({
      model,
      max_tokens: 16000,
      ...fallback,
      output_config: {effort, format: {type: "json_schema", schema: schema as Record<string, unknown>}},
      system,
      messages: [{role: "user", content}],
    });
  } catch (error) {
    if (error instanceof Anthropic.RateLimitError) throw new AiProblem("The AI is busy right now. Try again in a minute.", 429);
    if (error instanceof Anthropic.APIError) throw new AiProblem("The AI couldn't answer right now. Try again in a minute.");
    throw error;
  }
  if (message.stop_reason === "refusal") throw new AiProblem("The AI couldn't write this one. Try writing it yourself.", 422);
  if (message.stop_reason === "max_tokens") throw new AiProblem("The AI's answer was cut off. Try again.");
  const text = message.content.filter(block => block.type === "text").map(block => block.text).pop();
  try {
    return JSON.parse(text ?? "") as unknown;
  } catch {
    throw new AiProblem("The AI's answer was not readable. Try again.");
  }
}

export async function POST(request: Request) {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return Response.json({configured: false});

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  const body = await request.json().catch(() => ({})) as Body;
  const action = body.action;
  if (!url || !key || !token || !body.menuItemId || !["generate", "improve", "wrong"].includes(action ?? "")) {
    return Response.json({error: "Missing dish, action or sign-in."}, {status: 400});
  }

  const db = createClient(url, key, {
    auth: {persistSession: false, autoRefreshToken: false},
    global: {headers: {Authorization: `Bearer ${token}`}},
  });
  if (!(await db.auth.getUser(token)).data.user) return Response.json({error: "Please sign in again."}, {status: 401});
  const card = await db.rpc("quiz_ai_card", {mid: body.menuItemId});
  if (card.error || !card.data) return Response.json({error: "Only managers who edit the menu can use the AI here."}, {status: 403});
  const dish = card.data as QuizCard;
  if (!(await claimRequest(db, "quiz_ai"))) return Response.json({error: "You've reached today's limit for AI questions. Try again tomorrow."}, {status: 429});
  const rows = await db.from("card_fields").select("content_type, field_key, custom, label, kind, hidden, on_card, show_team, sort_order").eq("restaurant_id", dish.restaurant_id ?? "");
  const cardText = quizCardText(dish, (rows.data ?? []) as CardFieldRow[]);
  const client = new Anthropic({apiKey});

  try {
    if (action === "generate") {
      const count = Math.min(MAX_AI_QUESTIONS, Math.max(1, Math.round(Number(body.count) || 10)));
      const avoid = strings(body.avoid, 40);
      const raw = await ask(client, "generate", generateSystem(), cardMessage(cardText,
        `<existing>\n${avoid.length ? avoid.map(prompt => `- ${prompt}`).join("\n") : "(none)"}\n</existing>\n\nWrite up to ${count} questions.`), GENERATE_SCHEMA, "medium");
      const {questions, dropped} = checkQuestions(raw, cardText, avoid, count);
      return Response.json({questions, dropped});
    }

    const q = body.question ?? {};
    const prompt = typeof q.prompt === "string" ? q.prompt.trim().slice(0, 2000) : "";
    const options = strings(q.options, 6).map(option => option.trim());
    const correct = typeof q.correct === "number" && Number.isInteger(q.correct) && q.correct >= 0 && q.correct < options.length ? q.correct : -1;
    if (!prompt) return Response.json({error: "Write the question first."}, {status: 400});

    if (action === "improve") {
      const draft = JSON.stringify({prompt, topic: typeof q.topic === "string" ? q.topic : "", options, correct, explanation: typeof q.explanation === "string" ? q.explanation : ""});
      const raw = await ask(client, "improve", improveSystem(), cardMessage(cardText, `<question>\n${draft}\n</question>\n\nRewrite this question.`), IMPROVE_SCHEMA, "low");
      const question = checkImproved(raw, cardText, {options, correct});
      if (!question) return Response.json({error: "The AI's version didn't work. Try again."}, {status: 502});
      return Response.json({question});
    }

    const right = correct >= 0 ? options[correct] : "";
    if (!right) return Response.json({error: "Mark the right answer first."}, {status: 400});
    const raw = await ask(client, "wrong", wrongSystem(), cardMessage(cardText,
      `<question>${prompt}</question>\n<right_answer>${right}</right_answer>\n<choices_already_written>\n${options.filter(Boolean).map(option => `- ${option}`).join("\n")}\n</choices_already_written>\n\nWrite 3 wrong answer choices.`), WRONG_SCHEMA, "low");
    return Response.json({wrong: checkWrong(raw, options)});
  } catch (error) {
    if (error instanceof AiProblem) return Response.json({error: error.message}, {status: error.status});
    throw error;
  }
}
