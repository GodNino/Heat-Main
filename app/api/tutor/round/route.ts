// The Tutor's practice round (lib/tutor-round.ts): one multiple-choice question per card, written by
// the coach from the cards the screen picked, all at once so the round itself never waits.
//
// It acts as the person studying: their sign-in token goes to Supabase with every query, so the
// database's own rules decide which cards it can read (a restaurant they belong to, only what the team
// sees on the card). No service key is involved, and nothing is saved here: the screen saves how each
// card went (tutor_practice, migration 057) with the person's own sign-in.
//
// The questions come from Claude Haiku 5.5 and count toward the same daily tutor limit as the chat.
// Every question must quote its card or it is dropped. Until ANTHROPIC_API_KEY is set in Vercel this
// route answers {configured: false}, like the chat.
import Anthropic from "@anthropic-ai/sdk";
import { createClient } from "@supabase/supabase-js";
import type { CardFieldRow } from "@/lib/card-fields";
import { claimRequest, LIMIT_MESSAGES } from "@/lib/request-limit";
import { itemText, type TutorItem } from "@/lib/tutor";
import { ROUND_SCHEMA, ROUND_SIZE, checkRound, roundSystem } from "@/lib/tutor-round";

const MODEL = "claude-haiku-5-5";

export async function POST(request: Request) {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return Response.json({configured: false});

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  const body = await request.json().catch(() => ({})) as {restaurantId?: string; cardIds?: unknown; lang?: string};
  const ids = Array.isArray(body.cardIds) ? [...new Set(body.cardIds.filter((id): id is string => typeof id === "string"))].slice(0, ROUND_SIZE) : [];
  if (!url || !key || !token || !body.restaurantId || !ids.length) return Response.json({error: "Missing restaurant, cards or sign-in."}, {status: 400});

  const db = createClient(url, key, {
    auth: {persistSession: false, autoRefreshToken: false},
    global: {headers: {Authorization: `Bearer ${token}`}},
  });
  if (!(await db.auth.getUser(token)).data.user) return Response.json({error: "Please sign in again."}, {status: 401});
  const rid = body.restaurantId;
  const [items, cardRows] = await Promise.all([
    db.from("menu_items").select("id, name, description, ingredients, allergens, category, content_type, price_label, table_setting, observations, details").eq("restaurant_id", rid).is("archived_at", null).in("id", ids),
    db.from("card_fields").select("content_type, field_key, custom, label, kind, hidden, on_card, show_team, sort_order").eq("restaurant_id", rid),
  ]);
  if (items.error || !items.data?.length) return Response.json({error: "Those cards aren't available to you."}, {status: 403});
  if (!(await claimRequest(db, "tutor"))) return Response.json({error: LIMIT_MESSAGES.tutor}, {status: 429});

  const rows = (cardRows.data ?? []) as CardFieldRow[];
  const byId = new Map((items.data as (TutorItem & {id: string})[]).map(item => [item.id, item]));
  const cards = ids.filter(id => byId.has(id)).map(id => ({id, text: itemText(byId.get(id)!, rows)}));
  const language = body.lang === "es" ? "Spanish (use tú)" : "English";
  const content = `${cards.map(card => `<card id="${card.id}">\n${card.text}\n</card>`).join("\n\n")}\n\nWrite the round: one question for each card, in this order. Write the questions, choices, explanations and tips in ${language}; keep names as the cards write them, and copy basis word for word from the card even when the card is in another language.`;

  const client = new Anthropic({apiKey});
  let message;
  try {
    message = await client.messages.create({
      model: MODEL,
      max_tokens: 8000,
      output_config: {effort: "low", format: {type: "json_schema", schema: ROUND_SCHEMA as Record<string, unknown>}},
      system: roundSystem(),
      messages: [{role: "user", content}],
    });
  } catch (error) {
    return Response.json({error: error instanceof Anthropic.RateLimitError ? "The coach is busy. Try again in a minute."
      : error instanceof Anthropic.AuthenticationError ? "The tutor's key isn't valid. Ask the app's owner to check ANTHROPIC_API_KEY."
      : "The coach couldn't get your round ready. Try again."}, {status: 502});
  }
  if (message.stop_reason === "refusal" || message.stop_reason === "max_tokens") return Response.json({error: "The coach couldn't get your round ready. Try again."}, {status: 502});
  const text = message.content.filter(block => block.type === "text").map(block => block.text).pop();
  let raw: unknown = null;
  try { raw = JSON.parse(text ?? ""); } catch { /* checked below */ }
  const questions = checkRound(raw, cards);
  if (!questions.length) return Response.json({error: "The coach couldn't write questions for these cards. Try another section."}, {status: 502});
  return Response.json({questions});
}
