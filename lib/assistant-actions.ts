// What the managers' assistant can get done, as cards the manager confirms (Diego, Dec 2026; mockup
// docs/mockups/asistente-acciones.html). The assistant only fills in a card. The checks a person
// would make before tapping (who has the day off, who passes the overtime limit, who is already on
// a shift) are made here, by code, so a card's warnings are right whatever the model writes.
// Confirming runs the app's own calls with the manager's sign-in (app/assistant.tsx).
//
// Pure functions, so the route (app/api/assistant) and the tests share them. Everything a card says
// is written here in the manager's language (en or es); the card's labels are English and the
// screen translates them.

export type Lang = "en" | "es";
export type CardPerson = {name: string; out?: boolean};
export type CardWarning = {tone: "warn" | "ok"; text: string};
export type ActionRun =
  | {kind: "study"; learners: string[]; items: string[]; note: string}
  | {kind: "training"; row: {title: string; place: string; note: string; audience: string; positions: string[]; starts_at: string; ends_at: string}; people: string[]}
  | {kind: "notice"; row: {title: string; body: string; event_at: string | null; expires_at: string}; phones: boolean}
  | {kind: "time_off" | "shift_change" | "availability"; id: string; approve: boolean}
  | {kind: "message"; to: string; body: string};
export type ActionCard = {
  /** English, translated on screen: "Team training", "Notice for the team"... */
  heading: string;
  title: string;
  facts: {label: string; value: string}[];
  people?: CardPerson[];
  warnings: CardWarning[];
  run: ActionRun;
};

export const DEFAULT_TRAINING_HOURS = 2;
const say = (lang: Lang, en: string, es: string) => lang === "es" ? es : en;
const locale = (lang: Lang) => lang === "es" ? "es-US" : "en-US";
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]?\d|2[0-3]):[0-5]\d$/;
const clean = (v: unknown, max: number) => typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "";
const realDay = (v: unknown): v is string => typeof v === "string" && DAY.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().startsWith(v);
export const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

