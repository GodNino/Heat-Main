// Tonight's side work, worked out from the schedule (migration 051). Pure functions, so the same
// rules run on the manager's screen and in tests:
//   * The closer is whoever starts latest in that service, per role (servers and S.A.s each have one).
//   * "One person" jobs rotate: each goes to whoever did it longest ago (from the last week's side
//     work), so the job you had yesterday goes to someone else even when tonight's team isn't
//     yesterday's. Everybody still gets a fair share: nobody gets a second job before everyone
//     has one. With no history, the list just moves one person along every day.
//   * "Everyone" jobs go to everybody in the role; "closer" jobs to that role's closer.
//   * A job set for certain weekdays only appears on those days.

import { worksService, type ServiceSettings, type Services } from "./services.ts";

export type Phase = "opening" | "during" | "closing";
export type Role = "server" | "sa";
export type Who = "one" | "all" | "closer";
export type RuledJob = {id: string; name: string; group_name: string; steps: string[]; sort_order: number; phase: Phase | null; role: Role | null; who: Who; days: number[]; due_by?: string | null; positions?: string[] | null};
export type OnShift = {user_id: string; name: string; shift_position: string; starts_at: string};
export type PlannedJob = {job: RuledJob; user_id: string | null; phase: Phase};
// A job someone was given on an earlier day (checklist_assignments), for the rotation.
export type PastJob = {job_id: string; user_id: string; day: string};

export const isServer = (position: string) => /^\s*server\s*$/i.test(position);
export const isHelper = (position: string) => /assistant|^\s*s\.?\s*a\.?\s*$|runner|busser/i.test(position);
// Which positions are servers and S.A.s here (schedule_settings, 060). A list the restaurant saved wins;
// without one (null), the usual names above decide.
export type SideRoles = {server_positions?: string[] | null; sa_positions?: string[] | null; dinner_starts?: number | null; services?: Services | null};
const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
export const roleOf = (position: string, roles: SideRoles = {}): Role | null => {
  const server = roles.server_positions ? roles.server_positions.some(p => sameName(p, position)) : isServer(position);
  if (server) return "server";
  const sa = roles.sa_positions ? roles.sa_positions.some(p => sameName(p, position)) : isHelper(position);
  return sa ? "sa" : null;
};

// The same for tonight's side work and floor plan: runners are their own group, not S.A.s, so they get no side work
// unless a manager gives them some (Gaby, Dec 2026). A restaurant that saved its own S.A. positions in Schedule
// settings still decides for itself.
export const nightRole = (position: string, roles: SideRoles = {}): Role | null =>
  !roles.sa_positions && /runner/i.test(position) && !isServer(position) ? null : roleOf(position, roles);

// Who a job is for (106): "server", "sa", "runner", "host", or another position's name in small letters.
/** A position's own key. Food runner, runner… are one; host, hostess, hosts are one. */
export const positionKey = (position: string) => /runner/i.test(position) ? "runner" : /^\s*host(ess)?(es|s)?\s*$/i.test(position) ? "host" : position.trim().toLowerCase();
/** The job's list; without one, its role, and a During reminder is for servers and S.A.s. A job given by hand: nobody. */
export const jobFor = (job: Pick<RuledJob, "phase" | "role" | "positions">): string[] =>
  !job.phase ? [] : job.positions?.length ? job.positions : job.phase === "during" ? ["server", "sa"] : job.role ? [job.role] : [];
/** Can someone in this position do it? "server" and "sa" are whoever the restaurant counts as one. */
export const canDo = (list: string[], position: string, roles: SideRoles = {}) => {
  const role = nightRole(position, roles);
  return (!!role && list.includes(role)) || list.includes(positionKey(position));
};

// Lunch is anything starting before 4pm; the rest is dinner.
// dinnerStarts is the restaurant's own hour (schedule_settings.dinner_starts, 063); 4pm unless set.
export const DINNER_STARTS = 16;
export const serviceOf = (startsAt: string, dinnerStarts = DINNER_STARTS) => new Date(startsAt).getHours() < dinnerStarts ? "Lunch" : "Dinner";
// The services a manager can pick. Brunch is the daytime service too (normally Saturday and Sunday, but the manager
// decides): it has the same people as Lunch, the day's shifts that start before 4pm, under its own name and its own
// floor plan and side work.
export const ALL_SERVICES = ["Brunch", "Lunch", "Dinner"] as const;
// Off until database update 054 has been run (Supabase SQL editor): until then a Brunch plan can't be saved, so the
// Brunch chip isn't offered. Switch to true once 054 is in.
export const BRUNCH_READY = true;
export const SERVICES = BRUNCH_READY ? ALL_SERVICES : ALL_SERVICES.filter(s => s !== "Brunch");
export const halfOf = (service: string) => service === "Dinner" ? "Dinner" : "Lunch";
// Where the screen starts: Dinner from 4pm, otherwise Brunch on a Saturday or Sunday and Lunch on the other days.
export const defaultServiceAt = (now = new Date(), brunch = BRUNCH_READY, dinnerStarts = DINNER_STARTS) => now.getHours() >= dinnerStarts ? "Dinner" : brunch && (now.getDay() === 0 || now.getDay() === 6) ? "Brunch" : "Lunch";

