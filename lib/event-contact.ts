// An event's client contact is one line on the event ("Laura Klein · (305) 555-0142 · laura@brickell.com"), so
// older events keep working and nothing new is stored. The form shows it as three fields: name, phone, email.
export type Contact = {name: string; phone: string; email: string};
const EMAIL = /[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+/;

export function readContact(line: string): Contact {
  const out: Contact = {name: "", phone: "", email: ""};
  for (const raw of (line ?? "").split(/\s[·|]\s|\s*·\s*|\s*\|\s*|,\s+/)) {
    const part = raw.trim();
    if (!part) continue;
    if (!out.email && EMAIL.test(part)) out.email = part.match(EMAIL)![0];
    else if (!out.phone && /\d{3}/.test(part) && /^[\d\s()+.\-x]+$/i.test(part)) out.phone = part;
    else out.name = out.name ? `${out.name} · ${part}` : part;
  }
  return out;
}

export const writeContact = (c: Contact) => [c.name, c.phone, c.email].map(s => s.trim()).filter(Boolean).join(" · ").slice(0, 200);
