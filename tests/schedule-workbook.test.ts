import { test } from "node:test";
import assert from "node:assert/strict";
import JSZip from "jszip";
import { scheduleWorkbook } from "../lib/sheets.ts";
import type { ScheduleSheetInput } from "../lib/schedule-sheet.ts";

const days = ["Thu Dec 3", "Fri Dec 4", "Sat Dec 5", "Sun Dec 6", "Mon Dec 7", "Tue Dec 8", "Wed Dec 9"];
const empty = (): ScheduleSheetInput["rows"][number]["days"] => days.map(() => ({shifts: [], notes: []}));

test("the kitchen week downloads as an Excel file with every cook, shift and total", async () => {
  const carlos = {name: "Carlos <Head> & Co", hours: "44h", overtime: true, days: empty()};
  carlos.days[2] = {shifts: [{time: "2p–12a", detail: "Head Chef", draft: false}, {time: "9a–1p", detail: "Prep Cook", draft: true}], notes: []};
  carlos.days[6] = {shifts: [], notes: ["Time off · All day"]};
  const input: ScheduleSheetInput = {
    week: "Dec 3 – Dec 9 · BOH", start: "2026-12-03", days, drafts: 1, total: "50h",
    rows: [carlos, {name: "Miki", hours: "6h", overtime: false, days: empty()}],
    totals: days.map((_, i) => ({hours: i === 2 ? "14h" : "0h", people: i === 2 ? 1 : 0})),
  };
  const sheet = await scheduleWorkbook(input, {restaurant: "Osaka - Miami"});
  assert.equal(sheet.filename, "osaka-miami-schedule-2026-12-03.xlsx");

  const zip = await JSZip.loadAsync(sheet.bytes);
  for (const part of ["[Content_Types].xml", "_rels/.rels", "xl/workbook.xml", "xl/_rels/workbook.xml.rels", "xl/worksheets/sheet1.xml", "xl/styles.xml"]) {
    assert.ok(zip.file(part), `missing ${part}`);
  }
  const xml = await zip.file("xl/worksheets/sheet1.xml")!.async("string");
  for (const words of ["Osaka - Miami · Schedule · Dec 3 – Dec 9 · BOH", "Carlos &lt;Head&gt; &amp; Co", "44h · Overtime", "Thu Dec 3", "Wed Dec 9",
    "2p–12a · Head Chef\n9a–1p · Prep Cook · DRAFT", "Time off · All day", "1 person · 14h", "1 shift is a draft, not published yet."]) {
    assert.ok(xml.includes(words), `missing "${words}"`);
  }
  assert.ok(!xml.includes("Carlos <Head>"), "text is escaped, so the file still opens");
  assert.match(xml, /orientation="landscape" fitToWidth="1"/, "prints sideways, one page wide");
  assert.equal((xml.match(/<row /g) || []).length, 6, "title, heading, two people, totals, draft note");
});
