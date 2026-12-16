"use client";
// Standards and Our story topics for Assign study (087): the pages to pick from, each with its tag for one
// person (Read since it last changed / Not read / already assigned), and that person's readings.
import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import type { StudyPage } from "./assign-dishes";

export type TeamReading = {id: string; kind: "standard" | "story"; ref_id: string; title: string; note: string; due_on: string | null; created_at: string; read_at: string | null};
type Raw = {id: string; name: string; section: string; updated_at: string};

export function useStudyPages(restaurantId: string, learnerId?: string) {
  const [raw, setRaw] = useState<{standard: Raw[]; story: Raw[]}>({standard: [], story: []});
  const [readings, setReadings] = useState<TeamReading[]>([]);
  const load = useCallback(async () => {
    if (!supabase) return;
    const [sops, story, mine] = await Promise.all([
      supabase.from("sops").select("id, name, section, updated_at").eq("restaurant_id", restaurantId).order("sort_order").order("name"),
      supabase.from("story_topics").select("id, title, section, updated_at").eq("restaurant_id", restaurantId).order("sort_order").order("title"),
      learnerId ? supabase.rpc("team_member_readings", {rid: restaurantId, learner_id: learnerId}) : Promise.resolve({data: [], error: null}),
    ]);
    // Before database update 087 nothing can be assigned, so the tabs stay hidden.
    if (mine.error) { setRaw({standard: [], story: []}); setReadings([]); return; }
    setRaw({standard: (sops.data ?? []) as Raw[], story: ((story.data ?? []) as {id: string; title: string; section: string; updated_at: string}[]).map(t => ({id: t.id, name: t.title, section: t.section, updated_at: t.updated_at}))});
    setReadings((mine.data ?? []) as TeamReading[]);
  }, [restaurantId, learnerId]);
  useEffect(() => { void load(); }, [load]);
  const tagged = (kind: "standard" | "story", list: Raw[]): StudyPage[] => list.map(p => {
    const r = readings.find(x => x.kind === kind && x.ref_id === p.id);
    if (!learnerId) return {id: p.id, name: p.name, section: p.section};
    if (r && !r.read_at) return {id: p.id, name: p.name, section: p.section, given: true};
    const read = !!r?.read_at && new Date(r.read_at).getTime() >= new Date(p.updated_at).getTime();
    return {id: p.id, name: p.name, section: p.section, tag: read ? {text: "Already read", tone: "passed"} : r?.read_at ? {text: "Changed since", tone: "changed"} : {text: "Not read", tone: "changed"}};
  });
  return {pages: {standard: tagged("standard", raw.standard), story: tagged("story", raw.story)}, readings, reload: load};
}
