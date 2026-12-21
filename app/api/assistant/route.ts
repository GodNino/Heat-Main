// The managers' assistant's next turn (lib/assistant.ts), streamed as it is written.
//
// It acts as the manager asking: their sign-in token goes to Supabase with every query, so the
// database's own rules decide what each tool can read -- a manager without Team access can't see
// the team's study, one without Pre-shift or Team access can't read shift reports. No service key
// is involved and nothing is written here: each propose_* tool only shows the manager a card
// (lib/assistant-actions.ts), and the Assistant screen does it, with the app's own calls and the
// manager's sign-in, when they confirm. The checks on a card (time off, overtime, shifts at the
// same time) are made by code here, not by the model.
//
// Answers come from Claude Haiku 5.5 (Diego, Dec 2026: cheaper; the cards and their checks don't
// need a bigger model). Haiku has no server-side fallback, so a declined turn just says so.
// Until ANTHROPIC_API_KEY is set this route answers {configured: false}.
//
// The reply is newline-separated JSON: {"text"} pieces as they are written, {"working": "<tool>"}
// while a tool runs, {"action": {...}} for a card to confirm, and {"error"} if it stops partway.
// Problems found before the assistant starts answer with plain JSON instead.
import Anthropic from "@anthropic-ai/sdk";
import { replyLanguage } from "@/lib/reply-language";
import { createClient } from "@supabase/supabase-js";
import { claimRequest, LIMIT_MESSAGES } from "@/lib/request-limit";
import { assistantSystem, checkProposal, checkRange, hoursView, said, localDay, reportsView, scheduleView, type MenuEntry, type Proposal, type Report, type Shift, type TeamMember } from "@/lib/assistant";
import { addDays, checkTraining, datesText, decisionCard, messageCard, noticeCard, studyCard, timeText, trainingCard, weeklyText, whenText, zonedIso, type ActionCard, type CardWarning, type DecisionKind, type Lang } from "@/lib/assistant-actions";
import { countedHours, isKitchen, readSettings, type Shift as FullShift } from "@/lib/schedule";
import { invitedPeople, trainingExtraHours, trainingHoursByPerson, type TeamTraining } from "@/lib/team-training";
import { cleanConversation } from "@/lib/tutor";

