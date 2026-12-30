// The language of a printout (Gaby, Dec 28): the same one the app is in. Only the sheet's own words change
// (titles, labels, instructions, days, positions, allergen names). What the restaurant wrote, like dish names,
// descriptions, notes and steps, prints as it was written. A client's event quote always prints in English,
// like the one on screen and in the email (lib/sheets.ts quoteSheet).
import { translateText } from "./i18n-es.ts";

export type PrintLang = "en" | "es";
let lang: PrintLang = "en";

/** Each sheet starts here: the language asked for, or the one the page is in. The server and tests are in English. */
export function startPrint(wanted?: PrintLang) {
  lang = wanted ?? (typeof document !== "undefined" && document.documentElement.lang === "es" ? "es" : "en");
}
export const printLang = () => lang;

// Words that only exist on paper. Everything else comes from the app's own Spanish.
export const PRINT_ES: Record<string, string> = {
  "Printed": "Impreso", "Content last updated": "Última actualización", "Page": "Página", "of": "de", "at": "a las", "(continued)": "(continuación)", "(cont.)": "(cont.)",
  "Food card": "Ficha de plato", "Cocktails card": "Ficha de cóctel", "Cocktail card": "Ficha de cóctel", "Wine card": "Ficha de vino", "Wine & sake card": "Ficha de vino y sake", "Wine & Sake card": "Ficha de vino y sake",
  "Words": "Palabras", "Guide": "Guía", "Quiz": "Quiz", "Quiz / trainer": "Quiz / entrenador", "Employee summary": "Resumen del empleado", "Standard": "Estándar", "Pre-shift board": "Pre-turno",
  "Allergy sheet": "Hoja de alergias", "Our story": "Nuestra historia", "Schedule": "Horario", "Shift report": "Reporte del turno", "Labor": "Horas", "Sections": "Secciones", "Kitchen sheet": "Hoja de cocina", "BEO": "BEO", "Side work": "Side work",
  "Records can be incomplete. Confirm with the kitchen before answering a guest about allergies.": "Los registros pueden estar incompletos. Confirma con la cocina antes de responderle a un cliente sobre alergias.",
  "Price": "Precio", "Glass": "Copa o vaso", "Serve": "Servir a", "Vintage": "Añada", "Fire time": "Tiempo de salida", "Elaboration time": "Tiempo de elaboración", "What to say": "Qué decir",
  "Nothing recorded. This is not the same as safe.": "No hay nada registrado. Eso no quiere decir que sea seguro.", "None recorded.": "No hay nada registrado.",
  "Always ask the kitchen before answering a guest.": "Pregunta siempre a la cocina antes de responderle a un cliente.", "Always ask the bar before answering a guest.": "Pregunta siempre al bar antes de responderle a un cliente.",
  "Description": "Descripción", "Service": "Servicio", "Table setting": "Montaje de mesa", "Observations": "Observaciones", "Ingredients": "Ingredientes", "Sauces": "Salsas", "Source": "Fuente",
  "ALLERGENS": "ALÉRGENOS", "Allergens": "Alérgenos", "Cross-contact:": "Contacto cruzado:",
  "Unnamed item": "Sin nombre", "Allergy": "Alergia", "For a guest asking about": "Para un cliente que pregunta por", "item checked": "plato revisado", "items checked": "platos revisados", "ITEMS": "PLATOS",
  "Confirm current ingredients, sauces and preparation with the kitchen before answering a guest.": "Confirma con la cocina los ingredientes, las salsas y la preparación de hoy antes de responderle a un cliente.",
  "DO NOT SERVE": "NO SERVIR", "CROSS-CONTAMINATION": "CONTAMINACIÓN CRUZADA", "ASK THE KITCHEN": "PREGUNTA A LA COCINA", "NOTHING RECORDED": "NADA REGISTRADO",
  "The selected allergen is recorded in the item.": "El alérgeno elegido está registrado en el plato.", "Confirm preparation with the kitchen before offering.": "Confirma la preparación con la cocina antes de ofrecerlo.", "Incomplete records. Do not offer until confirmed.": "Registro incompleto. No lo ofrezcas hasta confirmarlo.",
  "No menu items to print.": "No hay platos para imprimir.", "All words": "Todas las palabras", "entry": "palabra", "entries": "palabras", "A to Z": "de la A a la Z", "No words to print.": "No hay palabras para imprimir.", "Other spellings": "Otras formas",
  "Say": "Se dice", "Means": "Significa", "The full guide": "La guía completa", "How we do it here": "Así lo hacemos aquí", "This standard has no steps yet.": "Este estándar todavía no tiene pasos.", "Trained by": "Entrenado por", "Date": "Fecha", "Name": "Nombre",
  "Quiz / trainer's copy": "Quiz / copia del entrenador", "Trainer's copy - answers marked. Keep this copy; do not hand it out.": "Copia del entrenador, con las respuestas marcadas. Guárdala; no la repartas.",
  "Tick one answer for each question.": "Marca una respuesta en cada pregunta.", "CORRECT": "CORRECTA", "Answer not recorded.": "Respuesta no registrada.", "Explanation": "Explicación", "Question": "Pregunta", "No questions to print.": "No hay preguntas para imprimir.",
  "Marked by hand - not recorded in HEAT. To have a score counted, take the quiz in the app.": "Se corrige a mano y no queda en HEAT. Para que cuente la nota, haz el quiz en la app.",
  "Passed": "Aprobado", "Needs practice": "Le falta práctica", "Not done": "Sin hacer", "Review needed": "Repasar", "Employee": "Empleado", "Item": "Plato", "Score": "Nota", "Status": "Estado", "Taken": "Veces", "LAST DONE": "ÚLTIMA VEZ", "Was": "Antes",
  "Not recorded": "Sin registrar", "Owner": "Dueño", "Editing": "Puede editar", "Read only": "Solo lectura", "Last quiz": "Último quiz", "none yet": "ninguno todavía", "Completed": "Completados", "Accuracy": "Aciertos", "None yet": "Ninguno", "To review": "Por repasar", "Assignments": "Asignados",
  "passed": "aprobados", "Wine & sake": "Vino y sake", "quizzed": "hechos", "right": "bien", "Needs attention": "Necesita atención", "below target": "bajo la meta", "Everything completed is at target.": "Todo lo que completó llega a la meta.", "Assigned training": "Entrenamiento asignado",
  "No quiz yet": "Sin quiz", "Due": "Para el", "Coaching notes": "Notas para acompañarlo", "Scores marked \"Was\" are previous scores that need review because the questions changed.": "Las notas marcadas \"Antes\" son anteriores y hay que repasarlas porque las preguntas cambiaron.",
  "At target": "En la meta", "Quizzes passed": "Quizzes aprobados", "Quizzes not yet completed": "Quizzes sin completar", "Nothing has been written here yet.": "Todavía no hay nada escrito aquí.", "topic": "tema", "topics": "temas", "More": "Más", "Untitled": "Sin título",
  "Sent to the team": "Enviado al equipo", "Not sent to the team yet": "Todavía sin enviar al equipo", "Doors open": "Abre a las", "No side work tonight.": "Esta noche no hay side work.", "JOB": "TAREA", "WHO": "QUIÉN", "INITIALS": "INICIALES", "JUST TONIGHT": "SOLO HOY", "Nobody yet": "Nadie todavía",
  "Ticking it on paper doesn't record it in HEAT. Tick it on your phone too.": "Marcarlo en papel no lo registra en HEAT. Márcalo también en tu teléfono.", "Team member": "Miembro del equipo",
  "report": "reporte", "Written by": "Escrito por", "Last changed by": "Último cambio de", "URGENT: allergy incident or injury reported": "URGENTE: se reportó un incidente de alergia o una lesión", "Night": "Noche", "Covers": "Cubiertos", "Sales": "Ventas", "Issues": "Problemas", "(urgent)": "(urgente)", "no details": "sin detalles", "From HEAT": "Desde HEAT",
  "Low stock / to order": "Poco stock / por pedir", "Shout-outs": "Reconocimientos", "For the next shift": "Para el próximo turno", "Notes": "Notas", "Nothing else was added to this report.": "No se agregó nada más a este reporte.",
  "Version": "Versión", "Guests": "Invitados", "guaranteed": "garantizados", "Room": "Salón", "Client contact": "Contacto del cliente", "Guests' allergies and diets": "Alergias y dietas de los invitados", "Guest": "Invitado", "Plan": "Plan", "No allergies recorded for this event.": "No hay alergias registradas para este evento.",
  "Always confirm with the kitchen before serving.": "Confirma siempre con la cocina antes de servir.", "Menu": "Menú", "No menu yet.": "Todavía no hay menú.", "Course": "Tiempo", "Run of show": "Programa", "Bar": "Bar", "Setup": "Montaje", "Team": "Equipo",
  "Pre-shift": "Pre-turno", "Tonight": "Hoy", "Posted by": "Publicado por", "From the manager": "Del manager", "Tonight's focus": "El foco de hoy", "Nothing is on the board for this service.": "No hay nada en el pre-turno de este servicio.",
  "TEAM": "EQUIPO", "DRAFT": "BORRADOR", "OVERTIME": "HORAS EXTRA", "Overtime": "Horas extra", "Hours": "Horas", "People": "Personas", "person": "persona", "people": "personas", "scheduled.": "programadas.", "Published shifts.": "Turnos publicados.", "Includes": "Incluye", "shift not published yet, marked DRAFT.": "turno sin publicar, marcado BORRADOR.", "shifts not published yet, marked DRAFT.": "turnos sin publicar, marcados BORRADOR.",
  "shift is a draft, not published yet.": "turno es un borrador, sin publicar.", "shifts are drafts, not published yet.": "turnos son borradores, sin publicar.", "Total": "Total",
  "Hot kitchen runner": "Runner de cocina caliente", "Cold kitchen runner": "Runner de cocina fría", "S.A. for the whole floor": "S.A. de todo el piso", "HOST": "HOST",
  "SERVERS": "MESEROS", "SERVER ASSISTANTS": "ASISTENTES", "No sections yet.": "Todavía no hay secciones.", "No S.A.s yet.": "Todavía no hay S.A.", "Pick-up": "Pick-up",
  "Shifts": "Turnos", "has no shifts in these dates.": "no tiene turnos en estas fechas.", "Hours by position": "Horas por puesto", "No shifts in these dates.": "No hay turnos en estas fechas.", "POSITION": "PUESTO", "PEOPLE": "PERSONAS", "HOURS": "HORAS", "Keep an eye on": "Para tener en cuenta",
};