// A day number that goes up by one every calendar day, for the rotation.
export function dayNumber(day: string) {
  const [y, m, d] = day.split("-").map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / 864e5);
}
export const weekdayOf = (day: string) => new Date(dayNumber(day) * 864e5).getUTCDay();

// One entry per person (someone on two shifts in a service counts once, at their earliest start).
// The split is the restaurant's Services once saved (078, lib/services.ts), otherwise "Dinner starts at" (063).
export function peopleIn(service: string, onShift: OnShift[], split: number | ServiceSettings = DINNER_STARTS) {
  const seen = new Map<string, OnShift>();
  for (const p of onShift) {
    const works = typeof split === "number" ? serviceOf(p.starts_at, split) === halfOf(service) : worksService(p.starts_at, service, split);
    if (!works) continue;
    const had = seen.get(p.user_id);
    if (!had || Date.parse(p.starts_at) < Date.parse(had.starts_at)) seen.set(p.user_id, p);
  }
  return [...seen.values()];
}

// Whoever comes in last closes. Two people starting at the same latest time both close.
export function closers(people: OnShift[]) {
  if (!people.length) return [];
  const last = Math.max(...people.map(p => Date.parse(p.starts_at)));
  return people.filter(p => Date.parse(p.starts_at) === last).map(p => p.user_id);
}

export function planJobs(jobs: RuledJob[], people: OnShift[], day: string, history: PastJob[] = [], roles: SideRoles = {}): PlannedJob[] {
  const weekday = weekdayOf(day);
  const shift = dayNumber(day);
  // The last day each person did each job, before today.
  const lastDid = new Map<string, number>();
  for (const h of history) {
    const when = dayNumber(h.day);
    const key = `${h.job_id}|${h.user_id}`;
    if (when < shift && when > (lastDid.get(key) ?? -Infinity)) lastDid.set(key, when);
  }
  const planned: PlannedJob[] = [];
  for (const role of ["server", "sa"] as Role[]) {
    const team = people.filter(p => roleOf(p.shift_position, roles) === role).sort((a, b) => a.name.localeCompare(b.name) || a.user_id.localeCompare(b.user_id));
    const closing = closers(team);
    const mine = jobs.filter(j => j.phase && j.role === role && (!j.days.length || j.days.includes(weekday))).sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name));
    // "One person" jobs are matched all at once: nobody gets a second before everyone has one,
    // and a repeat of a recent job is only made when nothing else fits.
    const dealt: {at: number; job: RuledJob}[] = [];
    for (const job of mine) {
      const phase = job.phase!;
      if (job.who === "all") { for (const p of team) planned.push({job, user_id: p.user_id, phase}); continue; }
      if (job.who === "closer") { for (const id of closing.length ? closing : [null]) planned.push({job, user_id: id, phase}); continue; }
      dealt.push({at: planned.length, job});
      planned.push({job, user_id: null, phase});
    }
    if (!team.length || !dealt.length) continue;
    // Each person has a slot per job they might get tonight; a later slot costs more than any
    // repeat, which keeps the shares even.
    const slots = Math.ceil(dealt.length / team.length);
    const cost = dealt.map((d, t) => Array.from({length: team.length * slots}, (_, c) => {
      const i = c % team.length;
      const ago = shift - (lastDid.get(`${d.job.id}|${team[i].user_id}`) ?? -Infinity);
      // Yesterday's job costs most, a week ago least. The tiny last part keeps the day's place in
      // the rotation, so with no history the list just moves one person along.
      const place = ((i - (t + shift)) % team.length + team.length) % team.length;
      return 1000 * Math.floor(c / team.length) + Math.max(0, 8 - ago) + 1e-4 * place;
    }));
    matchJobs(cost).forEach((c, t) => { planned[dealt[t].at].user_id = team[c % team.length].user_id; });
  }
  return planned;
}

