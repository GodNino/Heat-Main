// "Download everything": the restaurant's own records as spreadsheets (CSV) inside one .zip, for the owner.
// The rows come from restaurant_export (migration 102), a page at a time; this turns them into files a person
// can open in Excel or Google Sheets: names instead of ids, lists written out, one sheet per kind of record.
export const PAGE = 1000;

export type ExportPart = {part: string; file: string};
export const EXPORT_PARTS: readonly ExportPart[] = [
  {part: "team", file: "team/team"},
  {part: "study_given", file: "team/study-given"},
  {part: "quiz_results", file: "team/quiz-results"},
  {part: "group_chats", file: "team/group-chats"},
  {part: "team_notices", file: "team/notices"},
  {part: "recognition_rounds", file: "team/employee-of-the-month"},
  {part: "menu_items", file: "menu/menu"},
  {part: "menu_categories", file: "menu/categories"},
  {part: "menu_sections", file: "menu/sections"},
  {part: "card_fields", file: "menu/card-fields"},
  {part: "quiz_questions", file: "menu/quiz-questions"},
  {part: "glossary_terms", file: "binder/words"},
  {part: "sops", file: "binder/standards"},
  {part: "story_topics", file: "binder/our-story"},
  {part: "files", file: "binder/files"},
  {part: "schedule_shifts", file: "schedule/shifts"},
  {part: "time_off_requests", file: "schedule/time-off"},
  {part: "schedule_unavailability", file: "schedule/availability"},
  {part: "shift_changes", file: "schedule/shift-changes"},
  {part: "open_shifts", file: "schedule/open-shifts"},
  {part: "schedule_trainings", file: "schedule/trainings"},
  {part: "training_people", file: "schedule/training-people"},
  {part: "time_off_blocks", file: "schedule/blocked-days"},
  {part: "schedule_saved_weeks", file: "schedule/saved-weeks"},
  {part: "schedule_settings", file: "schedule/settings"},
  {part: "checklist_jobs", file: "side-work/jobs"},
  {part: "checklist_shifts", file: "side-work/days"},
  {part: "checklist_assignments", file: "side-work/given"},
  {part: "running_sidework_lists", file: "side-work/running-lists"},
  {part: "floor_plans", file: "side-work/floor-plans"},
  {part: "floor_maps", file: "side-work/floor-map"},
  {part: "shift_notes", file: "service/pre-shift"},
  {part: "shift_reports", file: "service/shift-reports"},
  {part: "events", file: "events/events"},
  {part: "event_history", file: "events/changes"},
  {part: "event_payments", file: "events/payments"},
  {part: "event_quotes", file: "events/quotes"},
  {part: "event_quote_sends", file: "events/quotes-sent"},
];

export type ExportRow = Record<string, unknown>;
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

// Any id of a person in a cell reads as their name.
export function named(text: string, names: ReadonlyMap<string, string>) {
  return text.replace(UUID, id => names.get(id.toLowerCase()) ?? id);
}

function cell(value: unknown, names: ReadonlyMap<string, string>) {
  if (value === null || value === undefined) return "";
  const plain = Array.isArray(value) && value.every(v => typeof v !== "object") ? value.join("; ")
    : typeof value === "object" ? JSON.stringify(value) : String(value);
  const text = named(plain, names);
  // A cell that starts like a formula would run in Excel; a quote mark in front keeps it as text.
  return (typeof value === "string" || Array.isArray(value)) && /^[=+\-@\t\r]/.test(text) && !/^[+-]?[\d.,\s()-]+$/.test(text) ? `'${text}` : text;
}

export function toCsv(rows: readonly ExportRow[], names: ReadonlyMap<string, string>) {
  const columns = [...new Set(rows.flatMap(row => Object.keys(row)))].filter(name => name !== "search");
  const quote = (text: string) => /[",\n\r]/.test(text) ? `"${text.replaceAll("\"", "\"\"")}"` : text;
  // The mark at the start tells Excel the accents are UTF-8.
  return "\uFEFF" + [columns.map(quote), ...rows.map(row => columns.map(name => quote(cell(row[name], names))))].map(line => line.join(",")).join("\r\n") + "\r\n";
}

// The photos and files the records mention: where each one lives, and its place in the .zip.
export type ExportFile = {bucket: string; path: string; as: string};
const safe = (name: string) => name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "-").replace(/^[.\s]+/, "").trim().slice(0, 80) || "file";
const ending = (path: string) => /\.[a-z0-9]{1,5}$/i.exec(path)?.[0].toLowerCase() ?? "";

export function filesIn(data: ReadonlyMap<string, readonly ExportRow[]>): ExportFile[] {
  const list: ExportFile[] = [];
  const taken = new Set<string>();
  const add = (bucket: string, path: unknown, folder: string, name: unknown) => {
    if (typeof path !== "string" || !path.trim()) return;
    const end = ending(path), base = safe(String(name ?? "")).replace(new RegExp(`${end.replace(".", "\\.")}$`, "i"), "");
    let as = `${folder}/${base}${end}`;
    for (let n = 2; taken.has(as.toLowerCase()); n++) as = `${folder}/${base} (${n})${end}`;
    taken.add(as.toLowerCase());
    list.push({bucket, path, as});
  };
  for (const row of data.get("menu_items") ?? []) add("menu-photos", row.photo_path, "photos/menu", row.name);
  for (const row of data.get("glossary_terms") ?? []) add("menu-photos", row.photo_path, "photos/words", row.term);
  for (const row of data.get("sops") ?? []) add("menu-photos", row.photo_path, "photos/standards", row.name);
  for (const row of data.get("story_topics") ?? []) add("menu-photos", row.photo_path, "photos/our-story", row.title);
  for (const row of data.get("files") ?? []) add("restaurant-files", row.path, row.folder ? `files/${safe(String(row.folder))}` : "files", row.name);
  return list;
}

export function readMe(restaurant: string, day: string, missing: readonly string[], withFiles: boolean, videos: number) {
  return [
    `${restaurant}: everything in HEAT, downloaded ${day}.`, "",
    "Each .csv file opens in Excel, Google Sheets or Numbers. Times are in UTC.",
    withFiles ? "Photos and files are in the photos, files and report-files folders." : "Photos and files were not included. Tick the box in HEAT to include them.",
    ...(videos ? [`Dish videos are not included (${videos}). Ask HEAT if you need them.`] : []),
    "Private chats between two people and who voted for whom are never included.",
    ...(missing.length ? ["", "These could not be downloaded. Try again, or ask HEAT:", ...missing.map(name => `- ${name}`)] : []), "",
  ].join("\r\n");
}
