// On an iPhone the page stays slightly scrolled after the keyboard closes. Chat and the Tutor lock the page behind
// them, so nobody could scroll it back: the top bar stayed half hidden and its buttons didn't answer (Gaby, Dec 27).
// Called whenever the visible screen changes; it waits while someone is typing, because then the iPhone moves the page.
export function settlePage() {
  if (document.activeElement?.matches("input, textarea, select, [contenteditable=true]")) return;
  if (window.scrollY) window.scrollTo({top: 0, left: 0, behavior: "instant"});
}
