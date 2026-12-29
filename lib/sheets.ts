// What actually goes on the paper.
//
// Pure PDF builders take plain data and return bytes. The browser owns downloads.
//
// Two rules run through all of them.
//
// Paper has no colour and no tapping. A chip that is coral on a phone has to say
// what it means in words here, and anything you would have opened by tapping has
// to already be on the page. The photograph is the one exception; it is the thing
// a cook actually needs to see.
//
// Where an update date is available, sheets carry two dates: when it was printed, and when the content behind
// it last changed. A sheet in a binder is a copy of something that moved on
// without it, and the second date is how anybody finds that out.

import { type Jpeg, type SheetHeader } from "./pdf.ts";
import { say, startPrint, when, type PrintLang } from "./print-lang.ts";
import { plainMenuCard, plainAllergySheet, plainWordsSheet, plainGuideSheet, plainStandardSheet, plainQuizSheet, plainEmployeeSheet, plainPreshiftSheet, plainStorySheet, type StoryTopicInput, type EmployeeSheetInput } from "./plain-sheets.ts";
import type { MenuItem } from "./menu.ts";
import type { CardFieldRow } from "./card-fields.ts";
import type { CustomTerm } from "./glossary.ts";
import { contentTypeOf, CONTENT_LABELS } from "./categories.ts";
import { plainScheduleSheet, type ScheduleSheetInput } from "./schedule-sheet.ts";
import { scheduleWorkbookBytes } from "./schedule-workbook.ts";
import { plainShiftReportSheet, type ShiftReportSheetInput, plainEventSheet, type EventSheetInput, plainQuoteSheet, type QuoteSheetInput, plainSideworkSheet, type SideworkSheetInput } from "./plain-sheets.ts";
import { plainLaborSheet, type LaborSheetInput } from "./labor-sheet.ts";
import { plainSectionsSheet, type SectionsSheetInput } from "./sections-sheet.ts";

/* ---------------------------------------------------------------- shared --- */

