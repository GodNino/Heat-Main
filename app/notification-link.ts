"use client";
// Where a tapped notification should take the person (Dec 2026). The server puts the link in each
// notification (app/api/notify): /app?open=<event>&ref=<id>&r=<restaurant>&c=<chat>. This reads it when HEAT
// opens from the notification, or when HEAT was already open and the service worker passes it along.
import { useEffect, useRef } from "react";

export type NotificationLink = {open: string; ref: string; restaurant: string; chat: string};

function parse(search: string): NotificationLink | null {
  const q = new URLSearchParams(search);
  const open = q.get("open");
  return open ? {open, ref: q.get("ref") ?? "", restaurant: q.get("r") ?? "", chat: q.get("c") ?? ""} : null;
}

export function useNotificationLinks(onLink: (link: NotificationLink) => void) {
  const handler = useRef(onLink);
  useEffect(() => { handler.current = onLink; });
  useEffect(() => {
    const first = parse(window.location.search);
    if (first) {
      // Take the link out of the address, so a reload doesn't jump there again.
      const q = new URLSearchParams(window.location.search);
      for (const key of ["open", "ref", "r", "c", "t"]) q.delete(key);
      window.history.replaceState(null, "", `${window.location.pathname}${q.size ? `?${q}` : ""}${window.location.hash}`);
      handler.current(first);
    }
    if (!("serviceWorker" in navigator)) return;
    const listen = (event: MessageEvent) => {
      const data = event.data as {type?: string; url?: string} | null;
      if (data?.type !== "heat-open" || !data.url) return;
      const link = parse(new URL(data.url, window.location.origin).search);
      if (link) handler.current(link);
    };
    navigator.serviceWorker.addEventListener("message", listen);
    return () => navigator.serviceWorker.removeEventListener("message", listen);
  }, []);
}
