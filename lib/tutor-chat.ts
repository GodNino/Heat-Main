// How a coach reply is shown in the Tutor chat (app/tutor.tsx).
// A coach reply split into its parts: in a role-play the coach starts lines with Scene:, Guest: and
// Tip: (Escena:, Cliente:, Consejo: in Spanish), and each part gets its own look.
export type Part = {kind: "coach" | "scene" | "guest" | "tip"; text: string};
const label = (words: string) => new RegExp(`^(?:\\*\\*(?:${words})(?::\\*\\*|\\*\\*:)|(?:${words}):)\\s*`, "i");
const LABELS: [Part["kind"], RegExp][] = [["scene", label("scene|escena")], ["guest", label("guest|cliente|huésped")], ["tip", label("tip|consejo")]];
// Does the text so far end in a list item?
const LIST_LINE = /(?:^|\n)(?:•|\d+[.)]) [^\n]*$/;
function splitParts(text: string): Part[] {
  const parts: Part[] = [];
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    const found = LABELS.find(([, re]) => re.test(line));
    if (found) {
      const said = line.replace(found[1], "");
      const body = (found[0] === "scene" ? said.replace(/^[*(\s]+|[*)\s]+$/g, "") : found[0] === "guest" ? said.replace(/^[*"“\s]+|[*"”\s]+$/g, "") : said).trim();
      if (body) parts.push({kind: found[0], text: body});
      continue;
    }
    const last = parts.at(-1);
    // A list keeps one item per line; its dashes become dots (Gaby, Dec 28). Other lines are one paragraph.
    const item = line.match(/^(?:[-–•]|\*(?!\*))\s+(.+)$/)?.[1];
    const listed = item ? `• ${item}` : /^\d+[.)]\s/.test(line) ? line : "";
    if (listed) {
      if (last?.kind === "coach") last.text = `${last.text.trimEnd()}\n${listed}`;
      else parts.push({kind: "coach", text: listed});
      continue;
    }
    if (!line) { if (last?.kind === "coach") last.text += "\n"; continue; }
    if (last?.kind === "coach") last.text = `${last.text.trimEnd()}${last.text.endsWith("\n") ? "\n\n" : LIST_LINE.test(last.text) ? "\n" : " "}${line}`;
    else parts.push({kind: "coach", text: line});
  }
  return parts.map(part => ({...part, text: part.text.trim()})).filter(part => part.text);
}

// The parts as shown: a scene keeps only the action, and anything quoted in it (the guest talking) moves
// into the guest card; what the guest says in a row is one card (Gaby, Dec 18).
export function partsOf(text: string): Part[] {
  const out: Part[] = [];
  const add = (part: Part) => {
    const last = out.at(-1);
    if (part.kind === "guest" && last?.kind === "guest") last.text = `${last.text} ${part.text}`;
    else out.push({...part});
  };
  for (const part of splitParts(text)) {
    if (part.kind !== "scene") { add(part); continue; }
    const said = [...part.text.matchAll(/["“]([^"”]+)["”]/g)].map(m => m[1].trim()).filter(Boolean);
    const action = part.text.replace(/["“][^"”]+["”]/g, " ").replace(/\s+/g, " ").replace(/^[\s.,;:(*]+|[\s,;:)*]+$/g, "").trim();
    if (action) add({kind: "scene", text: action.replace(/\.$/, "")});
    for (const words of said) add({kind: "guest", text: words});
  }
  return out;
}
