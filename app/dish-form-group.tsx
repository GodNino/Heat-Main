"use client";
// One group of the dish form (Gaby, Dec 27; mockup design-improvements): a card with its name and what is inside,
// opened with a tap. Closed, its boxes stay on the page, so nothing typed is lost and they are all still saved.
import type { ReactNode } from "react";
import { ChevronDown } from "lucide-react";

export function DishFormGroup({id, title, summary, open, onToggle, children}: {id: string; title: string; summary: ReactNode; open: boolean; onToggle: () => void; children: ReactNode}) {
  return <section className="panel df-card" data-group={id}>
    <h2 className="df-head"><button type="button" aria-expanded={open} aria-controls={`dish-group-${id}`} onClick={onToggle}>
      <span><b>{title}</b><small>{summary}</small></span>
      <ChevronDown size={16} aria-hidden="true" />
    </button></h2>
    <div id={`dish-group-${id}`} className="df-body" hidden={!open}>{children}</div>
  </section>;
}