// Running side work: one list, most important first, repeats allowed (Side station twice on a busy
// night). With N servers tonight uses the first N tasks, starting again from the top when there are
// more servers than tasks.
export type PastTask = {task: string; user_id: string; day: string};
export function runningTasks(tasks: string[], count: number) {
  const clean = tasks.map(t => t.trim()).filter(Boolean);
  return clean.length ? Array.from({length: count}, (_, i) => clean[i % clean.length]) : [];
}
// Who keeps an eye on what tonight: one task each, matched like the opening and closing jobs, so
// nobody keeps yesterday's task when someone else can take it. With no history the tasks simply
// move one server along each day. Returns the task for each server, by user id.
export function planRunning(tasks: string[], servers: {user_id: string}[], day: string, history: PastTask[] = []) {
  const plan = new Map<string, string>();
  const list = runningTasks(tasks, servers.length);
  if (!list.length || !servers.length) return plan;
  const shift = dayNumber(day);
  const lastDid = new Map<string, number>();
  for (const h of history) {
    const when = dayNumber(h.day);
    const key = `${h.task.trim().toLowerCase()}|${h.user_id}`;
    if (when < shift && when > (lastDid.get(key) ?? -Infinity)) lastDid.set(key, when);
  }
  const n = servers.length;
  const cost = list.map((task, t) => servers.map((s, i) => {
    const ago = shift - (lastDid.get(`${task.toLowerCase()}|${s.user_id}`) ?? -Infinity);
    const place = ((i - (t + shift)) % n + n) % n;
    return Math.max(0, 8 - ago) + 1e-4 * place;
  }));
  matchJobs(cost).forEach((c, t) => plan.set(servers[c].user_id, list[t]));
  return plan;
}

// Tonight's side work, ready for the manager to approve (Dec 2026): everyone gets something before service,
// something to keep an eye on during it and something after close, and not what they had the last few days.
//   * Before and after: each job goes to one person in the positions it's for. Nobody gets a second one before everyone
//     who can do it has one.
//   * During is a reminder for the whole shift, not a job to finish: everyone who has one for their
//     position gets one, so when there are more people than reminders the list starts again from the top.
//   * "Everyone" and "closer" jobs (Setup) work as they always did.
// The same day, people and history always give the same answer, so nothing has to be saved until it's approved.
export type NightJob = {key: string; phase: Phase; for: string[]; rule?: Who};
export type NightGiven = {key: string; user_id: string};
export function planNight(jobs: NightJob[], people: OnShift[], day: string, history: (NightGiven & {day: string})[] = [], roles: SideRoles = {}): NightGiven[] {
  const today = dayNumber(day);
  const lastDid = new Map<string, number>();
  for (const h of history) {
    const when = dayNumber(h.day), id = `${h.key}|${h.user_id}`;
    if (when <= today && when > (lastDid.get(id) ?? -Infinity)) lastDid.set(id, when);
  }
  const given: NightGiven[] = [];
  const count = new Map<string, number>();
  const give = (key: string, user_id: string) => {
    if (given.some(g => g.key === key && g.user_id === user_id)) return;
    given.push({key, user_id});
    count.set(user_id, (count.get(user_id) ?? 0) + 1);
  };
  // busy: how many each person already has in this part of the shift, when jobs for different positions overlap.
  const deal = (list: NightJob[], people: OnShift[], everyoneGetsOne: boolean, busy?: (id: string) => number) => {
    if (!list.length || !people.length) return;
    const team = [...people].sort((a, b) => a.name.localeCompare(b.name) || a.user_id.localeCompare(b.user_id));
    const one: NightJob[] = [];
    for (const job of list) {
      if (job.rule === "all") for (const p of team) give(job.key, p.user_id);
      else if (job.rule === "closer") for (const id of closers(team)) give(job.key, id);
      else one.push(job);
    }
    if (!one.length) return;
    const dealt = everyoneGetsOne ? Array.from({length: Math.max(one.length, team.length)}, (_, i) => one[i % one.length]) : one;
    const slots = Math.ceil(dealt.length / team.length), n = team.length;
    // What each choice costs: a second job costs the most, then having more than the others already, then how
    // recently they had this job. The tiny last part moves the list one person along each day.
    const cost = dealt.map((job, t) => Array.from({length: n * slots}, (_, c) => {
      const p = team[c % n], ago = today - (lastDid.get(`${job.key}|${p.user_id}`) ?? -Infinity);
      return 1000 * (Math.floor(c / n) + (busy?.(p.user_id) ?? 0)) + 10 * (count.get(p.user_id) ?? 0) + Math.max(0, 8 - ago) + 1e-4 * ((((c % n) - (t + today)) % n + n) % n);
    }));
    matchJobs(cost).forEach((c, t) => give(dealt[t].key, team[c % n].user_id));
  };
  for (const phase of ["opening", "during", "closing"] as Phase[]) {
    const here = jobs.filter(j => j.phase === phase && j.for.length);
    // Jobs that the same people can do are dealt together: first the ones fewest people can do.
    const pools = new Map<string, {list: NightJob[]; team: OnShift[]}>();
    for (const job of here) {
      const team = people.filter(p => canDo(job.for, p.shift_position, roles)), id = team.map(p => p.user_id).sort().join("|");
      const pool = pools.get(id) ?? {list: [], team};
      pool.list.push(job);
      pools.set(id, pool);
    }
    const inOrder = [...pools.values()].filter(p => p.team.length).sort((a, b) => a.team.length - b.team.length);
    const overlap = inOrder.some((a, i) => inOrder.slice(i + 1).some(b => a.team.some(p => b.team.includes(p))));
    const keys = new Set(here.map(j => j.key));
    const busy = overlap ? (id: string) => given.filter(g => g.user_id === id && keys.has(g.key)).length : undefined;
    for (const {list, team} of inOrder) deal(list, team, phase === "during" && !overlap, busy);
    if (phase !== "during" || !overlap) continue;
    // Whoever still has no reminder shares the one the fewest people have, not what they had lately.
    for (const p of [...people].sort((a, b) => a.name.localeCompare(b.name) || a.user_id.localeCompare(b.user_id))) {
      if (busy!(p.user_id)) continue;
      const can = here.filter(j => (j.rule ?? "one") === "one" && canDo(j.for, p.shift_position, roles));
      const cost = (j: NightJob) => 10 * given.filter(g => g.key === j.key).length + Math.max(0, 8 - (today - (lastDid.get(`${j.key}|${p.user_id}`) ?? -Infinity)));
      const best = [...can].sort((a, b) => cost(a) - cost(b))[0];
      if (best) give(best.key, p.user_id);
    }
  }
  return given;
}