export type SheetContext = {
  /** The restaurant's name, printed at the top of every page. */
  restaurant: string;
  /** When this was printed. Defaults to now. */
  printed?: Date;
  /** The sheet's language. Left out, it is the one the app is in (English on the server). */
  lang?: PrintLang;
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const asDate = (value: Date | string | null | undefined): Date | null => {
  if (!value) return null;
  // A bare calendar date ("2026-12-14") is that day where the restaurant is, not midnight UTC.
  const date = typeof value === "string" ? new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T12:00:00` : value) : value;
  return Number.isNaN(date.getTime()) ? null : date;
};

/**
 * "Mon, Dec 14", the way the app writes dates (print review, Dec 2026). The year is added only when it is not
 * this year's (or `year` is set), so an old "last updated" date still says how old it is.
 */
export function printDate(value: Date | string | null | undefined, year = false, now = new Date()): string {
  const date = asDate(value);
  if (!date) return "";
  const day = `${DAYS[date.getDay()]}, ${MONTHS[date.getMonth()]} ${date.getDate()}`;
  return year || date.getFullYear() !== now.getFullYear() ? `${day}, ${date.getFullYear()}` : day;
}

/** "5:02 PM". */
export function printTime(value: Date): string {
  const hours = value.getHours() % 12 || 12;
  return `${hours}:${String(value.getMinutes()).padStart(2, "0")} ${value.getHours() < 12 ? "AM" : "PM"}`;
}

/** A filename somebody can still read a month later, in a folder of thirty. */
export function slug(value: string): string {
  return (
    value
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "heat"
  );
}

function header(context: SheetContext, kind: string, updated?: string | Date | null): SheetHeader {
  startPrint(context.lang);
  const printed = context.printed ?? new Date();
  // "Printed Mon, Dec 14, 2026 at 5:02 PM": a sheet in a binder needs the year, and the time tells
  // two copies printed on the same day apart.
  return {
    restaurant: context.restaurant,
    kind: say(kind),
    printed: `${when(printDate(printed, true, printed))} ${say("at")} ${printTime(printed)}`,
    updated: when(printDate(updated ?? null, false, printed)) || undefined,
  };
}

/** A sheet, ready to hand to the browser: what to call the file, and the bytes. */
export type PrintedSheet = { filename: string; bytes: Uint8Array };

/* ------------------------------------------------------------- dish card --- */

export type DishCardInput = {
  item: MenuItem;
  /** The photograph, already decoded. Left out if it could not be fetched. */
  photo?: Jpeg | null;
  /** The restaurant's card-field settings: which extra fields print. Left out means the fields as shipped. */
  cardFields?: readonly CardFieldRow[];
};

export function dishCard(input: DishCardInput, context: SheetContext): PrintedSheet {
  const {item, photo, cardFields} = input;
  return {
    filename: `${slug(item.name)}.pdf`,
    bytes: plainMenuCard(item, photo, header(context, `${CONTENT_LABELS[contentTypeOf(item)].short} card`, item.updated_at), cardFields),
  };
}

/** Always receives the full restaurant glossary, independent of UI search. */
export function wordsSheet(words: CustomTerm[], context: SheetContext): PrintedSheet {
  return {filename: `${slug(context.restaurant)}-all-words.pdf`, bytes: plainWordsSheet(words, header(context, 'Words'))};
}

export function guideSheet(input: {word: CustomTerm; photo?: Jpeg | null}, context: SheetContext): PrintedSheet {
  return {filename: `${slug(input.word.term)}-guide.pdf`, bytes: plainGuideSheet(input.word, input.photo, header(context, 'Guide'))};
}

/* ------------------------------------------------------------------ quiz --- */

export type QuizQuestion = {
  prompt: string;
  options: string[];
  topic?: string;
  /** Index of the right answer. Absent means the quiz has no stored answer. */
  correct?: number;
  explanation?: string;
};

export type QuizInput = {
  itemName: string;
  questions: QuizQuestion[];
  updated?: string | Date | null;
  /**
   * The trainer's copy marks the answers and prints the explanations. The blank
   * copy is the one you hand out — and it is the only one a sheet can be, if the
   * quiz has no stored answers.
   */
  answers: boolean;
};

export function quizSheet(input: QuizInput, context: SheetContext): PrintedSheet {
  const withAnswers = input.answers && input.questions.some(q => Number.isInteger(q.correct) && q.correct! >= 0 && q.correct! < q.options.length);
  const name = slug(input.itemName);
  return {
    filename: withAnswers ? `${name}-quiz-answers.pdf` : `${name}-quiz.pdf`,
    bytes: plainQuizSheet(input, withAnswers, header(context, withAnswers ? 'Quiz / trainer' : 'Quiz', input.updated)),
  };
}

export function employeeSheet(input: EmployeeSheetInput, context: SheetContext): PrintedSheet {
  return {filename: `${slug(input.name)}-training-summary.pdf`, bytes: plainEmployeeSheet(input, header(context, 'Employee summary'))};
}

/* -------------------------------------------------------------- standard --- */

export type StandardInput = {
  title: string;
  summary?: string | null;
  steps: string[];
  updated?: string | Date | null;
  section?: string | null;
};

export function standardSheet(input: StandardInput, context: SheetContext): PrintedSheet {
  return {
    filename: `${slug(input.title)}-standard.pdf`,
    bytes: plainStandardSheet(input, header(context, 'Standard', input.updated)),
  };
}

/* ------------------------------------------------------------- pre-shift --- */

export type PreshiftEntry = { name: string; status: string; detail?: string };

export type PreshiftInput = {
  serviceDate: string | Date;
  note?: string | null;
  focus: string[];
  /** Grouped the way the board groups them, so paper and screen read alike. */
  groups: { label: string; entries: PreshiftEntry[] }[];
  postedBy?: string | null;
  updated?: string | Date | null;
};

export function preshiftSheet(input: PreshiftInput, context: SheetContext): PrintedSheet {
  // Service dates are calendar dates, not UTC timestamps.
  const serviceDate = typeof input.serviceDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input.serviceDate)
    ? `${input.serviceDate}T12:00:00` : input.serviceDate;
  const head = header(context, "Pre-shift board", input.updated);
  const date = printDate(serviceDate, false, context.printed ?? new Date());
  const stamp = typeof input.serviceDate === "string"
    ? input.serviceDate.slice(0, 10)
    : input.serviceDate.toISOString().slice(0, 10);
  return {
    filename: `preshift-${stamp}.pdf`,
    bytes: plainPreshiftSheet(input, when(date), head),
  };
}

/* --------------------------------------------------------------- allergy --- */

export type AllergyInput = {
  /** What was asked for, e.g. ["Shellfish"] or ["Peanut", "Sesame"]. */
  allergies: string[];
  items: MenuItem[];
  /**
   * The restaurant's own sections, in the order the library shows them. Optional:
   * without it the sheet falls back to the order the items arrive in.
   */
  sections?: readonly string[];
};

export function allergySheet(input: AllergyInput, context: SheetContext): PrintedSheet {
  const asked = input.allergies.filter(Boolean);
  const stamp = (context.printed ?? new Date()).toISOString().slice(0, 10);
  return {
    filename: `allergy-${slug(asked.join("-") || "check")}-${stamp}.pdf`,
    bytes: plainAllergySheet(input, header(context, "Allergy sheet")),
  };
}

/* ------------------------------------------------------------- our story --- */

export type StoryInput = {
  topics: StoryTopicInput[];
  /** The photograph for a single topic, already decoded. */
  photo?: Jpeg | null;
  updated?: string | Date | null;
};

/** One topic when given one, the whole story when given all of them. */
export function storySheet(input: StoryInput, context: SheetContext): PrintedSheet {
  const single = input.topics.length === 1;
  return {
    filename: single ? `${slug(input.topics[0].title)}-our-story.pdf` : `${slug(context.restaurant)}-our-story.pdf`,
    bytes: plainStorySheet({topics: input.topics, photo: input.photo}, header(context, 'Our story', input.updated)),
  };
}

/* -------------------------------------------------------------- schedule --- */

export function scheduleSheet(input: ScheduleSheetInput, context: SheetContext): PrintedSheet {
  return {
    filename: `${slug(context.restaurant)}-schedule-${input.start}.pdf`,
    bytes: plainScheduleSheet(input, header(context, "Schedule")),
  };
}

/** The same week as an Excel file, to edit or print from Excel or Google Sheets. */
export async function scheduleWorkbook(input: ScheduleSheetInput, context: SheetContext): Promise<PrintedSheet> {
  startPrint(context.lang);
  return {
    filename: `${slug(context.restaurant)}-schedule-${input.start}.xlsx`,
    bytes: await scheduleWorkbookBytes(input, `${context.restaurant} · ${say("Schedule")} · ${when(input.week)}`),
  };
}

/* ---------------------------------------------------------- shift report --- */

export function shiftReportSheet(input: ShiftReportSheetInput & { serviceDate: string; updated?: string | Date | null }, context: SheetContext): PrintedSheet {
  return {
    filename: `${slug(input.label)}-report-${input.serviceDate}.pdf`,
    bytes: plainShiftReportSheet(input, header(context, "Shift report", input.updated)),
  };
}

/* ----------------------------------------------------------------- labor --- */

export function laborSheet(input: LaborSheetInput, context: SheetContext): PrintedSheet {
  return {
    filename: `${slug(context.restaurant)}-labor${input.person ? `-${slug(input.person)}` : ""}-${input.start}${input.end === input.start ? "" : `-to-${input.end}`}.pdf`,
    bytes: plainLaborSheet(input, header(context, "Labor")),
  };
}

/* -------------------------------------------------------------- sections --- */

export function sectionsSheet(input: SectionsSheetInput, context: SheetContext): PrintedSheet {
  return {
    filename: `${slug(context.restaurant)}-floor-plan-${input.day}-${slug(input.service)}.pdf`,
    bytes: plainSectionsSheet(input, header(context, "Floor plan")),
  };
}

/* ----------------------------------------------------------------- events --- */

export type { EventSheetInput };

/** A private event's BEO, or its shorter kitchen copy, ready to print. */
export function eventSheet(input: EventSheetInput & { startsAt: string; updated?: string | Date | null }, context: SheetContext): PrintedSheet {
  const stamp = input.startsAt.slice(0, 10);
  return {
    filename: `${input.kitchen ? "kitchen" : "beo"}-${slug(input.name)}-${stamp}.pdf`,
    bytes: plainEventSheet(input, header(context, input.kitchen ? "Kitchen sheet" : "BEO", input.updated)),
  };
}

export type { QuoteSheetInput };

/** The quote a client gets for a private event (Events › Quote, 088). Built in the browser and in the email route. */
export function quoteSheet(input: QuoteSheetInput & { startsAt: string }, context: SheetContext): PrintedSheet {
  return {
    filename: `quote-${slug(input.name)}-${input.startsAt.slice(0, 10)}.pdf`,
    bytes: plainQuoteSheet(input, header({...context, lang: "en"}, "Event quote")),
  };
}

/* ------------------------------------------------------------- side work --- */

export type { SideworkSheetInput };

/** Tonight's side work, to pin up by the station (Tonight › More › Print side work). */
export function sideworkSheet(input: SideworkSheetInput & { day: string; service: string }, context: SheetContext): PrintedSheet {
  return {
    filename: `side-work-${input.day}-${slug(input.service)}.pdf`,
    bytes: plainSideworkSheet(input, header(context, "Side work")),
  };
}