const MODEL = "claude-haiku-5-5";
const MAX_ROUNDS = 8;
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const range = {
  from: {type: "string", description: "First day, YYYY-MM-DD, in the restaurant's time zone."},
  to: {type: "string", description: "Last day, YYYY-MM-DD, included. At most 31 days after from."},
};
const TOOLS: Anthropic.Beta.BetaTool[] = [
  {name: "get_schedule", description: "Shifts between two days (published, plus drafts when this manager can see them): day, person, position, times, hours; hours per person with how far over the weekly overtime limit; and time-off requests and shift changes still waiting for an answer.",
    eager_input_streaming: true, input_schema: {type: "object", properties: range, required: ["from", "to"], additionalProperties: false}},
  {name: "get_team_study", description: "Everyone on the team with their study: quizzes taken, average score, how many need review, last activity, and what they missed with the tutor recently.",
    eager_input_streaming: true, input_schema: {type: "object", properties: {}, additionalProperties: false}},
  {name: "get_person_study", description: "One person's study card by card: each quiz result and whether it needs review, plus tutor practice results with what they missed.",
    eager_input_streaming: true, input_schema: {type: "object", properties: {user_id: {type: "string", description: "The person's user_id from get_team_study."}}, required: ["user_id"], additionalProperties: false}},
  {name: "get_shift_reports", description: "Shift reports between two days: mood, covers, issues (urgent ones flagged), low stock, shout-outs, notes for the next shift.",
    eager_input_streaming: true, input_schema: {type: "object", properties: range, required: ["from", "to"], additionalProperties: false}},
  {name: "get_menu", description: "Every card on the menu: id, name, section and library (food, cocktails, wine). Use it to find the ids to propose for study.",
    eager_input_streaming: true, input_schema: {type: "object", properties: {}, additionalProperties: false}},
  {name: "get_team", description: "Everyone on the team: user_id, name, position, and whether they are kitchen (BOH) or front of house (FOH). Use it for user_ids and positions.",
    eager_input_streaming: true, input_schema: {type: "object", properties: {}, additionalProperties: false}},
  {name: "get_waiting", description: "Everything waiting for a manager's answer, with the ids propose_decision needs: time-off requests, shift changes (drops, give-aways, swaps) and availability (days someone can't work).",
    eager_input_streaming: true, input_schema: {type: "object", properties: {}, additionalProperties: false}},
  {name: "propose_assignment", description: "Propose giving cards to study to some team members. Nothing is assigned: the manager sees a card and confirms or cancels it.",
    eager_input_streaming: true, input_schema: {type: "object", properties: {
      user_ids: {type: "array", items: {type: "string"}, description: "The people's user_ids (from get_team_study)."},
      menu_item_ids: {type: "array", items: {type: "string"}, description: "The cards' ids (from get_menu)."},
      note: {type: "string", description: "A short note they will see with it, or empty."},
    }, required: ["user_ids", "menu_item_ids", "note"], additionalProperties: false}},
  {name: "propose_training", description: "Propose a team training on the schedule (paid hours). Nothing is created: the manager sees a card with who goes and the checks (day off, overtime, shifts at that time) and confirms it. On confirm it is created and published, and the people invited get a notification.",
    eager_input_streaming: true, input_schema: {type: "object", properties: {
      title: {type: "string", description: "Short title, like \"FOH training\" or \"Entrenamiento FOH\", in the manager's language."},
      day: {type: "string", description: "YYYY-MM-DD in the restaurant's time zone."},
      start: {type: "string", description: "HH:MM, 24-hour (1 pm is 13:00)."},
      end: {type: "string", description: "HH:MM, 24-hour, same day. Empty if the manager didn't say: the card uses 2 hours and says so."},
      audience: {type: "string", enum: ["everyone", "foh", "boh", "positions", "people"], description: "foh = front of house (FOH, floor, servers and bar); boh = kitchen; positions or people to pick."},
      positions: {type: "array", items: {type: "string"}, description: "With audience positions: position names from get_team. Else empty."},
      user_ids: {type: "array", items: {type: "string"}, description: "With audience people: user_ids from get_team. Else empty."},
      place: {type: "string", description: "Where, if they said. Else empty."},
      note: {type: "string", description: "A short note for the team, or empty."},
    }, required: ["title", "day", "start", "end", "audience", "positions", "user_ids", "place", "note"], additionalProperties: false}},
  {name: "propose_notice", description: "Propose an important notice on everyone's dashboard (for example a party, a meeting, a change). Nothing is posted until the manager confirms. Up to 3 notices show at a time.",
    eager_input_streaming: true, input_schema: {type: "object", properties: {
      title: {type: "string", description: "Short title, in the manager's language."},
      body: {type: "string", description: "The message, plain and friendly, in the manager's language. Can be empty."},
      day: {type: "string", description: "The day it is about, YYYY-MM-DD, or empty."},
      time: {type: "string", description: "HH:MM 24-hour, or empty."},
      phones: {type: "boolean", description: "Also send a notification to phones. Usually true."},
    }, required: ["title", "body", "day", "time", "phones"], additionalProperties: false}},
  {name: "propose_decision", description: "Propose answering one request that is waiting (from get_waiting): approve or not. Nothing changes until the manager confirms. One call per request.",
    eager_input_streaming: true, input_schema: {type: "object", properties: {
      kind: {type: "string", enum: ["time_off", "shift_change", "availability"]},
      id: {type: "string", description: "The request's id from get_waiting."},
      approve: {type: "boolean"},
    }, required: ["kind", "id", "approve"], additionalProperties: false}},
  {name: "propose_message", description: "Propose a private chat message from the manager to one person. Nothing is sent until the manager confirms.",
    eager_input_streaming: true, input_schema: {type: "object", properties: {
      user_id: {type: "string", description: "From get_team."},
      text: {type: "string", description: "The message, written as the manager, in the manager's language."},
    }, required: ["user_id", "text"], additionalProperties: false}},
];
const SCHEDULE_TOOLS = ["propose_training", "propose_decision", "get_waiting"];
const WORKING: Record<string, string> = {get_schedule: "schedule", get_waiting: "schedule", get_team: "team", get_team_study: "team", get_person_study: "team", get_shift_reports: "reports", get_menu: "menu"};

