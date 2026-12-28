// The week's schedule as an Excel file (.xlsx), for a chef or a manager who wants to edit it, share it or print it
// from Excel or Google Sheets. It holds what the printed sheet holds (lib/schedule-sheet.ts): one row per person,
// one column per day, hours on the left and the day's totals at the bottom. As on paper, it says in words what the
// screen says in colour: each shift carries its position, a draft says DRAFT and time off says Time off.
//
// An .xlsx is a zip of a few XML files. This writes the smallest set Excel, Numbers and Google Sheets all open,
// with every text in the cell itself (no shared-strings table), and sets the page to print sideways on one page wide.
import { say, sayParts, when } from "./print-lang.ts";
import JSZip from "jszip";
import type { ScheduleSheetInput } from "./schedule-sheet.ts";

const esc = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
  // Characters XML 1.0 can't carry at all (a stray control character pasted into a note) are dropped.
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "");

/** "A", "B" … "Z", "AA": the column's letters. */
const column = (index: number) => { let n = index + 1, out = ""; while (n) { const r = (n - 1) % 26; out = String.fromCharCode(65 + r) + out; n = Math.floor((n - 1) / 26); } return out; };

// Styles, by their place in cellXfs below.
const PLAIN = 0, BOLD = 1, WRAP = 2, HEAD = 3, TITLE = 4;

function cell(col: number, row: number, value: string, style = PLAIN) {
  const ref = `${column(col)}${row}`;
  if (!value) return style ? `<c r="${ref}" s="${style}"/>` : "";
  return `<c r="${ref}" t="inlineStr" s="${style}"><is><t xml:space="preserve">${esc(value)}</t></is></c>`;
}

/** The day square's text: each shift on its own line, then any note (time off, unavailable). */
function dayText(day: ScheduleSheetInput["rows"][number]["days"][number]) {
  return [
    ...day.shifts.map(s => [s.time, sayParts(s.detail), s.draft ? say("DRAFT") : ""].filter(Boolean).join(" · ")),
    ...day.notes.map(sayParts),
  ].join("\n");
}

function sheetXml(input: ScheduleSheetInput, title: string) {
  const rows: string[] = [];
  let r = 1;
  rows.push(`<row r="${r}">${cell(0, r, title, TITLE)}</row>`);
  r += 2;
  const headRow = r;
  rows.push(`<row r="${r}">${[say("Name"), say("Hours"), ...input.days.map(when)].map((text, i) => cell(i, r, text, HEAD)).join("")}</row>`);
  for (const person of input.rows) {
    r += 1;
    const hours = person.overtime ? `${person.hours} · ${say("Overtime")}` : person.hours;
    rows.push(`<row r="${r}">${cell(0, r, person.name, BOLD)}${cell(1, r, hours, WRAP)}${person.days.map((day, i) => cell(i + 2, r, dayText(day), WRAP)).join("")}</row>`);
  }
  r += 1;
  rows.push(`<row r="${r}">${cell(0, r, say("Total"), HEAD)}${cell(1, r, input.total, HEAD)}${input.totals.map((t, i) => cell(i + 2, r, `${t.people} ${say(t.people === 1 ? "person" : "people")} · ${t.hours}`, HEAD)).join("")}</row>`);
  if (input.drafts) {
    r += 2;
    rows.push(`<row r="${r}">${cell(0, r, `${input.drafts} ${say(input.drafts === 1 ? "shift is a draft, not published yet." : "shifts are drafts, not published yet.")}`)}</row>`);
  }
  const widths = [24, 12, ...input.days.map(() => 20)].map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("");
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>
<sheetViews><sheetView workbookViewId="0"><pane xSplit="1" ySplit="${headRow}" topLeftCell="B${headRow + 1}" activePane="bottomRight" state="frozen"/></sheetView></sheetViews>
<cols>${widths}</cols>
<sheetData>${rows.join("")}</sheetData>
<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/>
<pageSetup orientation="landscape" fitToWidth="1" fitToHeight="0"/>
</worksheet>`;
}

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>
<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>
<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top/><bottom style="thin"><color auto="1"/></bottom><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="5">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"><alignment vertical="top" wrapText="1"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
<xf numFmtId="0" fontId="1" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

/** The .xlsx bytes for one week. `title` is the line at the top: "Osaka - Miami · Schedule · Dec 3 – Dec 9". */
export async function scheduleWorkbookBytes(input: ScheduleSheetInput, title: string): Promise<Uint8Array> {
  const zip = new JSZip();
  zip.file("[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`);
  zip.file("_rels/.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`);
  zip.file("xl/workbook.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheets><sheet name="Schedule" sheetId="1" r:id="rId1"/></sheets>
<definedNames><definedName name="_xlnm.Print_Titles" localSheetId="0">Schedule!$3:$3</definedName></definedNames>
</workbook>`);
  zip.file("xl/_rels/workbook.xml.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`);
  zip.file("xl/worksheets/sheet1.xml", sheetXml(input, title));
  zip.file("xl/styles.xml", STYLES);
  return zip.generateAsync({type: "uint8array", compression: "DEFLATE"});
}
