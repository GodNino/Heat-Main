// What each phone notification says, in the language the person chose (migration 039 keeps it per
// device). Short enough for a lock screen: a title and one line.
export const PUSH_EVENTS = ["preshift_posted", "study_assigned", "urgent_report", "retake_requested", "schedule_published", "time_off_requested", "time_off_decided",
  "shift_released", "shift_offered", "shift_change_pending", "shift_change_declined", "shift_change_decided", "sections_posted", "sidework_posted", "chat_message", "schedule_side_changed", "study_reminder", "team_notice",
  "shift_removed", "open_shift_posted", "open_shift_wanted", "open_shift_decided", "dish_review"] as const;
export type PushEvent = typeof PUSH_EVENTS[number];
/** Announced through schedule_audience (100) instead of push_audience. */
export const SCHEDULE_EVENTS: readonly string[] = ["shift_removed", "open_shift_posted", "open_shift_wanted", "open_shift_decided"];

const MESSAGES: Record<PushEvent, Record<"en" | "es", (place: string) => {title: string; body: string}>> = {
  preshift_posted: {
    en: place => ({title: "Pre-shift is up", body: `Today's board at ${place} is posted. Read it before service.`}),
    es: place => ({title: "Ya está el pre-turno", body: `El pre-turno de hoy en ${place} está publicado. Léelo antes del servicio.`}),
  },
  study_assigned: {
    en: place => ({title: "New dishes to study", body: `Your manager at ${place} assigned you dishes to study.`}),
    es: place => ({title: "Tienes platos para estudiar", body: `Tu manager en ${place} te asignó platos para estudiar.`}),
  },
  urgent_report: {
    en: place => ({title: "Urgent shift report", body: `${place}: an allergy incident or injury was reported. Open the report in HEAT.`}),
    es: place => ({title: "Reporte de turno urgente", body: `${place}: se reportó un incidente de alergia o una lesión. Abre el reporte en HEAT.`}),
  },
  schedule_published: {
    en: place => ({title: "Your schedule is out", body: `New or changed shifts at ${place}. Open HEAT to see them.`}),
    es: place => ({title: "Salió tu horario", body: `Hay turnos nuevos o cambios en ${place}. Abre HEAT para verlos.`}),
  },
  time_off_requested: {
    en: place => ({title: "Time off request", body: `Someone at ${place} asked for time off. Approve it in Schedule.`}),
    es: place => ({title: "Solicitud de día libre", body: `Alguien en ${place} pidió un día libre. Apruébalo en Horario.`}),
  },
  time_off_decided: {
    en: place => ({title: "Time off answered", body: `Your manager at ${place} answered your time off request.`}),
    es: place => ({title: "Respondieron tu día libre", body: `Tu manager en ${place} respondió tu solicitud de día libre.`}),
  },
  shift_released: {
    en: place => ({title: "A shift is up for grabs", body: `Someone in your position at ${place} can't make a shift. Take it in Schedule.`}),
    es: place => ({title: "Hay un turno disponible", body: `Alguien de tu puesto en ${place} no puede ir a un turno. Tómalo en Horario.`}),
  },
  shift_offered: {
    en: place => ({title: "Can you cover a shift?", body: `A coworker at ${place} asked you to cover or swap a shift. Answer in Schedule.`}),
    es: place => ({title: "¿Puedes cubrir un turno?", body: `Un compañero en ${place} te pidió cubrir o cambiar un turno. Responde en Horario.`}),
  },
  shift_change_pending: {
    en: place => ({title: "Shift change to approve", body: `A shift change at ${place} is waiting for a manager. Open Schedule.`}),
    es: place => ({title: "Cambio de turno por aprobar", body: `Un cambio de turno en ${place} espera a un manager. Abre Horario.`}),
  },
  shift_change_declined: {
    en: place => ({title: "They can't cover it", body: `Your coworker at ${place} said no to your shift. The shift is still yours.`}),
    es: place => ({title: "No pueden cubrirlo", body: `Tu compañero en ${place} dijo que no. El turno sigue siendo tuyo.`}),
  },
  shift_change_decided: {
    en: place => ({title: "Shift change answered", body: `Your manager at ${place} answered a shift change. Check your shifts.`}),
    es: place => ({title: "Respondieron un cambio de turno", body: `Tu manager en ${place} respondió un cambio de turno. Revisa tus turnos.`}),
  },
  sections_posted: {
    en: place => ({title: "Tonight's sections are out", body: `Your section at ${place} is ready. Open HEAT to see your tables and who you work with.`}),
    es: place => ({title: "Ya salieron las secciones", body: `Tu sección de hoy en ${place} está lista. Abre HEAT para ver tus mesas y con quién trabajas.`}),
  },
  sidework_posted: {
    en: place => ({title: "Your side work is out", body: `Tonight's side work at ${place} is ready. Open HEAT to see your jobs.`}),
    es: place => ({title: "Ya salió tu side work", body: `El side work de hoy en ${place} está listo. Abre HEAT para ver tus tareas.`}),
  },
  schedule_side_changed: {
    en: place => ({title: "Shifts to review", body: `The other side changed some of your shifts at ${place}. Review and publish them in Schedule.`}),
    es: place => ({title: "Turnos por revisar", body: `El otro lado cambió algunos de tus turnos en ${place}. Revísalos y publícalos en Horario.`}),
  },
  chat_message: {
    en: place => ({title: "New message", body: `You have a new message or notice from your team at ${place}. Open HEAT to read it.`}),
    es: place => ({title: "Mensaje nuevo", body: `Tienes un mensaje o aviso nuevo de tu equipo en ${place}. Abre HEAT para leerlo.`}),
  },
  // An important notice on everyone's dashboard (092).
  team_notice: {
    en: place => ({title: "Important notice", body: `Your team at ${place} posted an important notice. Open HEAT to read it.`}),
    es: place => ({title: "Aviso importante", body: `Tu equipo en ${place} publicó un aviso importante. Abre HEAT para leerlo.`}),
  },
  // The manager tapped Remind on an overdue dish (Dec 2026). Who may send it is the same as study_assigned.
  study_reminder: {
    en: place => ({title: "Reminder: dishes to study", body: `Your manager at ${place} is reminding you to study your assigned dishes.`}),
    es: place => ({title: "Recordatorio: platos para estudiar", body: `Tu manager en ${place} te recuerda estudiar los platos asignados.`}),
  },
  // A manager changed a dish and chose "Ask the team to review" (101). Goes to whoever has a quiz result on it.
  dish_review: {
    en: place => ({title: "A dish changed", body: `Your manager at ${place} updated a dish you were quizzed on. Read it and take the quiz again.`}),
    es: place => ({title: "Cambió un plato", body: `Tu manager en ${place} actualizó un plato de tus quizzes. Léelo y haz el quiz otra vez.`}),
  },
  shift_removed: {
    en: place => ({title: "A shift was removed", body: `Your manager at ${place} took one of your shifts off the schedule. Check your shifts.`}),
    es: place => ({title: "Quitaron un turno", body: `Tu manager en ${place} quitó uno de tus turnos del horario. Revisa tus turnos.`}),
  },
  open_shift_posted: {
    en: place => ({title: "Open shift", body: `${place} needs someone in your position. Ask for the shift in Schedule.`}),
    es: place => ({title: "Turno abierto", body: `${place} necesita a alguien de tu puesto. Pide el turno en Horario.`}),
  },
  open_shift_wanted: {
    en: place => ({title: "Someone wants an open shift", body: `Choose who works it at ${place}. Open Schedule.`}),
    es: place => ({title: "Alguien quiere un turno abierto", body: `Elige quién lo trabaja en ${place}. Abre Horario.`}),
  },
  open_shift_decided: {
    en: place => ({title: "Open shift answered", body: `Your manager at ${place} chose who works the open shift. Check your shifts.`}),
    es: place => ({title: "Respondieron el turno abierto", body: `Tu manager en ${place} eligió quién trabaja el turno abierto. Revisa tus turnos.`}),
  },
  retake_requested: {
    en: place => ({title: "Quiz retake request", body: `Someone at ${place} asked for another quiz attempt. Approve it from Home.`}),
    es: place => ({title: "Piden otro intento de quiz", body: `Alguien en ${place} pidió otro intento de quiz. Apruébalo desde Inicio.`}),
  },
};