// A wall-clock day and time in the restaurant's time zone, as an exact moment (ISO).
export function zonedIso(day: string, time: string, timeZone: string) {
  const [y, m, d] = day.split("-").map(Number);
  const [h, min] = time.split(":").map(Number);
  const wall = Date.UTC(y, m - 1, d, h, min);
  const offset = (at: number) => {
    const parts = new Intl.DateTimeFormat("en-US", {timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit"}).formatToParts(new Date(at));
    const get = (type: string) => Number(parts.find(p => p.type === type)?.value);
    return Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second")) - at;
  };
  let at = wall - offset(wall);
  at = wall - offset(at);
  return new Date(at).toISOString();
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
export const dayText = (iso: string, timeZone: string, lang: Lang) =>
  cap(new Intl.DateTimeFormat(locale(lang), {timeZone, weekday: "long", month: "short", day: "numeric"}).format(new Date(iso)));
export const timeText = (iso: string, timeZone: string, lang: Lang) =>
  new Intl.DateTimeFormat(locale(lang), {timeZone, hour: "numeric", minute: "2-digit"}).format(new Date(iso));
// "Thursday, Dec 24 · 1:00 – 3:00 PM" in the restaurant's time zone.
export const whenText = (from: string, to: string, timeZone: string, lang: Lang) => `${dayText(from, timeZone, lang)} · ${timeText(from, timeZone, lang)} – ${timeText(to, timeZone, lang)}`;
const hoursText = (h: number) => `${Math.round(h * 100) / 100}`;
const names = (list: string[], lang: Lang) => list.length <= 4 ? list.join(", ") : `${list.slice(0, 4).join(", ")} ${say(lang, `and ${list.length - 4} more`, `y ${list.length - 4} más`)}`;

// ── Team training ──
export type TrainingInput = {title: string; day: string; start: string; end: string; place: string; note: string; audience: "everyone" | "foh" | "boh" | "positions" | "people"; positions: string[]; userIds: string[]; assumedLength: boolean};
const AUDIENCE_LIST = ["everyone", "foh", "boh", "positions", "people"] as const;

// The training the assistant asks for, or what's wrong with it (said to the assistant, in English).
export function checkTraining(input: Record<string, unknown>, today: string): TrainingInput | string {
  const title = clean(input.title, 80);
  if (!title) return "Give the training a short title.";
  if (!realDay(input.day)) return "Give day as YYYY-MM-DD.";
  if (input.day < today) return `That day has passed (today is ${today}). Ask the manager which day they mean.`;
  const start = typeof input.start === "string" ? input.start.trim() : "";
  if (!TIME.test(start)) return "Give start as HH:MM, 24-hour (1 pm is 13:00).";
  let end = typeof input.end === "string" ? input.end.trim() : "";
  const assumedLength = !end;
  if (!end) {
    const [h, m] = start.split(":").map(Number);
    end = h + DEFAULT_TRAINING_HOURS > 23 ? "23:59" : `${String(h + DEFAULT_TRAINING_HOURS).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
  }
  if (!TIME.test(end)) return "Give end as HH:MM, 24-hour, or leave it empty for two hours.";
  if (end.padStart(5, "0") <= start.padStart(5, "0")) return "The end must be after the start, on the same day.";
  const audience = AUDIENCE_LIST.find(a => a === input.audience);
  if (!audience) return "audience must be everyone, foh, boh, positions or people.";
  const positions = Array.isArray(input.positions) ? input.positions.filter((p): p is string => typeof p === "string" && !!p.trim()).map(p => p.trim()).slice(0, 20) : [];
  const userIds = Array.isArray(input.user_ids) ? [...new Set(input.user_ids.filter((p): p is string => typeof p === "string"))].slice(0, 200) : [];
  if (audience === "positions" && !positions.length) return "List the positions (from get_team) when audience is positions.";
  if (audience === "people" && !userIds.length) return "List the user_ids (from get_team) when audience is people.";
  return {title, day: input.day, start: start.padStart(5, "0"), end: end.padStart(5, "0"), place: clean(input.place, 60), note: clean(input.note, 300), audience, positions, userIds, assumedLength};
}

export type TrainingFacts = {
  /** The people the audience covers, before anyone is left out. */
  invited: {id: string; name: string}[];
  /** Approved time off on that day: left out. */
  offApproved: Set<string>;
  /** Time off still waiting for an answer on that day. */
  offPending: Set<string>;
  /** Marked not available (accepted) at that time. */
  unavailable: Set<string>;
  /** Already on a shift that overlaps the training. */
  onShift: Set<string>;
  /** Their week's hours with the training, for those who'd pass the limit. */
  weekHours: Map<string, number>;
  weeklyLimit: number;
};

const AUDIENCE_TEXT: Record<TrainingInput["audience"], [string, string]> = {everyone: ["Everyone", "Todo el equipo"], foh: ["Front of house", "Todo el FOH"], boh: ["Kitchen", "Toda la cocina"], positions: ["", ""], people: ["", ""]};

export function trainingCard(t: TrainingInput, facts: TrainingFacts, timeZone: string, lang: Lang): ActionCard | string {
  const going = facts.invited.filter(p => !facts.offApproved.has(p.id));
  if (!going.length) return "No one would go: nobody on the team matches, or everyone has that day off. Ask the manager who it's for.";
  const starts_at = zonedIso(t.day, t.start, timeZone);
  const ends_at = zonedIso(t.day, t.end, timeZone);
  const length = (Date.parse(ends_at) - Date.parse(starts_at)) / 36e5;
  const nameOf = (id: string) => facts.invited.find(p => p.id === id)?.name ?? "";
  const group = t.audience === "positions" ? t.positions.join(", ") : t.audience === "people" ? "" : say(lang, ...AUDIENCE_TEXT[t.audience]);
  const count = say(lang, going.length === 1 ? "1 person" : `${going.length} people`, going.length === 1 ? "1 persona" : `${going.length} personas`);
  const warnings: CardWarning[] = [];
  if (t.assumedLength) warnings.push({tone: "warn", text: say(lang, `You didn't say how long, so I put ${DEFAULT_TRAINING_HOURS} hours.`, `No dijiste cuánto dura, así que puse ${DEFAULT_TRAINING_HOURS} horas.`)});
  const off = facts.invited.filter(p => facts.offApproved.has(p.id)).map(p => p.name);
  if (off.length) warnings.push({tone: "warn", text: say(lang, `Day off approved, so left out: ${names(off, lang)}.`, `Tienen el día libre aprobado, así que no van: ${names(off, lang)}.`)});
  const waiting = going.filter(p => facts.offPending.has(p.id)).map(p => p.name);
  if (waiting.length) warnings.push({tone: "warn", text: say(lang, `Asked for that day off (still waiting): ${names(waiting, lang)}.`, `Pidieron ese día libre (sin respuesta): ${names(waiting, lang)}.`)});
  const unavailable = going.filter(p => facts.unavailable.has(p.id)).map(p => p.name);
  if (unavailable.length) warnings.push({tone: "warn", text: say(lang, `Not available at that time: ${names(unavailable, lang)}.`, `No están disponibles a esa hora: ${names(unavailable, lang)}.`)});
  for (const p of going) {
    const hours = facts.weekHours.get(p.id);
    if (hours != null && hours > facts.weeklyLimit) warnings.push({tone: "warn", text: say(lang, `${p.name} would reach ${hoursText(hours)} h that week (limit ${facts.weeklyLimit}).`, `${p.name} pasaría a ${hoursText(hours)} h esa semana (límite ${facts.weeklyLimit}).`)});
  }
  const busy = going.filter(p => facts.onShift.has(p.id)).map(p => p.name);
  warnings.push(busy.length
    ? {tone: "warn", text: say(lang, `Already on a shift then: ${names(busy, lang)}. That time counts once.`, `Ya tienen turno a esa hora: ${names(busy, lang)}. Esas horas cuentan una sola vez.`)}
    : {tone: "ok", text: say(lang, "No one has a shift at that time.", "Nadie tiene turno a esa hora.")});
  return {
    heading: "Team training",
    title: t.title,
    facts: [
      {label: "When", value: whenText(starts_at, ends_at, timeZone, lang)},
      ...(t.place ? [{label: "Where", value: t.place}] : []),
      {label: "For", value: group ? `${group} · ${count}` : count},
      {label: "Hours", value: say(lang, `Paid · ${hoursText(length)} h each`, `Pagas · ${hoursText(length)} h por persona`)},
      ...(t.note ? [{label: "Note", value: t.note}] : []),
      {label: "Team", value: say(lang, "It's published and they get a notification.", "Se publica y les llega una notificación.")},
    ],
    people: [...going.map(p => ({name: p.name})), ...off.map(name => ({name, out: true}))],
    warnings,
    run: {kind: "training", row: {title: t.title, place: t.place, note: t.note, audience: t.audience, positions: t.audience === "positions" ? t.positions : [], starts_at, ends_at}, people: going.map(p => p.id)},
  };
}

// ── Notice on everyone's dashboard (092) ──
export function noticeCard(input: Record<string, unknown>, today: string, now: Date, timeZone: string, lang: Lang): ActionCard | string {
  const title = clean(input.title, 80);
  if (!title) return "Give the notice a short title.";
  const body = typeof input.body === "string" ? input.body.trim().slice(0, 600) : "";
  const day = typeof input.day === "string" ? input.day.trim() : "";
  const time = typeof input.time === "string" ? input.time.trim() : "";
  if (day && !realDay(day)) return "Give day as YYYY-MM-DD, or leave it empty.";
  if (day && day < today) return `That day has passed (today is ${today}).`;
  if (time && !TIME.test(time)) return "Give time as HH:MM, 24-hour, or leave it empty.";
  if (time && !day) return "A time needs a day too.";
  const event_at = day ? zonedIso(day, time ? time.padStart(5, "0") : "00:00", timeZone) : null;
  // It leaves the dashboards at the start of the day after its date, or 7 days after it is posted.
  const expires_at = day ? zonedIso(addDays(day, 1), "00:00", timeZone) : new Date(now.getTime() + 7 * 864e5).toISOString();
  const phones = input.phones !== false;
  const last = dayText(new Date(Date.parse(expires_at) - 1).toISOString(), timeZone, lang);
  const until = lang === "es" ? last.charAt(0).toLowerCase() + last.slice(1) : last;
  return {
    heading: "Notice for the team",
    title,
    facts: [
      ...(event_at ? [{label: "When", value: time ? `${dayText(event_at, timeZone, lang)} · ${timeText(event_at, timeZone, lang)}` : dayText(event_at, timeZone, lang)}] : []),
      ...(body ? [{label: "Message", value: body}] : []),
      {label: "Shows", value: say(lang, `On everyone's dashboard until ${until}.`, `En el inicio de todos hasta el ${until}.`)},
      {label: "Phones", value: phones ? say(lang, "They also get a notification.", "También les llega una notificación.") : say(lang, "Dashboard only.", "Solo en el inicio.")},
    ],
    warnings: [],
    run: {kind: "notice", row: {title, body, event_at, expires_at}, phones},
  };
}

// ── A direct message ──
export function messageCard(input: Record<string, unknown>, team: readonly {user_id: string; name: string}[], me: string): ActionCard | string {
  const to = team.find(m => m.user_id === input.user_id);
  if (!to) return "Use a user_id from get_team.";
  if (to.user_id === me) return "That is the manager themself.";
  const body = typeof input.text === "string" ? input.text.trim().slice(0, 1000) : "";
  if (!body) return "Write the message.";
  return {heading: "Private message", title: to.name, facts: [{label: "Send to", value: to.name}, {label: "Message", value: body}], warnings: [], run: {kind: "message", to: to.user_id, body}};
}

// ── Answers to what is waiting: time off, shift changes, availability ──
export type DecisionKind = "time_off" | "shift_change" | "availability";
export const DECISION_HEADINGS: Record<DecisionKind, string> = {time_off: "Time off", shift_change: "Shift change", availability: "Availability"};
export function decisionCard(kind: DecisionKind, id: string, approve: boolean, person: string, facts: {label: string; value: string}[], warnings: CardWarning[], lang: Lang): ActionCard {
  return {
    heading: DECISION_HEADINGS[kind],
    title: person,
    facts: [...facts, {label: "Answer", value: approve ? say(lang, "Approve", "Aprobar") : say(lang, "Don't approve", "No aprobar")}],
    warnings,
    run: {kind, id, approve},
  };
}
export const WEEKDAY_NAMES: Record<Lang, string[]> = {
  en: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
  es: ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"],
};
// "Every Monday · all day" or "Every Monday · 4:00 PM – 11:00 PM".
export function weeklyText(weekday: number, starts: string | null, ends: string | null, lang: Lang) {
  const day = WEEKDAY_NAMES[lang][weekday] ?? "";
  const clock = (t: string) => { const [h, m] = t.split(":").map(Number); return new Intl.DateTimeFormat(locale(lang), {timeZone: "UTC", hour: "numeric", minute: "2-digit"}).format(new Date(Date.UTC(2000, 0, 1, h, m))); };
  const hours = starts && ends ? `${clock(starts)} – ${clock(ends)}` : say(lang, "all day", "todo el día");
  return say(lang, `Every ${day} · ${hours}`, `Todos los ${day} · ${hours}`);
}
export function datesText(from: string, to: string, lang: Lang) {
  const f = (d: string) => cap(new Intl.DateTimeFormat(locale(lang), {timeZone: "UTC", weekday: "short", month: "short", day: "numeric"}).format(new Date(`${d}T12:00:00Z`)));
  return from === to ? f(from) : `${f(from)} – ${f(to)}`;
}

// ── Study (the earlier propose_assignment, as a card like the others) ──
export function studyCard(p: {learners: {id: string; name: string}[]; items: {id: string; name: string}[]; note: string}, lang: Lang): ActionCard {
  return {
    heading: "Give study",
    title: p.items.length === 1 ? p.items[0].name : say(lang, `${p.items.length} cards`, `${p.items.length} fichas`),
    facts: [
      {label: "What", value: p.items.map(i => i.name).join(", ")},
      {label: "Who", value: p.learners.map(l => l.name).join(", ")},
      ...(p.note ? [{label: "Note", value: p.note}] : []),
      {label: "They see", value: say(lang, "It appears on their Home to study.", "Les aparece en su inicio para estudiar.")},
    ],
    warnings: [],
    run: {kind: "study", learners: p.learners.map(l => l.id), items: p.items.map(i => i.id), note: p.note},
  };
}

// A card as one line in the conversation sent back to the assistant, so it knows what it showed
// and what the manager did with it ("change the time" then means that card).
export type CardState = "waiting" | "done" | "cancelled" | "replaced" | "failed";
export function cardSummary(card: ActionCard, state: CardState) {
  const facts = card.facts.map(f => `${f.label}: ${f.value}`).join("; ");
  const what = {waiting: "waiting for the manager", done: "confirmed and done", cancelled: "cancelled, nothing changed", replaced: "replaced by a newer card", failed: "confirm failed, nothing changed"}[state];
  return `[Card shown: ${card.heading} "${card.title}". ${facts}. Status: ${what}.]`;
}