/** A sheet's own words, in the printout's language. */
export function say(text: string): string {
  if (lang !== "es") return text;
  const cross = /^cross-contamination: (.+)$/i.exec(text);
  if (cross) return `contaminación cruzada: ${say(cross[1])}`;
  return PRINT_ES[text] ?? translateText(text) ?? text;
}
/** Words the app put together with dots, like "Server · Closer" or "Mon, Dec 28 · Dinner": each part on its own. */
export function sayParts(text: string): string {
  return lang === "es" ? text.split(" · ").map(part => when(say(part))).join(" · ") : text;
}

const DAY: Record<string, string> = {Sunday: "domingo", Monday: "lunes", Tuesday: "martes", Wednesday: "miércoles", Thursday: "jueves", Friday: "viernes", Saturday: "sábado", Sun: "dom", Mon: "lun", Tue: "mar", Wed: "mié", Thu: "jue", Fri: "vie", Sat: "sáb"};
const MONTH: Record<string, string> = {January: "enero", February: "febrero", March: "marzo", April: "abril", May: "mayo", June: "junio", July: "julio", August: "agosto", September: "septiembre", October: "octubre", November: "noviembre", December: "diciembre", Jan: "ene", Feb: "feb", Mar: "mar", Apr: "abr", Jun: "jun", Jul: "jul", Aug: "ago", Sep: "sep", Oct: "oct", Nov: "nov", Dec: "dic"};
const MONTH_DAY = new RegExp(`\\b(${Object.keys(MONTH).join("|")}) (\\d{1,2})\\b`, "g");
const DAY_NAME = new RegExp(`\\b(${Object.keys(DAY).join("|")})\\b`, "g");
const MEAL = /\b(Lunch|Dinner|Brunch)\b/g;
/** A date the app wrote: "Mon, Dec 14, 2026" → "lun, 14 dic 2026"; "Saturday, December 6 · Dinner" → "sábado, 6 de diciembre · Cena". */
export function when(text: string): string {
  if (lang !== "es") return text;
  return text
    .replace(MONTH_DAY, (_, month: string, day: string) => `${day}${month.length > 3 ? " de" : ""} ${MONTH[month]}`)
    .replace(/((?:ene|feb|mar|abr|may|mayo|jun|jul|ago|sep|oct|nov|dic|[a-z]+bre|enero|febrero|marzo|abril|junio|julio|agosto)), (\d{4})\b/g, "$1 $2")
    .replace(DAY_NAME, name => DAY[name])
    .replace(MEAL, meal => (({Lunch: "Almuerzo", Dinner: "Cena", Brunch: "Brunch"}) as Record<string, string>)[meal]);
}