/** What's on a pre-shift board, counted, so its notification can say what matters before it's opened. */
export type BoardSummary = {out: number; low: number; push: number; changed: number; added: number; note: boolean};

/** "1 out · 2 running low · 1 to push · and a note", or "" for an empty board. Spanish when lang is es. */
export function boardLine(b: BoardSummary, lang: string) {
  const es = lang === "es";
  const n = (count: number, en: string, one: string, many: string) => count ? `${count} ${es ? (count === 1 ? one : many) : en}` : "";
  const parts = [
    n(b.out, "out", "agotado", "agotados"), n(b.low, "running low", "por acabarse", "por acabarse"), n(b.push, "to push", "para recomendar", "para recomendar"),
    n(b.changed, "changed", "con cambios", "con cambios"), n(b.added, "new", "nuevo", "nuevos"),
  ].filter(Boolean);
  if (b.note) parts.push(parts.length ? (es ? "y una nota" : "and a note") : (es ? "Una nota del manager" : "A note from your manager"));
  return parts.join(" · ");
}

export function pushMessage(event: PushEvent, lang: string, place: string, board?: BoardSummary) {
  const words = MESSAGES[event][lang === "es" ? "es" : "en"](place || "HEAT");
  // A pre-shift board says what's on it (what's out first), so the team knows before opening HEAT.
  const line = event === "preshift_posted" && board ? boardLine(board, lang) : "";
  return {...words, ...(line ? {body: `${line}. ${lang === "es" ? "Léelo antes del servicio." : "Read it before service."}`} : {}), url: "/app", tag: event};
}

