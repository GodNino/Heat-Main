// An Assistant reply, read for the screen (Gaby, Dec 27; mockup knowledge-and-assistant.html, option B).
// The reply is plain text with a little markdown: paragraphs, "- " list lines, **bold**, and a last
// "Next: a | b | c" line of follow-up questions. A list line like "- **Label:** Ana (Server), Luis (Host)"
// whose names are all on the team becomes a group of name chips; anything else stays as text.

export type Person = {name: string; role?: string};
export type Chip = {name: string; detail: string};
export type Item = {label: string; text: string; chips: Chip[] | null};
export type Block = {kind: "p"; text: string; quiet: boolean} | {kind: "list"; items: Item[]};
export type Reply = {blocks: Block[]; next: string[]};

// Pieces of a line split on commas and "and"/"y", but never inside parentheses.
function splitNames(text: string): string[] {
  const out: string[] = [];
  let depth = 0, cur = "";
  const flush = () => { if (cur.trim()) out.push(cur.trim()); cur = ""; };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "(") depth++;
    if (ch === ")") depth = Math.max(0, depth - 1);
    if (depth === 0 && ch === ",") { flush(); continue; }
    if (depth === 0) {
      const rest = text.slice(i);
      const joiner = /^\s+(and|y)\s+/i.exec(rest);
      if (joiner) { flush(); i += joiner[0].length - 1; continue; }
    }
    cur += ch;
  }
  flush();
  return out.map(p => p.replace(/^(and|y)\s+/i, "").trim()).filter(Boolean);
}

const key = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

// Name chips for a list line, or null when any piece isn't a person on the team.
export function chipsFor(text: string, people: Person[]): Chip[] | null {
  if (!people.length) return null;
  const known = new Map(people.map(p => [key(p.name), p]));
  const pieces = splitNames(text.replace(/[.;]\s*$/, ""));
  if (!pieces.length) return null;
  const chips: Chip[] = [];
  for (const piece of pieces) {
    const m = /^(.+?)\s*(?:\((.*)\))?$/.exec(piece);
    const person = m ? known.get(key(m[1])) : undefined;
    if (!m || !person) return null;
    chips.push({name: person.name, detail: (m[2] ?? person.role ?? "").trim()});
  }
  return chips;
}

export function readReply(text: string, people: Person[]): Reply {
  const lines = text.replace(/\r/g, "").split("\n");
  let next: string[] = [];
  // The follow-ups: the last line that starts with "Next:".
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!lines[i].trim()) continue;
    const m = /^\s*\**(?:Next|Siguiente)\**\s*:\s*(.+)$/i.exec(lines[i]);
    if (m) { next = m[1].split("|").map(q => q.trim().replace(/^["“]|["”]$/g, "")).filter(Boolean).slice(0, 3); lines.splice(i, 1); }
    break;
  }
  const blocks: Block[] = [];
  let para: string[] = [];
  const endPara = () => { if (para.length) blocks.push({kind: "p", text: para.join(" ").trim(), quiet: false}); para = []; };
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) { endPara(); continue; }
    const bullet = /^(?:[-*•]|\d+[.)])\s+(.*)$/.exec(line);
    if (!bullet) { para.push(line); continue; }
    endPara();
    const body = bullet[1];
    const labelled = /^\*\*(.+?)\*\*\s*:?\s*(.*)$/.exec(body);
    const label = labelled ? labelled[1].replace(/:\s*$/, "").trim() : "";
    const rest = labelled ? labelled[2] : body;
    const item: Item = {label, text: rest, chips: label ? chipsFor(rest, people) : null};
    const last = blocks[blocks.length - 1];
    if (last?.kind === "list") last.items.push(item); else blocks.push({kind: "list", items: [item]});
  }
  endPara();
  // A closing line about where the answer comes from reads quietly.
  const tail = blocks[blocks.length - 1];
  if (blocks.length > 1 && tail.kind === "p" && /^(from|based on|según|de los|de la|del)\b/i.test(tail.text)) tail.quiet = true;
  return {blocks, next};
}

// Text with **bold** pieces, for rendering.
export function boldPieces(text: string): {text: string; bold: boolean}[] {
  const out: {text: string; bold: boolean}[] = [];
  const re = /\*\*(.+?)\*\*/g;
  let at = 0, m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m.index > at) out.push({text: text.slice(at, m.index), bold: false});
    out.push({text: m[1], bold: true});
    at = m.index + m[0].length;
  }
  if (at < text.length) out.push({text: text.slice(at).replace(/\*\*/g, ""), bold: false});
  return out;
}
