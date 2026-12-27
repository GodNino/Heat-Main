"use client";
// Type-to-find field for managers: matches dish names only (not ingredients), shows a short list under the field.
// Pre-shift and Events share it. `detail` replaces the category line under each dish (Events shows its allergen
// codes there); `onFree` lets a dish that isn't in the library be kept as typed.
import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import type { MenuItem } from "@/lib/menu";
import { categoryOf, contentTypeOf, type ContentType } from "@/lib/categories";

export const dishKey = (text: string) => text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

export function DishPicker({ id, items, placeholder, disabled, excludedIds, onPick, detail, warn, onFree }: {
  id: string; items: MenuItem[]; placeholder: string; disabled?: boolean; excludedIds?: string[]; onPick: (item: MenuItem) => void;
  detail?: (item: MenuItem) => string; onFree?: (text: string) => void;
  // Marks the detail line as a warning (Events: a dish a guest is allergic to).
  warn?: (item: MenuItem) => boolean;
}) {
  const [text, setText] = useState("");
  const q = dishKey(text);
  const taken = excludedIds ?? [];
  const results = useMemo(() => {
    if (!q) return [];
    const hits = items.filter(item => dishKey(item.name).includes(q));
    return [...hits.filter(item => dishKey(item.name).startsWith(q)), ...hits.filter(item => !dishKey(item.name).startsWith(q))];
  }, [items, q]);
  const shown = results.slice(0, 8);
  const typeName: Record<ContentType, string> = { food: "Food", cocktails: "Cocktails", wine: "Wine & Sake" };
  const pick = (item: MenuItem) => { if (taken.includes(item.id)) return; onPick(item); setText(""); };
  const free = () => { const typed = text.trim(); if (!typed || !onFree) return; onFree(typed); setText(""); };
  return (
    <div className="dish-picker">
      <div className="dish-picker-field">
        <Search size={18} aria-hidden="true" className="dish-picker-lens" />
        <input
          id={id}
          type="search"
          autoComplete="off"
          disabled={disabled}
          value={text}
          style={{ paddingLeft: 44 }}
          placeholder={placeholder}
          onChange={event => setText(event.target.value)}
          onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); const first = shown.find(item => !taken.includes(item.id)); if (first) pick(first); else free(); } }}
        />
      </div>
      {q && !disabled && (shown.length ? (
        <div className="dish-picker-results">
          {shown.map(item => {
            const added = taken.includes(item.id);
            const line = detail ? detail(item) : [categoryOf(item), typeName[contentTypeOf(item)]].filter(Boolean).join(" · ");
            return (
              <button type="button" key={item.id} className="dish-picker-row" disabled={added} onClick={() => pick(item)}>
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">{item.name}</span>
                  {line && <span className={`${warn?.(item) ? "dish-picker-warn" : "muted"} block text-xs uppercase tracking-wider`}>{line}</span>}
                </span>
                {added && <span className="muted text-xs uppercase tracking-wider">Added</span>}
              </button>
            );
          })}
          {results.length > shown.length && <p className="muted dish-picker-more">{results.length - shown.length} more — keep typing to narrow it down.</p>}
        </div>
      ) : onFree ? (
        <div className="dish-picker-results">
          <button type="button" className="dish-picker-row" onClick={free}>
            <span className="min-w-0 flex-1">
              <span className="block font-semibold">{`Add “${text.trim()}” as written`}</span>
              <span className="muted block text-xs">Not in the library, so it has no allergen codes.</span>
            </span>
          </button>
        </div>
      ) : <p className="muted dish-picker-empty">No dish called “{text.trim()}”.</p>)}
    </div>
  );
}