/** The automatic reminder the day before assigned study is due (app/api/study-reminders): the dishes by name. */
export function studyDueMessage(lang: string, place: string, dishes: string[]) {
  const es = lang === "es";
  const list = dishes.length > 3 ? `${dishes.slice(0, 3).join(", ")} ${es ? `y ${dishes.length - 3} más` : `and ${dishes.length - 3} more`}` : dishes.join(", ");
  const n = dishes.length;
  return {
    title: es ? "Para mañana" : "Due tomorrow",
    body: es ? `${n === 1 ? "1 plato" : `${n} platos`} para estudiar en ${place || "HEAT"} antes de mañana: ${list}.` : `${n === 1 ? "1 dish" : `${n} dishes`} to study at ${place || "HEAT"} by tomorrow: ${list}.`,
    url: "/app", tag: "study_due",
  };
}

/** When the doors open: what each person keeps an eye on the whole shift (app/api/sidework-alerts). It's a reminder,
 *  nothing to check off. notes: the job's own steps from Setup, when it has any. */
export function shiftReminderMessage(lang: string, jobs: string[], notes: string[]) {
  const es = lang === "es";
  return {
    title: `${es ? "Tu estación" : "Your station"}: ${jobs.join(", ")}`,
    body: notes.length ? `${es ? "Durante todo el turno" : "The whole shift"}: ${notes.slice(0, 3).join(", ")}.` : es ? "Mantenla lista durante todo el turno." : "Keep an eye on it the whole shift.",
    url: "/app", tag: "sidework_during",
  };
}

/** Two hours before the doors, when the side work isn't posted yet: to the managers. */
export function approveSideworkMessage(lang: string, place: string, service: string) {
  const es = lang === "es";
  const meal = es ? ({Lunch: "almuerzo", Brunch: "brunch", Dinner: "cena"} as Record<string, string>)[service] ?? service : service.toLowerCase();
  return {
    title: es ? "Falta publicar el side work" : "Side work isn't posted",
    body: es ? `El side work de ${meal} en ${place || "HEAT"} todavía no está publicado. Da las tareas en Side work, o deja que HEAT las reparta.` : `The ${meal} side work at ${place || "HEAT"} isn't posted yet. Give the jobs in Side work, or let HEAT fill them in.`,
    url: "/app", tag: "sidework_approve",
  };
}