export async function POST(request: Request) {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return Response.json({configured: false});

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  const body = await request.json().catch(() => ({})) as {restaurantId?: string; messages?: unknown; lang?: string};
  const lang: Lang = body.lang === "es" ? "es" : "en";
  const messages = cleanConversation(body.messages);
  if (!url || !key || !token || !body.restaurantId || !messages) return Response.json({error: "Missing restaurant, message or sign-in."}, {status: 400});

  const db = createClient(url, key, {
    auth: {persistSession: false, autoRefreshToken: false},
    global: {headers: {Authorization: `Bearer ${token}`}},
  });
  const rid = body.restaurantId;
  const me = (await db.auth.getUser(token)).data.user?.id;
  if (!me) return Response.json({error: "Please sign in again."}, {status: 401});
  const [place, membership, teamRows, menuRows, settings] = await Promise.all([
    db.from("restaurants").select("name, owner_id").eq("id", rid).maybeSingle(),
    db.from("restaurant_members").select("access").eq("restaurant_id", rid).eq("user_id", me).maybeSingle(),
    db.rpc("schedule_team", {rid}),
    db.from("menu_items").select("id, name, category, content_type").eq("restaurant_id", rid).is("archived_at", null).order("name"),
    db.from("schedule_settings").select("*").eq("restaurant_id", rid).maybeSingle(),
  ]);
  if (place.error || !place.data) return Response.json({error: "That restaurant isn't available to you."}, {status: 403});
  const owner = place.data.owner_id === me;
  const access = owner ? ["team", "preshift", "library", "schedule_foh", "schedule_boh"] : ((membership.data?.access ?? []) as string[]);
  if (!owner && !access.length) return Response.json({error: "The assistant is for managers."}, {status: 403});
  if (!(await claimRequest(db, "assistant"))) return Response.json({error: LIMIT_MESSAGES.assistant}, {status: 429});

  const team = (teamRows.data ?? []) as TeamMember[];
  const menu = (menuRows.data ?? []) as MenuEntry[];
  const s = (settings.data ?? {}) as {time_zone?: string; week_start?: number; overtime_weekly?: number; overtime_daily?: number | null};
  const timeZone = s.time_zone || "America/New_York";
  const weeklyLimit = Number(s.overtime_weekly ?? 40);
  const today = localDay(new Date(), timeZone);
  const canAssign = owner || access.includes("team");
  const canSchedule = owner || ["team", "schedule_foh", "schedule_boh"].some(a => access.includes(a));
  const sched = readSettings(settings.data as Record<string, unknown> | null);
  const tools = TOOLS.filter(t => (canAssign || t.name !== "propose_assignment") && (canSchedule || !SCHEDULE_TOOLS.includes(t.name)));
  const system: Anthropic.Beta.BetaTextBlockParam[] = [{type: "text", text: assistantSystem({
    restaurant: place.data.name as string, today: today.day, weekday: today.weekday, timeZone,
    weekStart: WEEKDAYS[s.week_start ?? 1] ?? "Monday", overtimeWeekly: weeklyLimit, overtimeDaily: s.overtime_daily ?? null,
    manager: team.find(m => m.user_id === me)?.name ?? "the manager",
  }) + (canAssign ? "" : "\n\nThis manager has no Team access: you can't propose study assignments.")
    + (canSchedule ? "" : "\n\nThis manager can't build the schedule: you can't propose trainings or answer requests.")}, {type: "text", text: replyLanguage(body.lang)}];

  const denied = (error: {code?: string; message?: string} | null) =>
    error && (error.code === "42501" || /access|permission|denied/i.test(error.message ?? "")) ? "Not available with your access." : "Couldn't read that right now.";
  const nameOf = (id: string) => team.find(m => m.user_id === id)?.name ?? "Former team member";
  const cardName = (id: string) => menu.find(m => m.id === id)?.name ?? "A card no longer on the menu";

  // Each tool returns plain JSON for the model, or a short sentence when it can't.
  async function run(name: string, input: Record<string, unknown>, send: (piece: object) => void): Promise<{content: string; error?: boolean}> {
    if (name === "get_schedule" || name === "get_shift_reports") {
      const span = checkRange(input.from, input.to);
      if (!span) return {content: "Give from and to as YYYY-MM-DD, at most 31 days apart.", error: true};
      if (name === "get_shift_reports") {
        const found = await db.from("shift_reports").select("service_date, label, mood, covers, urgent, issues, low_stock, shoutouts, next_shift, notes")
          .eq("restaurant_id", rid).gte("service_date", span.from).lte("service_date", span.to);
        if (found.error) return {content: denied(found.error)};
        return {content: JSON.stringify({reports: reportsView((found.data ?? []) as Report[])})};
      }
      // A day either side in UTC, then keep the shifts whose local day is in range.
      const fromTs = new Date(Date.parse(`${span.from}T00:00:00Z`) - 864e5).toISOString();
      const toTs = new Date(Date.parse(`${span.to}T00:00:00Z`) + 2 * 864e5).toISOString();
      const [shifts, timeOff, changes] = await Promise.all([
        db.from("schedule_shifts").select("*").eq("restaurant_id", rid).gte("starts_at", fromTs).lt("starts_at", toTs),
        db.from("time_off_requests").select("user_id, starts_on, ends_on, note").eq("restaurant_id", rid).eq("status", "pending").lte("starts_on", span.to).gte("ends_on", span.from),
        db.from("shift_changes").select("kind, status, requested_by, taker_id, note, shift_id").eq("restaurant_id", rid).in("status", ["open", "asked", "pending"]),
      ]);
      if (shifts.error) return {content: denied(shifts.error)};
      const inRange = ((shifts.data ?? []) as Shift[]).filter(sh => { const d = localDay(new Date(sh.starts_at), timeZone).day; return d >= span.from && d <= span.to; });
      return {content: JSON.stringify({
        from: span.from, to: span.to, weekly_overtime_limit: weeklyLimit,
        shifts: scheduleView(inRange, team, timeZone),
        hours_by_person: hoursView(inRange, team, weeklyLimit),
        time_off_waiting: timeOff.error ? "Not available with your access." : (timeOff.data ?? []).map(t => ({person: nameOf(t.user_id), from: t.starts_on, to: t.ends_on, note: said(t.note)})),
        shift_changes_waiting: changes.error ? "Not available with your access." : (changes.data ?? []).map(c => ({kind: c.kind, status: c.status, from: nameOf(c.requested_by), to: c.taker_id ? nameOf(c.taker_id) : null, note: said(c.note)})),
      })};
    }
    if (name === "get_team_study") {
      const [roster, practice] = await Promise.all([
        db.rpc("team_learning_roster", {rid}),
        db.from("tutor_practice").select("user_id, menu_item_id, result, missed, created_at").eq("restaurant_id", rid).order("created_at", {ascending: false}).limit(2000),
      ]);
      if (roster.error) return {content: denied(roster.error)};
      // The newest tutor result per person and card; only the ones that weren't right.
      const latest = new Map<string, {user_id: string; menu_item_id: string; result: string; missed: string}>();
      for (const p of practice.data ?? []) if (!latest.has(`${p.user_id}|${p.menu_item_id}`)) latest.set(`${p.user_id}|${p.menu_item_id}`, p);
      return {content: JSON.stringify({team: ((roster.data ?? []) as {user_id: string; name: string; role: string; is_owner: boolean; items_taken: number; correct_sum: number; total_sum: number; needs_review: number; last_attempt_at: string | null}[])
        .filter(r => !r.is_owner).map(r => ({
          user_id: r.user_id, name: r.name, role: r.role, quizzes_taken: r.items_taken,
          average_score: r.total_sum ? `${Math.round(100 * r.correct_sum / r.total_sum)}%` : null,
          quizzes_needing_review: r.needs_review, last_quiz: r.last_attempt_at?.slice(0, 10) ?? null,
          tutor_missed: [...latest.values()].filter(p => p.user_id === r.user_id && p.result !== "correct").slice(0, 10).map(p => ({card: cardName(p.menu_item_id), result: p.result, missed: said(p.missed)})),
        }))})};
    }
    if (name === "get_person_study") {
      const id = typeof input.user_id === "string" ? input.user_id : "";
      if (!team.some(m => m.user_id === id)) return {content: "That user_id isn't on this team. Use one from get_team_study.", error: true};
      const [results, practice] = await Promise.all([
        db.rpc("team_member_progress", {rid, learner_id: id}),
        db.from("tutor_practice").select("menu_item_id, result, missed, created_at").eq("restaurant_id", rid).eq("user_id", id).order("created_at", {ascending: false}).limit(300),
      ]);
      if (results.error) return {content: denied(results.error)};
      return {content: JSON.stringify({person: nameOf(id),
        quizzes: ((results.data ?? []) as {item_name: string; correct: number; total: number; created_at: string; needs_review: boolean}[]).map(r => ({card: r.item_name, score: `${r.correct}/${r.total}`, date: r.created_at.slice(0, 10), needs_review: r.needs_review || r.correct / r.total < 0.8})),
        tutor_practice: (practice.data ?? []).slice(0, 40).map(p => ({card: cardName(p.menu_item_id), result: p.result, missed: said(p.missed), date: p.created_at.slice(0, 10)})),
      })};
    }
    if (name === "get_menu") return {content: JSON.stringify({cards: menu.map(m => ({id: m.id, name: m.name, section: m.category ?? "", library: m.content_type ?? "food"}))})};
    if (name === "get_team") return {content: JSON.stringify({team: team.map(m => ({user_id: m.user_id, name: m.name, position: m.role || "No position", area: isKitchen(m.role ?? "", sched) ? "kitchen (BOH)" : "front of house (FOH)"}))})};
    if (name === "get_waiting") return {content: JSON.stringify(await waiting())};
    if (name === "propose_assignment") {
      const proposal: Proposal | null = checkProposal(input, team, menu);
      if (!proposal) return {content: "Not shown: use user_ids from get_team_study and card ids from get_menu (up to 20 people and 40 cards).", error: true};
      return show(studyCard(proposal, lang));
    }
    if (name === "propose_training") {
      const t = checkTraining(input, today.day);
      if (typeof t === "string") return {content: t, error: true};
      return show(trainingCard(t, await trainingFacts(t), timeZone, lang));
    }
    if (name === "propose_notice") {
      const card = noticeCard(input, today.day, new Date(), timeZone, lang);
      if (typeof card === "string") return {content: card, error: true};
      const up = await db.from("team_notices").select("id", {count: "exact", head: true}).eq("restaurant_id", rid).gt("expires_at", new Date().toISOString());
      if ((up.count ?? 0) >= 3) return {content: "There are already 3 notices up. Tell the manager to remove one from the dashboard first; don't show a card.", error: true};
      return show(card);
    }
    if (name === "propose_message") return show(messageCard(input, team, me!));
    if (name === "propose_decision") {
      const kind = (["time_off", "shift_change", "availability"] as const).find(k => k === input.kind);
      if (!kind || typeof input.id !== "string" || typeof input.approve !== "boolean") return {content: "Give kind, the id from get_waiting, and approve.", error: true};
      return show(await decision(kind, input.id, input.approve));
    }
    return {content: `There is no tool called ${name}.`, error: true};

    function show(card: ActionCard | string): {content: string; error?: boolean} {
      if (typeof card === "string") return {content: card, error: true};
      send({action: card});
      return {content: `Shown to the manager as a card: ${card.heading} "${card.title}"${card.warnings.length ? `, with these checks: ${card.warnings.map(w => w.text).join(" ")}` : ""}. Nothing happens until they confirm; don't say it is done. Mention the checks briefly.`};
    }
  }

  // ── What the cards need to know, read with the manager's own access ──
  const shiftsBetween = async (from: string, to: string, people?: string[]) => {
    let q = db.from("schedule_shifts").select("*").eq("restaurant_id", rid).lt("starts_at", to).gt("ends_at", from);
    if (people) q = q.in("user_id", people);
    const r = await q;
    return (r.data ?? []) as FullShift[];
  };
  const weekOf = (day: string) => {
    const dow = new Date(`${day}T12:00:00Z`).getUTCDay();
    const first = addDays(day, -((dow - (s.week_start ?? 1) + 7) % 7));
    return {from: zonedIso(first, "00:00", timeZone), to: zonedIso(addDays(first, 7), "00:00", timeZone)};
  };
  // Each person's hours in a week: their counted shifts, plus the trainings they're in (time inside a shift counts once).
  async function weekHours(day: string, people: string[]) {
    const week = weekOf(day);
    const [shifts, trainings] = await Promise.all([
      shiftsBetween(week.from, week.to, people),
      db.from("schedule_trainings").select("*, schedule_training_people(user_id)").eq("restaurant_id", rid).gte("starts_at", week.from).lt("starts_at", week.to),
    ]);
    const inWeek = shifts.filter(x => x.starts_at >= week.from && x.starts_at < week.to);
    const existing = ((trainings.data ?? []) as (Omit<TeamTraining, "people"> & {schedule_training_people?: {user_id: string}[]})[])
      .map(({schedule_training_people: who, ...t}) => ({...t, people: (who ?? []).map(p => p.user_id)}));
    const extra = trainingHoursByPerson(existing, inWeek);
    const hours = new Map(people.map(id => [id, inWeek.filter(x => x.user_id === id).reduce((sum, x) => sum + countedHours(x), 0) + (extra.get(id) ?? 0)]));
    return {hours, shifts: inWeek};
  }

  async function trainingFacts(t: Exclude<ReturnType<typeof checkTraining>, string>) {
    const ids = invitedPeople(t.audience, team.map(m => ({user_id: m.user_id, role: m.role ?? ""})), sched, t.positions, t.userIds);
    const invited = ids.map(id => ({id, name: nameOf(id)}));
    const from = zonedIso(t.day, t.start, timeZone), to = zonedIso(t.day, t.end, timeZone);
    const weekday = new Date(`${t.day}T12:00:00Z`).getUTCDay();
    const [off, away, week] = await Promise.all([
      db.from("time_off_requests").select("user_id, status").eq("restaurant_id", rid).in("status", ["approved", "pending"]).lte("starts_on", t.day).gte("ends_on", t.day),
      db.from("schedule_unavailability").select("user_id, starts, ends, approved").eq("restaurant_id", rid).eq("weekday", weekday),
      weekHours(t.day, ids),
    ]);
    const offRows = (off.data ?? []) as {user_id: string; status: string}[];
    const unavailable = new Set(((away.data ?? []) as {user_id: string; starts: string | null; ends: string | null; approved?: boolean}[])
      .filter(a => a.approved !== false && (!a.starts || !a.ends || (a.starts.slice(0, 5) < t.end && a.ends.slice(0, 5) > t.start))).map(a => a.user_id));
    const weekHoursWith = new Map<string, number>();
    for (const id of ids) weekHoursWith.set(id, (week.hours.get(id) ?? 0) + trainingExtraHours({starts_at: from, ends_at: to}, week.shifts.filter(x => x.user_id === id)));
    return {
      invited,
      offApproved: new Set(offRows.filter(r => r.status === "approved").map(r => r.user_id)),
      offPending: new Set(offRows.filter(r => r.status === "pending").map(r => r.user_id)),
      unavailable,
      onShift: new Set(week.shifts.filter(x => x.starts_at < to && x.ends_at > from).map(x => x.user_id)),
      weekHours: weekHoursWith,
      weeklyLimit,
    };
  }

  // Everything waiting for a manager, with the ids propose_decision takes.
  async function waiting() {
    const [timeOff, changes, away] = await Promise.all([
      db.from("time_off_requests").select("id, user_id, starts_on, ends_on, note").eq("restaurant_id", rid).eq("status", "pending").gte("ends_on", today.day).order("starts_on"),
      db.from("shift_changes").select("id, kind, requested_by, taker_id, note, shift:schedule_shifts!shift_changes_shift_id_fkey(starts_at, ends_at, position)").eq("restaurant_id", rid).eq("status", "pending"),
      db.from("schedule_unavailability").select("id, user_id, weekday, starts, ends, note").eq("restaurant_id", rid).eq("approved", false),
    ]);
    type ShiftBit = {starts_at: string; ends_at: string; position: string};
    const one = <T,>(v: T | T[] | null) => Array.isArray(v) ? v[0] ?? null : v;
    return {
      time_off: timeOff.error ? "Not available with your access." : (timeOff.data ?? []).map(r => ({id: r.id, person: nameOf(r.user_id), from: r.starts_on, to: r.ends_on, note: said(r.note)})),
      shift_changes: changes.error ? "Not available with your access." : (changes.data ?? []).map(c => { const sh = one(c.shift as ShiftBit | ShiftBit[] | null); return {id: c.id, kind: c.kind, from: nameOf(c.requested_by), to: c.taker_id ? nameOf(c.taker_id) : null, shift: sh ? `${whenText(sh.starts_at, sh.ends_at, timeZone, "en")} (${sh.position})` : null, note: said(c.note)}; }),
      availability: away.error ? "Not available with your access." : (away.data ?? []).map(a => ({id: a.id, person: nameOf(a.user_id), when: weeklyText(a.weekday, a.starts?.slice(0, 5) ?? null, a.ends?.slice(0, 5) ?? null, "en"), note: said(a.note)})),
    };
  }

  const say = (en: string, es: string) => lang === "es" ? es : en;
  async function decision(kind: DecisionKind, id: string, approve: boolean): Promise<ActionCard | string> {
    const gone = "That request isn't waiting any more (or the id is wrong). Call get_waiting again.";
    const warnings: CardWarning[] = [];
    if (kind === "time_off") {
      const r = (await db.from("time_off_requests").select("user_id, starts_on, ends_on, note, status").eq("id", id).eq("restaurant_id", rid).maybeSingle()).data as {user_id: string; starts_on: string; ends_on: string; note: string; status: string} | null;
      if (!r || r.status !== "pending") return gone;
      if (approve) {
        const [theirs, others] = await Promise.all([
          shiftsBetween(zonedIso(r.starts_on, "00:00", timeZone), zonedIso(addDays(r.ends_on, 1), "00:00", timeZone), [r.user_id]),
          db.from("time_off_requests").select("user_id").eq("restaurant_id", rid).eq("status", "approved").lte("starts_on", r.ends_on).gte("ends_on", r.starts_on),
        ]);
        if (theirs.length) warnings.push({tone: "warn", text: say(`${nameOf(r.user_id)} is on the schedule those days: ${theirs.slice(0, 3).map(x => `${datesText(localDay(new Date(x.starts_at), timeZone).day, localDay(new Date(x.starts_at), timeZone).day, lang)} ${timeText(x.starts_at, timeZone, lang)}`).join(", ")}. Find cover for ${theirs.length === 1 ? "that shift" : "those shifts"}.`,
          `${nameOf(r.user_id)} tiene turno esos días: ${theirs.slice(0, 3).map(x => `${datesText(localDay(new Date(x.starts_at), timeZone).day, localDay(new Date(x.starts_at), timeZone).day, lang)} ${timeText(x.starts_at, timeZone, lang)}`).join(", ")}. Busca quién ${theirs.length === 1 ? "lo cubra" : "los cubra"}.`)});
        const alsoOff = [...new Set(((others.data ?? []) as {user_id: string}[]).map(o => nameOf(o.user_id)))];
        if (alsoOff.length) warnings.push({tone: "warn", text: say(`Also off then: ${alsoOff.join(", ")}.`, `También libres esos días: ${alsoOff.join(", ")}.`)});
        if (!theirs.length && !alsoOff.length) warnings.push({tone: "ok", text: say("No shifts those days, and no one else is off.", "No tiene turnos esos días y nadie más está libre.")});
      }
      return decisionCard(kind, id, approve, nameOf(r.user_id), [{label: "Dates", value: datesText(r.starts_on, r.ends_on, lang)}, ...(r.note ? [{label: "Note", value: r.note}] : [])], warnings, lang);
    }
    if (kind === "availability") {
      const a = (await db.from("schedule_unavailability").select("user_id, weekday, starts, ends, note, approved").eq("id", id).eq("restaurant_id", rid).maybeSingle()).data as {user_id: string; weekday: number; starts: string | null; ends: string | null; note: string; approved: boolean} | null;
      if (!a || a.approved) return gone;
      if (approve) {
        const soon = await shiftsBetween(new Date().toISOString(), new Date(Date.now() + 28 * 864e5).toISOString(), [a.user_id]);
        const clash = soon.filter(x => new Date(`${localDay(new Date(x.starts_at), timeZone).day}T12:00:00Z`).getUTCDay() === a.weekday);
        warnings.push(clash.length
          ? {tone: "warn", text: say(`${nameOf(a.user_id)} has ${clash.length} ${clash.length === 1 ? "shift" : "shifts"} on that day in the next 4 weeks.`, `${nameOf(a.user_id)} tiene ${clash.length} ${clash.length === 1 ? "turno" : "turnos"} ese día en las próximas 4 semanas.`)}
          : {tone: "ok", text: say("No shifts on that day in the next 4 weeks.", "No tiene turnos ese día en las próximas 4 semanas.")});
      }
      return decisionCard(kind, id, approve, nameOf(a.user_id), [{label: "Can't work", value: weeklyText(a.weekday, a.starts?.slice(0, 5) ?? null, a.ends?.slice(0, 5) ?? null, lang)}, ...(a.note ? [{label: "Note", value: a.note}] : [])], warnings, lang);
    }
    type ShiftBit = {starts_at: string; ends_at: string; position: string};
    const c = (await db.from("shift_changes").select("kind, status, requested_by, taker_id, note, shift:schedule_shifts!shift_changes_shift_id_fkey(starts_at, ends_at, position), swap:schedule_shifts!shift_changes_swap_shift_id_fkey(starts_at, ends_at, position)").eq("id", id).eq("restaurant_id", rid).maybeSingle()).data as
      {kind: string; status: string; requested_by: string; taker_id: string | null; note: string; shift: ShiftBit | ShiftBit[] | null; swap: ShiftBit | ShiftBit[] | null} | null;
    if (!c || c.status !== "pending") return gone;
    const one = (v: ShiftBit | ShiftBit[] | null) => Array.isArray(v) ? v[0] ?? null : v;
    const shift = one(c.shift), swap = one(c.swap);
    const what = c.kind === "swap" ? say("Swap", "Cambio") : c.kind === "offer" ? say("Gives the shift away", "Regala el turno") : say("Drops the shift", "Suelta el turno");
    if (approve && c.taker_id && shift) {
      const day = localDay(new Date(shift.starts_at), timeZone).day;
      const week = await weekHours(day, [c.taker_id]);
      const added = (Date.parse(shift.ends_at) - Date.parse(shift.starts_at)) / 36e5 - (swap ? (Date.parse(swap.ends_at) - Date.parse(swap.starts_at)) / 36e5 : 0);
      const total = Math.round(((week.hours.get(c.taker_id) ?? 0) + added) * 100) / 100;
      warnings.push(total > weeklyLimit
        ? {tone: "warn", text: say(`${nameOf(c.taker_id)} would reach ${total} h that week (limit ${weeklyLimit}).`, `${nameOf(c.taker_id)} pasaría a ${total} h esa semana (límite ${weeklyLimit}).`)}
        : {tone: "ok", text: say(`${nameOf(c.taker_id)} stays at ${total} h that week.`, `${nameOf(c.taker_id)} queda en ${total} h esa semana.`)});
    }
    return decisionCard(kind, id, approve, nameOf(c.requested_by), [
      {label: "Request", value: c.taker_id ? `${what} · ${nameOf(c.requested_by)} → ${nameOf(c.taker_id)}` : what},
      ...(shift ? [{label: "Shift", value: `${whenText(shift.starts_at, shift.ends_at, timeZone, lang)} · ${shift.position}`}] : []),
      ...(swap ? [{label: "For", value: `${whenText(swap.starts_at, swap.ends_at, timeZone, lang)} · ${swap.position}`}] : []),
      ...(c.note ? [{label: "Note", value: c.note}] : []),
    ], warnings, lang);
  }

  const client = new Anthropic({apiKey});
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (piece: object) => controller.enqueue(encoder.encode(JSON.stringify(piece) + "\n"));
      const history: Anthropic.Beta.BetaMessageParam[] = [...messages];
      let wrote = false;
      try {
        for (let round = 0; round < MAX_ROUNDS; round++) {
          const turn = client.beta.messages.stream({
            model: MODEL,
            max_tokens: 8000,
            output_config: {effort: "medium"},
            system,
            tools,
            messages: history,
          });
          let fresh = true;
          for await (const event of turn) {
            if (event.type === "content_block_delta" && event.delta.type === "text_delta" && event.delta.text) {
              send({text: fresh && wrote ? `\n\n${event.delta.text}` : event.delta.text});
              fresh = false; wrote = true;
            }
          }
          const message = await turn.finalMessage();
          if (message.stop_reason === "refusal") {
            if (!wrote) send({text: "I can't help with that one. Ask me about the schedule, the team's study or the shift reports."});
            break;
          }
          const calls = message.content.filter((block): block is Anthropic.Beta.BetaToolUseBlock => block.type === "tool_use");
          if (message.stop_reason !== "tool_use" || !calls.length) break;
          const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
          for (const call of calls) {
            send({working: WORKING[call.name] ?? (call.name.startsWith("propose_") ? "proposal" : "other")});
            const out = await run(call.name, (call.input ?? {}) as Record<string, unknown>, send);
            results.push({type: "tool_result", tool_use_id: call.id, content: out.content, ...(out.error ? {is_error: true} : {})});
          }
          history.push({role: "assistant", content: message.content}, {role: "user", content: results});
        }
        if (!wrote) send({error: "The assistant didn't answer. Try again."});
      } catch (error) {
        send({error: error instanceof Anthropic.RateLimitError ? "The assistant is busy. Try again in a minute."
          : error instanceof Anthropic.AuthenticationError ? "The assistant's key isn't valid. Ask the app's owner to check ANTHROPIC_API_KEY."
          : error instanceof Anthropic.APIError ? `The assistant service answered ${error.status ?? "an error"}. Try again.`
          : "The assistant stopped partway. Try again."});
      } finally {
        controller.close();
      }
    },
  });
  return new Response(stream, {headers: {"Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store"}});
}