// The cheapest way to give each job (row) its own person (column), with no fewer people than
// jobs: the Hungarian method. Returns the person for each job.
function matchJobs(cost: number[][]) {
  const jobs = cost.length, people = cost[0]?.length ?? 0;
  const u = new Array(jobs + 1).fill(0), v = new Array(people + 1).fill(0);
  const owner = new Array(people + 1).fill(0), way = new Array(people + 1).fill(0);
  for (let row = 1; row <= jobs; row++) {
    owner[0] = row;
    let col = 0;
    const least = new Array(people + 1).fill(Infinity), used = new Array(people + 1).fill(false);
    do {
      used[col] = true;
      const r = owner[col];
      let delta = Infinity, next = 0;
      for (let c = 1; c <= people; c++) {
        if (used[c]) continue;
        const reduced = cost[r - 1][c - 1] - u[r] - v[c];
        if (reduced < least[c]) { least[c] = reduced; way[c] = col; }
        if (least[c] < delta) { delta = least[c]; next = c; }
      }
      for (let c = 0; c <= people; c++) {
        if (used[c]) { u[owner[c]] += delta; v[c] -= delta; } else least[c] -= delta;
      }
      col = next;
    } while (owner[col] !== 0);
    do { const prev = way[col]; owner[col] = owner[prev]; col = prev; } while (col);
  }
  const pick = new Array(jobs).fill(0);
  for (let c = 1; c <= people; c++) if (owner[c]) pick[owner[c] - 1] = c - 1;
  return pick;
}

// S.A.s spread across the servers' rows, moving one row along each day.
export function spreadHelpers<T extends {sa: {id: string; name: string}[]}>(rows: T[], helpers: OnShift[], day: string): T[] {
  if (!rows.length || !helpers.length) return rows;
  const shift = dayNumber(day);
  const sorted = [...helpers].sort((a, b) => a.name.localeCompare(b.name));
  const next = rows.map(r => ({...r, sa: [...r.sa]}));
  sorted.forEach((h, i) => { next[(i + shift) % next.length].sa.push({id: h.user_id, name: h.name}); });
  return next;
}
