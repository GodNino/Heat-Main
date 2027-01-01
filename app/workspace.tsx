"use client";
import { learningStatus } from '@/lib/learning';
import { TrainingCard, TrainingTag, useTraining } from "./training";
import type { Training } from "@/lib/training";

import {
  createContext,
  Fragment,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type TouchEvent,
  type ReactNode,
} from "react";
import { HeatLogo, HeatIcon } from "./heat-logo";
import type { User } from "@supabase/supabase-js";
import {
  Ellipsis,
  GripVertical,
  ChevronDown,
  ChevronLeft,
  ChevronsLeft,
  Settings,
  RotateCcw,
  ChevronRight,
  BarChart3,
  LayoutDashboard,
  FileText,
  GraduationCap,
  Sparkles,
  FolderOpen,
  PartyPopper,
  CalendarDays,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  ClipboardList,
  ImagePlus,
  Home as HomeIcon,
  Menu,
  Search,
  LogOut,
  MessageCircle,
  Pencil,
  Plus,
  ShieldCheck,
  ShieldAlert,
  BookMarked,
  ListChecks,
  Utensils,
  Users,
  X,
} from "lucide-react";
import { allergenBadge, serviceSummary, dishDescription, composeDishDescription } from "@/lib/menu-summary";
import { AllergenList, AllergenRows } from "./allergen-sources";
import { AllergenPicker } from "./allergen-picker";
import { DishFormGroup } from "./dish-form-group";
import { flushSync } from "react-dom";
import { madeWithout, readSources, writeSources, SOURCES_KEY, type AllergenSource } from "@/lib/allergen-sources";
import { BoardView, EmployeeHome, SHIFT_STATUS_LABELS, shiftAge, type ShiftBoardEntry, type ShiftBoardResponse } from "./employee-home";
import { QuizQuestions, QuizAiPanel, redoQuizAfterEdit } from "./quiz-questions";
import { QuizPanel, RetakeRequests, RecentCompletions, CompletionDot, CompletionLine, type Completion, type ProgressRow } from "./quiz";
import { assessAllergies, assessAllergy, menuAllergies, type AllergyResult } from "@/lib/allergies";
import { detailEntries, detailFields, detailsFromForm, timeLabel } from "@/lib/detail-fields";
import { cardEntries, detailsToSave, hiddenCore, type CardFieldRow } from "@/lib/card-fields";
import { CardFieldInputs, CardRowsContext, CoreField, useCardRows } from "./card-fields-editor";
import { DownloadSheet, loadPhoto } from "./sheet-download";
import { dishCard, allergySheet, preshiftSheet, employeeSheet } from "@/lib/sheets";
import { termsFor, mergeTerms, type Term, type CustomTerm } from "@/lib/glossary";
import { CONTENT_TYPES, categoryOf, contentTypeOf, filterContent, type ContentType } from "@/lib/categories";
import { TaxonomyContext, useTaxonomy, namesIn, wordsIn, type SectionWords, type MenuCategoryRow, type Taxonomy } from "./taxonomy";
import { ERROR_SLOT, Notice, Field, InfoRow, PasswordInput, PageEyebrow, PageGroup, ScreenHeader, SectionInfo } from "./ui";
import { localDate } from "./floor-plan";
import { AssignDishes, type DishScore, type Show } from "./assign-dishes";
import { photoLinks, shrinkPhoto, forgetPhotoLinks } from "./photos";
import { WordsManager } from "./words";
import { Standards } from "./standards";
import { Story } from "./story";
import { Checklists } from "./checklists";
import { MyProgressPage, ProgressSummary, SectionProgress, daysUntil, dueDate, type PageKind } from "./my-progress";
import { TeamStudy } from "./team-study";
import { useStudyPages } from "./study-pages";
import { Tutor, TutorProgress } from "./tutor";
import { Assistant } from "./assistant";
import { Locations, setUpLibraries, type Organization } from "./locations";
import { ArrangeToday, useTodayLayout } from "./dashboard-arrange";
import { AccountScreen } from "./account";
import { AcceptBox, AcceptTerms, acceptedAtSignup } from "./accept-terms";
import { shownCards, type TodayCardKey } from "@/lib/dashboard-layout";
import { BrandDashboard, ManagerDashboard } from "./dashboards";
import { Tour, tourKind, tourSeen } from "./tour";
import { tourSteps } from "@/lib/tour-steps";
import { ShiftReports } from "./shift-report";
import { LanguageSwitch, currentLang, setLang, useLang } from "./language";
import { translateText } from "@/lib/i18n-es";
import { NotificationSwitch, notify } from "./notifications";
import { GettingStarted } from "./getting-started";
import { DishMedia, DishVideoEditor } from "./dish-video";
import { EmailInvites } from "./email-invites";
import { Files } from "./files";
import { PositionChips, samePosition } from "./position-chips";
import { Events } from "./events";
import { DishPicker } from "./dish-picker";
import { NewMessages, TeamChat, dmKey, useChatUnread } from "./team-chat";
import { MyWeek, Schedule, ShiftChangesWaiting, type ScheduleTab } from "./schedule";
import { FOH_POSITIONS, KITCHEN_POSITIONS, POSITIONS } from "@/lib/schedule";
import { isHelper, isServer } from "@/lib/sidework-plan";
import { MemberSideworkPanel, useMemberSidework } from "./member-sidework";
import { type AttentionTarget } from "./home-cards";
import { LastNightCard, NeedsYou, TodayData, TodayPlan, TodayTop, TonightCard, type NeedTarget } from "./manager-today";

// Every screen the workspace can show. Named once: it used to be spelled out in two places.
const VIEWS = ["tostudy", "home", "library", "allergy", "review", "progress", "team", "preshift", "words", "standards", "story", "library-settings", "checklists", "locations", "dashboard", "reports", "schedule", "tutor", "assistant", "chat", "events", "files", "binder", "dashboard-edit", "account"] as const;
type View = (typeof VIEWS)[number];
import { supabase } from "@/lib/supabase";
import { clearLastScreen, mayOpen, readLastRestaurant, readLastScreen, saveLastRestaurant, saveLastScreen } from "@/lib/last-screen";
import { useNotificationLinks, type NotificationLink } from "./notification-link";
import { TeamNotices } from "./team-notices";
import { BinderBar, BinderHome, binderName, useBinderCounts, type BinderOpen, type BinderPart } from "./binder";
import {
  expandCrossContamination,
  listFromText,
  validatePhoto,
  type MenuItem,
  type Restaurant,
} from "@/lib/menu";

// What was picked on the Allergy screen. It lives one level up so that opening a dish from a result and coming back leaves the same allergies selected.
type AllergyMemory = {allergies: string[]; filter: string; type: ContentType};
// The library's Archived chip (080). Not a section name anyone can type.
const ARCHIVED = "\u0000archived";
const ALLERGY_START: AllergyMemory = {allergies: [], filter: "all", type: "food"};
function AllergyView({items, loading, refresh, shift, restaurantName, memory, onMemory, onOpen}: {items: MenuItem[]; loading: boolean; refresh: () => Promise<void>; shift: Record<string, ShiftBoardEntry>; restaurantName: string; memory: AllergyMemory; onMemory: (next: (current: AllergyMemory) => AllergyMemory) => void; onOpen: (item: MenuItem) => void}) {
  const selectedAllergies = memory.allergies;
  const resultFilter = memory.filter;
  const contentType = memory.type;
  const setSelectedAllergies = (next: string[] | ((current: string[]) => string[])) => onMemory(current => ({...current, allergies: typeof next === "function" ? next(current.allergies) : next}));
  const setResultFilter = (filter: string) => onMemory(current => ({...current, filter}));
  const setContentType = (type: ContentType) => onMemory(current => ({...current, type}));
  const cardRows = useCardRows();
  const menuItems = items.filter(item => contentTypeOf(item) === contentType);
  // In Spanish the choices are sorted by the Spanish name on screen, so "Ajo" comes before "Cerdo".
  const lang = useLang();
  const spanish = (name: string) => translateText(name) ?? name;
  const options = lang === "es" ? menuAllergies(menuItems).sort((a, b) => spanish(a).localeCompare(spanish(b), "es")) : menuAllergies(menuItems);
  // Drinks are checked with the bar, food with the kitchen.
  const checker = contentType === "food" ? "kitchen" : "bar";
  const allergies = selectedAllergies.filter(allergy => options.includes(allergy));
  // Results follow the restaurant's own section order, not the order the database returns.
  const {namesFor, labelFor} = useTaxonomy();
  const allergyOrder = namesFor(contentType);
  const results = allergies.length
    ? menuItems.slice().sort((a, b) => allergyOrder.indexOf(categoryOf(a)) - allergyOrder.indexOf(categoryOf(b))).map(item => ({item, ...assessAllergies(item, allergies)}))
    : [];
  // Every verdict the allergy check can return needs a section here. The map is keyed by the
  // verdict itself, so a new verdict cannot be added without a section, and none can fall through.
  const groupsByStatus: Record<AllergyResult["status"], {title: string; detail: string; color: string; mark: string}> = {
    "no-match": {title: "No allergen found", detail: "These are candidates to discuss with the kitchen, not confirmed safe items. Check all ingredients, sauces, substitutions, and preparation before offering.", color: "var(--c-good)", mark: "\u2713"},
    "avoid": {title: "Do not offer", detail: "A matching note, cross-contamination risk, or possible recipe source is recorded. Do not offer this item for any of the selected allergies.", color: "var(--c-danger)", mark: "\u2717"},
    "cross-contact": {title: "Cross-contamination risk — confirm with the kitchen", detail: "Shared equipment or preparation is recorded for a selected allergy. The allergen is not a recorded ingredient, but contact is possible. Do not offer without checking with the kitchen first.", color: "var(--c-gold)", mark: "!"},
    "unknown": {title: "Needs kitchen review", detail: "Information is incomplete. Do not recommend these items until the kitchen checks them.", color: "var(--c-warning)", mark: "?"},
  };
  const groups = (Object.keys(groupsByStatus) as AllergyResult["status"][]).map(status => ({status, ...groupsByStatus[status]}));
  // "Can be made without" (allergen sources, Dec 2026): a dish the kitchen said can lose what carries the
  // allergy, and that comes back clean from the same check once it's left off. It moves out of "Do not offer"
  // into its own group, saying exactly what to leave off.
  const withoutOf = new Map(results.filter(r => r.status === "avoid").map(r => [r.item.id, madeWithout(r.item, allergies)] as const).filter((pair): pair is readonly [string, string[]] => !!pair[1]));
  const inGroup = (r: {item: MenuItem; status: AllergyResult["status"]}, status: AllergyResult["status"]) => r.status === status && !(status === "avoid" && withoutOf.has(r.item.id));
  const withoutRows = results.filter(r => withoutOf.has(r.item.id));
  return <section>
    <ScreenHeader
      inlineAction
      eyebrow="Guest allergy check"
      title="Allergy"
      info="Choose food, cocktails or wine & sake, then select all of the guest’s allergies."
      action={<>{!!allergies.length && <DownloadSheet label="Download this allergy sheet" build={async () => allergySheet({allergies, items: menuItems}, {restaurant: restaurantName})} />}<button type="button" className="icon-chip" aria-label="Refresh allergen information" title="Refresh" onClick={() => void refresh()} disabled={loading}><RotateCcw size={15} /></button></>}
    />
    <div className="category-tabs mb-4" role="group" aria-label="Content type">{CONTENT_TYPES.map(type => <button key={type} type="button" aria-pressed={contentType === type} onClick={() => {if (type !== contentType) {setContentType(type);setSelectedAllergies([]);setResultFilter("all");}}}>{labelFor(type).name}</button>)}</div>
    {/* A safety warning is never hidden behind the (i): it stays on screen. */}
    <p className="allergy-confirm mb-4" role="note"><span className="allergy-confirm-tag">Confirm</span><span>{`This checks what the cards record, nothing more. Always confirm with the ${checker} before offering.`}</span></p>
    {loading ? <p role="status" className="muted py-8">Loading allergen information…</p> : <>
      <fieldset className="panel allergy-picker p-5"><legend className="font-semibold">Allergens and dietary flags in this menu</legend><p className="muted mb-4 text-sm">Select as many as needed. Tap a selected allergy again to remove it.</p><div className="allergy-choices">{options.map(option => <button key={option} type="button" aria-pressed={allergies.includes(option)} className={`allergy-choice ${allergies.includes(option) ? "selected" : ""}`} onClick={() => {setSelectedAllergies(current => current.includes(option) ? current.filter(value => value !== option) : [...current, option]);setResultFilter("all");}}>{option}</button>)}</div>{allergies.length > 0 && <button type="button" className="btn secondary mt-4" onClick={() => {setSelectedAllergies([]);setResultFilter("all");}}>{`Clear selections (${allergies.length})`}</button>}{!options.length && <p className="muted">No allergen information is available. Ask the manager to complete the menu records.</p>}</fieldset>
      {!allergies.length ? <p className="muted py-8">{`Choose one or more allergies to see the ${labelFor(contentType).item_many}.`}</p> : <>
        <div className="my-7" aria-live="polite"><InfoRow info={`${results.filter(r => r.status === "avoid").length} do not offer · ${results.filter(r => r.status === "cross-contact").length} cross-contamination risk · ${results.filter(r => r.status === "unknown").length} need review · ${results.filter(r => r.status === "no-match").length} with no allergen found`}><h2 className="text-xl font-semibold">{`${allergies.join(" + ")} · ${results.length} ${labelFor(contentType).item_many} checked`}</h2></InfoRow></div>
        <label htmlFor="allergy-result-filter">Show results</label><select className="mb-7" id="allergy-result-filter" value={resultFilter} onChange={e => setResultFilter(e.target.value)}><option value="all">All results</option>{groups.map(g => <option key={g.status} value={g.status}>{g.title} ({results.filter(r=>r.status===g.status).length})</option>)}</select>
        {!!withoutRows.length && (resultFilter === "all" || resultFilter === "avoid") && <section className="mb-9" aria-label="Can be made without">
          <InfoRow info={`The ${checker} confirmed these can be made without what carries the allergy. Ask for it without, exactly as written, and confirm with the ${checker} when you order.`} className="mb-4"><h3 className="text-lg font-semibold as-without-title">{`Can be made without (${withoutRows.length})`}</h3></InfoRow>
          <div className="menu-list grid items-start gap-2">{withoutRows.map(({item}) => <button type="button" key={item.id} className="panel compact-menu-row allergy-row is-without w-full text-left" onClick={() => onOpen(item)}>
            {item.photo_url ? <img src={item.photo_url} alt="" loading="lazy" decoding="async" className="h-12 w-12 shrink-0 rounded-lg object-cover"/> : <BookOpen size={24} className="muted shrink-0"/>}
            <span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{item.name}</span><span className="muted mt-1 block text-xs uppercase tracking-wider">{categoryOf(item)}</span></span>
            <span className="allergy-reason as-leave"><span>Leave off: </span><b data-no-translate>{withoutOf.get(item.id)!.join(", ")}</b></span>
          </button>)}</div>
        </section>}
        {groups.filter(g => resultFilter === "all" || resultFilter === g.status).map(group => <section className="mb-9" key={group.status} aria-label={group.title}>
          <InfoRow info={group.detail} className="mb-4"><h3 className="text-lg font-semibold" style={{color:group.color}}>{group.title} ({results.filter(r=>inGroup(r, group.status)).length})</h3></InfoRow>
          {/* Divided by the menu's own sections, in the menu's order, so a server finds the dish where it sits on the menu. */}
          {[...new Set(results.filter(r=>inGroup(r, group.status)).map(r => categoryOf(r.item)))].map(section => <div key={section} className="allergy-section">
          <p className="allergy-section-name"><span data-no-translate>{section}</span><span className="muted">{` · ${results.filter(r=>inGroup(r, group.status) && categoryOf(r.item)===section).length}`}</span></p>
          <div className="menu-list grid items-start gap-2">{results.filter(r=>inGroup(r, group.status) && categoryOf(r.item)===section).map(({item,reasons}) => <button type="button" key={item.id} className={`panel compact-menu-row allergy-row is-${group.status} w-full text-left`} onClick={() => onOpen(item)}>
            {item.photo_url ? <img src={item.photo_url} alt="" loading="lazy" decoding="async" className="h-12 w-12 shrink-0 rounded-lg object-cover"/> : <BookOpen size={24} className="muted shrink-0"/>}
            <span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{item.name}</span><ShiftFlag entry={shift[item.id]} /><span className="muted mt-1 block text-xs uppercase tracking-wider">{categoryOf(item)}{summaryFor(item, cardRows) && ` · ${summaryFor(item, cardRows)}`}</span></span>
            <span className="menu-side"><span className="menu-badges" aria-label="Recorded allergen notes">{badgeCodes(item.allergens).slice(0,3).map((badge,index)=><span key={index} className={`menu-badge ${badge.cc?'cc':''}`} title={badge.text} aria-label={badge.text}>{badge.code}</span>)}{badgeCodes(item.allergens).length>3&&<span className="muted text-xs">+{badgeCodes(item.allergens).length-3}</span>}{!item.allergens.length&&<span className="menu-badge unknown" title="Allergen information not yet provided" aria-label="Allergen information not yet provided">?</span>}</span><span className={`allergy-mark is-${group.status}`} role="img" aria-label={group.title} title={group.title}>{group.mark}</span></span>
            {group.status !== "no-match" && !!reasons.length && <span className="allergy-reason">{reasons.map((reason,i) => <span key={i} className="block">{expandCrossContamination(reason)}</span>)}</span>}
          </button>)}</div>
          </div>)}
          {!results.some(r=>inGroup(r, group.status)) && <p className="muted text-sm">No items in this group.</p>}
        </section>)}
      </>}
    </>}
  </section>;
}

function Brand() {
  return (
    <a
      href="/app"
      className="inline-flex items-center gap-2 text-2xl font-black tracking-tighter"
      aria-label="HEAT home"
    >
      <HeatLogo />
    </a>
  );
}
// The owner's reminder of where their trial stands. Counted in whole days, rounded up, so the last day reads "1 day left".
function trialLabel(endsAt: string) {
  const days = Math.ceil((new Date(endsAt).getTime() - Date.now()) / 86_400_000);
  return days > 0 ? `Free trial · ${days} ${days === 1 ? "day" : "days"} left` : "Your free trial has ended · Contact HEAT to keep your restaurant";
}
function Auth({ invitation, trial }: { invitation: string; trial: boolean }) {
  // A trial visitor came from "Start free trial": they are setting up a restaurant, so they start on the sign-up form.
  const [signup, setSignup] = useState(trial && !invitation);
  const [forgot, setForgot] = useState(false);
  // What the invite link is for (072), shown before signing in. An email invitation opens on
  // "Create account" with the email and name it was sent to already written.
  const [invite, setInvite] = useState<{restaurant: string; role: string | null; name: string | null; email: string | null} | null | "gone">(null);
  useEffect(() => {
    if (!invitation || !supabase) return;
    let live = true;
    void supabase.rpc("invite_preview", {invite_token: invitation}).then(({data, error}) => {
      if (!live || error) return;
      const row = ((data ?? []) as {restaurant: string; role: string | null; name: string | null; email: string | null}[])[0];
      setInvite(row ?? "gone");
      if (row?.email) setSignup(true);
    });
    return () => { live = false; };
  }, [invitation]);
  const preview = invite && invite !== "gone" ? invite : null;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // Back here right after deleting their account (app/account.tsx).
  const [message, setMessage] = useState(() => new URLSearchParams(window.location.search).get("account") === "deleted" ? "Your account was deleted" : "");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || busy) return;
    setBusy(true);
    setError("");
    setMessage("");
    const data = new FormData(event.currentTarget);
    const credentials = {
      email: String(data.get("email")).trim(),
      password: String(data.get("password")),
    };
    try {
      // Forgotten password: Supabase emails a link that brings them back to set a new one.
      if (forgot) {
        const reset = await supabase.auth.resetPasswordForEmail(credentials.email, { redirectTo: `${window.location.origin}/app?reset=1` });
        if (reset.error) throw reset.error;
        setMessage("If there's a HEAT account for that email, a reset link is on its way. Check your inbox and spam folder.");
        return;
      }
      const result = signup
        ? await supabase.auth.signUp({
            ...credentials,
            options: {
              data: {
                ...acceptedAtSignup(),
                display_name: String(data.get("display-name") || "").trim(),
                onboarding_role: invitation
                  ? "employee"
                  : trial || data.get("account-role") === "manager"
                    ? "manager"
                    : "employee",
              },
              emailRedirectTo:
                window.location.origin +
                (invitation
                  ? `/app?invite=${encodeURIComponent(invitation)}`
                  : trial ? "/app?start=trial" : "/app"),
            },
          })
        : await supabase.auth.signInWithPassword(credentials);
      if (result.error) throw result.error;
      if (signup && !result.data.session)
        setMessage(
          "Check your email to confirm your account, then come back here to sign in. If you already have an account, sign in instead.",
        );
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Unable to sign in. Please try again.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="min-h-screen lg:grid lg:grid-cols-2">
      <aside className="brand-aside relative flex flex-col justify-between p-7 text-white lg:min-h-screen lg:p-14">
        <Brand />
        <div className="my-12 hidden max-w-lg lg:my-24 lg:block">
          <p className="eyebrow mb-5 text-[#a4a49f]">Ready for service</p>
          <h1 className="text-2xl leading-[1.05] font-semibold tracking-tight lg:text-7xl">
            Great service
            <br />
            starts with
            <br />
            <span className="text-[#8f8f8a]">knowing the menu.</span>
          </h1>
          <p className="mt-6 max-w-sm text-lg text-white/75">
            Your dishes, ingredients, and allergens.
            <br />
            One place for the whole team.
          </p>
        </div>
        <div className="hidden items-center gap-3 border-t border-white/20 pt-6 text-sm text-white/75 lg:flex">
          <Utensils size={19} /> Built around the people on the floor.
        </div>
      </aside>
      <main className="flex items-center justify-center px-6 py-12 lg:p-14">
        <div className="w-full max-w-md enter sign-in">
          <div className="mb-6 flex justify-end"><div className="w-28"><LanguageSwitch compact /></div></div>
          <div className="mb-7 inline-flex rounded-2xl bg-surface p-4 text-heat shadow-sm">
            <HeatIcon />
          </div>
          <p className="eyebrow muted mb-3">
            {invitation ? "Your team is waiting" : trial ? "14-day free trial" : "Your menu workspace"}
          </p>
          <h2 className="text-2xl font-semibold tracking-tight">
            {forgot ? "Reset your password"
              : preview ? `${preview.name ? `${preview.name}, you're` : "You're"} invited to join ${preview.restaurant}${preview.role ? ` as ${preview.role}` : ""}`
              : trial && signup ? "Start your free trial" : signup ? "Create your account" : "Welcome to HEAT"}
          </h2>
          <p className="muted mt-3 mb-8">
            {invite === "gone"
              ? "This invitation is no longer open. Ask your manager for a new one, or sign in if you already joined."
              : preview?.email && signup ? `Create your account with ${preview.email} to get started.`
              : preview ? (signup ? "Create your account to get started." : "Sign in with your HEAT account to join.")
              : invitation
              ? "Sign in or create an account to join your restaurant."
              : trial
                ? "Create your account, then set up your restaurant with its own menu. No card needed."
                : "Sign in to prepare your team for the next service."}
          </p>
          {!supabase ? (
            <div className="panel p-6">
              <h3 className="font-semibold">
                Your workspace is ready to connect
              </h3>
              <p className="muted mt-3 text-sm leading-relaxed">
                HEAT needs its Supabase project before you can create an account
                or save a menu. The setup guide included with this project walks
                you through it.
              </p>
              <a href="/preview" className="btn mt-5 w-full">
                Preview the employee screen
              </a>
              <p className="muted mt-3 text-xs">
                Preview uses sample content. Nothing is saved.
              </p>
            </div>
          ) : (
            <>
              <Notice text={error} error />
              <Notice text={message} />
              <form onSubmit={submit}>
                {signup && <Field label="Your name"><input id="display-name" name="display-name" autoComplete="given-name" required maxLength={60} key={preview?.name ?? "name"} defaultValue={preview?.name ?? undefined} /></Field>}
                <Field label="Email address">
                  <input
                    id="email"
                    name="email"
                    type="email"
                    autoComplete="email"
                    required
                    maxLength={254}
                    placeholder="you@restaurant.com"
                    key={preview?.email ?? "email"}
                    defaultValue={preview?.email ?? undefined}
                  />
                </Field>
                {signup && !invitation && !trial && (
                  <Field label="I’m joining as">
                    <select
                      id="account-role"
                      name="account-role"
                      defaultValue="employee"
                    >
                      <option value="employee">
                        Employee — join my restaurant
                      </option>
                      <option value="manager">
                        Manager — set up a restaurant
                      </option>
                    </select>
                  </Field>
                )}
                {!forgot && <><Field label="Password">
                  <PasswordInput
                    id="password"
                    name="password"
                    autoComplete={signup ? "new-password" : "current-password"}
                    minLength={signup ? 8 : undefined}
                    maxLength={128}
                    required
                    placeholder={
                      signup ? "At least 8 characters" : "Your password"
                    }
                  />
                </Field>
                {!signup && <p className="-mt-3 mb-5 text-right text-sm"><button type="button" className="btn secondary" onClick={() => {setForgot(true);setError("");setMessage("");}}>Forgot password?</button></p>}</>}
                {signup && !forgot && <AcceptBox />}
                <button className="btn w-full" disabled={busy}>
                  {busy
                    ? "Please wait…"
                    : forgot
                      ? "Send reset link"
                      : signup
                      ? "Create account"
                      : "Sign in"}
                </button>
              </form>
              {forgot ? <p className="muted mt-6 text-center text-sm"><button type="button" className="btn secondary" onClick={() => {setForgot(false);setError("");setMessage("");}}>Back to sign in</button></p> : <p className="muted mt-6 text-center text-sm">
                {signup ? "Already have an account?" : "New to HEAT?"}{" "}
                <button
                  type="button"
                  className="font-semibold text-heat underline underline-offset-4"
                  onClick={() => {
                    setSignup(!signup);
                    setError("");
                    setMessage("");
                  }}
                >
                  {signup ? "Sign in" : "Create account"}
                </button>
              </p>}
              {!invitation && <p className="muted mt-3 text-center text-sm">Just looking? <a href="/demo" className="font-semibold text-heat underline underline-offset-4">Open the demo kitchen</a></p>}
            </>
          )}
        </div>
      </main>
    </div>
  );
}

// Shown after someone opens the reset link from their email.
function NewPassword({ onDone }: { onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || busy) return;
    const data = new FormData(event.currentTarget);
    const password = String(data.get("new-password") || "");
    if (password.length < 8) return setError("Use at least 8 characters.");
    if (password !== String(data.get("confirm-password") || "")) return setError("The two passwords don't match.");
    setBusy(true); setError("");
    const result = await supabase.auth.updateUser({ password });
    setBusy(false);
    if (result.error) return setError(result.error.message);
    onDone();
  }
  return <main className="flex min-h-screen items-center justify-center px-6 py-12">
    <div className="w-full max-w-md enter sign-in">
      <p className="eyebrow muted mb-3">Your account</p>
      <h2 className="text-2xl font-semibold tracking-tight">Choose a new password</h2>
      <p className="muted mt-3 mb-8">You're almost back in. Pick a new password for your HEAT account.</p>
      <Notice text={error} error />
      <form onSubmit={submit}>
        <Field label="New password"><PasswordInput id="new-password" name="new-password" autoComplete="new-password" minLength={8} maxLength={128} required placeholder="At least 8 characters" /></Field>
        <Field label="Repeat the new password"><PasswordInput id="confirm-password" name="confirm-password" autoComplete="new-password" minLength={8} maxLength={128} required /></Field>
        <button className="btn w-full" disabled={busy}>{busy ? "Saving…" : "Save new password"}</button>
      </form>
    </div>
  </main>;
}

function CardNavigation({items, current, onOpen}: {items: MenuItem[]; current: MenuItem; onOpen: (item: MenuItem) => void}) {
  const index = items.findIndex(item => item.id === current.id);
  const previous = index > 0 ? items[index - 1] : undefined;
  const next = index >= 0 ? items[index + 1] : undefined;
  return <nav className="card-navigation" aria-label="Browse menu cards">
    <button type="button" className="btn secondary" disabled={!previous} onClick={() => previous && onOpen(previous)} title={previous?.name} aria-label="Previous card"><ArrowLeft size={18} aria-hidden="true"/></button>
    <span className="muted text-xs" aria-live="polite">{index >= 0 ? index + 1 : 1} of {index >= 0 ? items.length : 1}</span>
    <button type="button" className="btn secondary" disabled={!next} onClick={() => next && onOpen(next)} title={next?.name} aria-label="Next card"><ArrowRight size={18} aria-hidden="true"/></button>
  </nav>;
}

function CardQuizScore({score}: {score?: ProgressRow}) {
  if (!score || score.total <= 0) return null;
  const percent = Math.round(score.correct / score.total * 100);
  const color = !score.needs_review && score.correct / score.total >= 0.8 ? "score-good" : percent >= 50 ? "score-mid" : "score-low";
  return <span className={`inline-flex shrink-0 rounded px-1.5 py-0.5 text-xs font-semibold ${color}`} aria-label={`Your last quiz score: ${percent}%${score.needs_review ? ". Quiz updated; review needed" : ""}`} title={learningStatus(score)}>{score.needs_review ? "Previous: " : ""}{percent}%</span>;
}

// Archive (080) for seasonal dishes: off the menu for the team, everything kept, back with one tap.
// Delete is for mistakes and duplicates, and says plainly what it erases.
function DishRemoval({item, busy, onArchive, onDelete}: {item: MenuItem; busy: boolean; onArchive: (archived: boolean) => Promise<void>; onDelete: () => Promise<void>}) {
  const [confirming, setConfirming] = useState<"" | "archive" | "delete">("");
  const archived = !!item.archived_at;
  if (confirming === "archive") return <section className="panel w-full p-5 dish-confirm" aria-label="Confirm archiving">
    <h2 className="font-semibold">{`Archive ${item.name}?`}</h2>
    <p className="muted mt-2">It comes off the menu for the team: library, search, allergy check, study, quizzes, Tutor and pre-shift. Its photo, video, quiz and everyone&apos;s scores are kept. You can bring it back any time from Archived.</p>
    <div className="mt-4 flex flex-wrap gap-3">
      <button className="btn secondary" disabled={busy} onClick={() => setConfirming("")}>Cancel</button>
      <button className="btn secondary" disabled={busy} onClick={() => void onArchive(true)}>{busy ? "Archiving…" : "Archive"}</button>
    </div>
  </section>;
  if (confirming === "delete") return <section className="panel w-full p-5 dish-confirm danger" aria-label="Confirm menu item deletion">
    <h2 className="font-semibold">{`Delete ${item.name}?`}</h2>
    <p className="muted mt-2">This can&apos;t be undone. It also erases everyone&apos;s quiz scores and study history for this dish, its quiz, study assignments and pre-shift board entries.{archived ? "" : " If it's seasonal, archive it instead."}</p>
    <div className="mt-4 flex flex-wrap gap-3">
      {!archived && <button className="btn secondary" disabled={busy} onClick={() => setConfirming("archive")}>Archive instead</button>}
      <button className="btn secondary" disabled={busy} onClick={() => setConfirming("")}>Cancel</button>
      <button className="btn secondary card-admin-danger" disabled={busy} onClick={() => void onDelete()}>{busy ? "Deleting…" : "Delete"}</button>
    </div>
  </section>;
  return <>
    {archived ? <button className="btn secondary" disabled={busy} onClick={() => void onArchive(false)}>Bring back</button>
      : <button className="btn secondary" disabled={busy} onClick={() => setConfirming("archive")}>Archive</button>}
    <button className="btn secondary card-admin-danger" disabled={busy} onClick={() => setConfirming("delete")}>Delete</button>
  </>;
}

// The restaurant's words: built-ins plus the manager's own, shared with every card.
const GlossaryContext = createContext<Term[]>([]);
// Terms from the dish itself, explained without leaving the dish.
function WordsToKnow({item}: {item: MenuItem}) {
  const glossary = useContext(GlossaryContext);
  const terms = termsFor([item.name, ...item.ingredients, item.description], glossary);
  const [open, setOpen] = useState("");
  if (!terms.length) return null;
  const shown = terms.find(term => term.term === open);
  return <details className="team-fold words-fold my-5">
    <summary>Words to know</summary>
    <div className="team-fold-body">
      <div className="word-chips">{terms.map(term => <button key={term.term} type="button" className="word-chip" aria-pressed={open === term.term} onClick={() => setOpen(open === term.term ? "" : term.term)}>{term.term}</button>)}</div>
      {shown && <div className="word-bubble" role="status">
        {shown.say && <p className="word-say">{shown.say}</p>}
        <p className={shown.say ? "mt-1" : undefined}>{shown.means}</p>
        {shown.note && <p className="word-note mt-2">{shown.note}</p>}
      </div>}
    </div>
  </details>;
}
// Where a manager names their own libraries and the sections inside them.
// Every word here belongs to the restaurant; the app ships none of it.
// "AI questions" is a screen of its own inside Library settings. Opening a dish from it and coming back
// lands on it again, not on the top of Library settings.
let returnToQuizAi = false;
function LibrarySettings({restaurantId, taxonomy, items, onChanged, onItemsChanged, onOpenQuiz}: {restaurantId: string; taxonomy: Taxonomy; items: MenuItem[]; onChanged: () => Promise<void>; onItemsChanged: () => Promise<void>; onOpenQuiz: (menuItemId: string) => void}) {
  const [quizAi, setQuizAi] = useState(() => returnToQuizAi);
  useEffect(() => { returnToQuizAi = false; }, []);
  const [type, setType] = useState<ContentType>("food");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [newName, setNewName] = useState("");
  const [renaming, setRenaming] = useState<{from: string; draft: string} | null>(null);
  const [confirmDelete, setConfirmDelete] = useState("");
  // Each section's … menu, and the order while a row is being dragged.
  const [menuFor, setMenuFor] = useState("");
  const [dragging, setDragging] = useState("");
  const [dragOrder, setDragOrder] = useState<string[] | null>(null);
  const sectionList = useRef<HTMLUListElement>(null);
  useEffect(() => {
    if (!menuFor) return;
    const away = (event: PointerEvent) => { if (!(event.target as HTMLElement).closest?.(".ls-more")) setMenuFor(""); };
    const key = (event: KeyboardEvent) => { if (event.key === "Escape") setMenuFor(""); };
    document.addEventListener("pointerdown", away); document.addEventListener("keydown", key);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", key); };
  }, [menuFor]);
  const [section, setSection] = useState<SectionWords>(wordsIn(taxonomy, type));
  useEffect(() => { setSection(wordsIn(taxonomy, type)); setRenaming(null); setConfirmDelete(""); setMenuFor(""); }, [taxonomy, type]);
  const rows = taxonomy.categories.filter(row => row.content_type === type).sort((a, b) => a.sort_order - b.sort_order);
  const countOf = (name: string) => items.filter(item => contentTypeOf(item) === type && categoryOf(item) === name).length;
  async function run(work: () => Promise<void>, done: string) {
    if (!supabase) return;
    setBusy(true); setError(""); setMessage("");
    try { await work(); await onChanged(); setMessage(done); }
    catch (e) { setError(e instanceof Error ? e.message : "That did not save. Please try again."); }
    finally { setBusy(false); }
  }
  const saveSection = () => run(async () => {
    const result = await supabase!.from("menu_sections").upsert({restaurant_id: restaurantId, content_type: type,
      name: section.name.trim() || wordsIn(taxonomy, type).name, heading: section.heading.trim(), about: section.about.trim(),
      item_one: section.item_one.trim() || "item", item_many: section.item_many.trim() || "items",
      updated_at: new Date().toISOString()});
    if (result.error) throw result.error;
  }, "Saved. Your team sees the new wording straight away.");
  const addCategory = () => run(async () => {
    const name = newName.trim();
    if (!name) throw new Error("Give the section a name.");
    const result = await supabase!.from("menu_categories").insert({restaurant_id: restaurantId, content_type: type,
      name, sort_order: (rows.at(-1)?.sort_order ?? 0) + 1});
    if (result.error) throw new Error(/duplicate|unique/i.test(result.error.message) ? `"${name}" is already a section here.` : result.error.message);
    setNewName("");
  }, "Section added.");
  const saveRename = (from: string) => run(async () => {
    const to = (renaming?.draft ?? "").trim();
    if (!to) throw new Error("Give the section a name.");
    if (to === from) { setRenaming(null); return; }
    const named = await supabase!.from("menu_categories").update({name: to})
      .eq("restaurant_id", restaurantId).eq("content_type", type).eq("name", from);
    if (named.error) throw new Error(/duplicate|unique/i.test(named.error.message) ? `"${to}" is already a section here.` : named.error.message);
    // Every item filed under the old name moves with it, or it would vanish from the library.
    const moved = await supabase!.from("menu_items").update({category: to})
      .eq("restaurant_id", restaurantId).eq("content_type", type).eq("category", from);
    if (moved.error) throw moved.error;
    await onItemsChanged();
    setRenaming(null);
  }, "Renamed, and every item moved with it.");
  const saveOrder = (order: string[]) => run(async () => {
    for (let index = 0; index < order.length; index++) {
      const result = await supabase!.from("menu_categories").update({sort_order: index + 1})
        .eq("restaurant_id", restaurantId).eq("content_type", type).eq("name", order[index]);
      if (result.error) throw result.error;
    }
  }, "Order saved.").finally(() => setDragOrder(null));
  const move = (name: string, delta: number) => {
    const order = rows.map(row => row.name);
    const from = order.indexOf(name), to = from + delta;
    if (from < 0 || to < 0 || to >= order.length) return;
    order[from] = order[to]; order[to] = name;
    void saveOrder(order);
  };
  // Dragging by the handle, like Edit dashboard: the order is saved once, when the row is let go.
  const startDrag = (name: string) => (event: React.PointerEvent<HTMLButtonElement>) => {
    if (busy) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    setMenuFor(""); setDragging(name); setDragOrder(rows.map(row => row.name));
  };
  const dragMove = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (!dragging || !sectionList.current) return;
    const boxes = [...sectionList.current.querySelectorAll<HTMLElement>("[data-section]")].map(row => row.getBoundingClientRect());
    const at = boxes.findIndex(box => event.clientY < box.top + box.height / 2);
    const to = at < 0 ? boxes.length : at;
    setDragOrder(order => {
      if (!order) return order;
      const from = order.indexOf(dragging), target = Math.max(0, to > from ? to - 1 : to);
      if (from === target) return order;
      const next = order.filter(name => name !== dragging);
      next.splice(target, 0, dragging);
      return next;
    });
  };
  const endDrag = () => {
    if (!dragging) return;
    setDragging("");
    if (dragOrder && dragOrder.join("\n") !== rows.map(row => row.name).join("\n")) void saveOrder(dragOrder); else setDragOrder(null);
  };
  const cancelDrag = () => { setDragging(""); setDragOrder(null); };
  const setArchived = (name: string, archived: boolean) => run(async () => {
    const result = await supabase!.from("menu_categories").update({archived})
      .eq("restaurant_id", restaurantId).eq("content_type", type).eq("name", name);
    if (result.error) throw result.error;
  }, archived ? "Archived. Its items keep their label but the section is off the menu." : "Back on the menu.");
  const remove = (name: string) => run(async () => {
    const held = countOf(name);
    if (held > 0) throw new Error(`"${name}" still holds ${held} item${held === 1 ? "" : "s"}. Move them to another section first, then delete it.`);
    const result = await supabase!.from("menu_categories").delete()
      .eq("restaurant_id", restaurantId).eq("content_type", type).eq("name", name);
    if (result.error) throw result.error;
    setConfirmDelete("");
  }, "Section deleted.");
  if (quizAi) return <section className="mx-auto max-w-2xl">
    <button type="button" className="btn secondary qq-back" onClick={() => {setQuizAi(false); window.scrollTo(0, 0);}}><ArrowLeft size={16} />Library settings</button>
    <QuizAiPanel restaurantId={restaurantId} onOpenDish={id => {returnToQuizAi = true; onOpenQuiz(id);}} />
  </section>;
  return <section className="mx-auto max-w-3xl">
    <PageEyebrow>Manager workspace</PageEyebrow>
    <h1 className="mt-3 text-2xl font-semibold">Library settings</h1>
    <p className="muted mt-3">What you call each library and the sections inside it. Servers see these words everywhere.</p>
    <button type="button" className="qq-waiting mt-5" onClick={() => {setQuizAi(true); window.scrollTo(0, 0);}}>
      <Sparkles size={16} aria-hidden="true" /><span className="qq-text"><b>AI questions</b><small>Quiz questions for the whole menu, written from each dish card.</small></span><ChevronRight size={16} aria-hidden="true" />
    </button>
    <div className="mt-4"><Notice text={error} error /><Notice text={message} /></div>
    <div className="library-switch my-5" aria-label="Library">{CONTENT_TYPES.map(one => <button key={one} type="button" aria-pressed={type === one} onClick={() => setType(one)}>{wordsIn(taxonomy, one).name}</button>)}</div>

    <form className="panel p-6" onSubmit={event => {event.preventDefault(); void saveSection();}}>
      <fieldset disabled={busy} className="space-y-4">
        <h2 className="text-xl font-semibold">Wording</h2>
        <Field label="What this library is called"><input id="section-name" maxLength={40} value={section.name} onChange={e => setSection({...section, name: e.target.value})} /></Field>
        <Field label="Heading above the list (optional)"><input id="section-heading" maxLength={60} value={section.heading} onChange={e => setSection({...section, heading: e.target.value})} /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="One item is called"><input id="section-one" maxLength={30} value={section.item_one} onChange={e => setSection({...section, item_one: e.target.value})} /></Field>
          <Field label="Several are called"><input id="section-many" maxLength={30} value={section.item_many} onChange={e => setSection({...section, item_many: e.target.value})} /></Field>
        </div>
        <Field label="About this library (optional)"><textarea id="section-about" maxLength={600} value={section.about} onChange={e => setSection({...section, about: e.target.value})} placeholder="A few lines your team reads above the list." /></Field>
        <button className="btn" type="submit">{busy ? "Saving…" : "Save wording"}</button>
      </fieldset>
    </form>

    {/* One card of rows, one … menu per section (Gaby, Dec 27; mockup design-improvements). */}
    <InfoRow className="mt-8" info="Renaming a section moves every item in it, and their quizzes are flagged for review. Archiving takes it off the menu and keeps the items. Deleting only works once a section is empty."><h2 className="text-xl font-semibold">Sections</h2></InfoRow>
    {rows.length > 0 && <ul className="panel ls-list" ref={sectionList}>{(dragOrder ?? rows.map(row => row.name)).flatMap(name => rows.find(row => row.name === name) ?? []).map((row, index) => <li key={row.name} data-section={row.name} className={`ls-row${row.archived ? " off" : ""}${dragging === row.name ? " lifted" : ""}`}>
      {renaming?.from === row.name
        ? <form className="ls-edit" onSubmit={event => {event.preventDefault(); void saveRename(row.name);}}>
          <input autoFocus aria-label={`New name for ${row.name}`} maxLength={40} value={renaming.draft} onChange={e => setRenaming({from: row.name, draft: e.target.value})} />
          <button type="submit" className="btn secondary" disabled={busy}>Save name</button><button type="button" className="btn secondary" onClick={() => setRenaming(null)}>Cancel</button>
        </form>
        : <>
          <button type="button" className="ls-grip" aria-label={`Drag ${row.name}`} disabled={busy} onPointerDown={startDrag(row.name)} onPointerMove={dragMove} onPointerUp={endDrag} onPointerCancel={cancelDrag}><GripVertical size={16} aria-hidden="true" /></button>
          <span className="ls-name"><b>{row.name}{row.archived && <span className="muted"> · archived</span>}</b><small>{countOf(row.name)} item{countOf(row.name) === 1 ? "" : "s"}</small></span>
          {confirmDelete === row.name
            ? <span className="ls-confirm"><button type="button" className="btn secondary card-admin-danger" disabled={busy} onClick={() => void remove(row.name)}>Delete for good</button><button type="button" className="btn secondary" onClick={() => setConfirmDelete("")}>Keep</button></span>
            : <span className="ls-more">
              <button type="button" className="tr-icon" aria-label={`Options for ${row.name}`} aria-haspopup="menu" aria-expanded={menuFor === row.name} disabled={busy} onClick={() => setMenuFor(menuFor === row.name ? "" : row.name)}><Ellipsis size={16} aria-hidden="true" /></button>
              {menuFor === row.name && <span className="ls-menu" role="menu" onClick={() => setMenuFor("")}>
                <button type="button" role="menuitem" disabled={index === 0} onClick={() => move(row.name, -1)}>Move up</button>
                <button type="button" role="menuitem" disabled={index === rows.length - 1} onClick={() => move(row.name, 1)}>Move down</button>
                <button type="button" role="menuitem" onClick={() => setRenaming({from: row.name, draft: row.name})}>Rename</button>
                <button type="button" role="menuitem" onClick={() => void setArchived(row.name, !row.archived)}>{row.archived ? "Restore" : "Archive"}</button>
                <button type="button" role="menuitem" className="danger" onClick={() => setConfirmDelete(row.name)}>Delete</button>
              </span>}
            </span>}
        </>}
    </li>)}</ul>}
    {!rows.length && <p className="muted py-6">No sections yet. Add the first one below.</p>}
    <form className="ls-add" onSubmit={event => {event.preventDefault(); void addCategory();}}>
      <input aria-label="New section name" maxLength={40} value={newName} onChange={e => setNewName(e.target.value)} placeholder="New section name" />
      <button className="btn secondary" type="submit" disabled={busy || !newName.trim()}>Add</button>
    </form>
  </section>;
}
// Menu order, everywhere a list of dishes is offered: the restaurant's own section order.
function inMenuOrder<T extends {category?: string; content_type?: string}>(list: T[], order: readonly string[]) {
  return list.slice().sort((a, b) => order.indexOf(categoryOf(a)) - order.indexOf(categoryOf(b)));
}
// Tonight’s 86 board, shown wherever a server meets a dish — not only on the home screen.
// Two notes can share a code (Sesame and Sesame oil). The badge row shows each code once.
function badgeCodes(allergens: string[]) {
  const out: ReturnType<typeof allergenBadge>[] = [];
  for (const note of allergens) {
    const badge = allergenBadge(note);
    if (!out.some(seen => seen.code === badge.code)) out.push(badge);
  }
  return out;
}
function ShiftFlag({entry}: {entry?: ShiftBoardEntry}) {
  if (!entry) return null;
  return <span className={`shift-flag${entry.status === "86" ? " out" : ""}`}>{SHIFT_STATUS_LABELS[entry.status]}{entry.detail ? ` · ${entry.detail}` : ""}</span>;
}
// Cocktail method and glassware have their own fields now; hide the old copies in the description text.
// What follows the category on a card and in the menu list. A price or time the library has hidden is left out.
function summaryFor(item: MenuItem, rows: readonly CardFieldRow[]) {
  const off = hiddenCore(contentTypeOf(item), rows);
  return serviceSummary({price: off.has("price") ? null : item.price, price_label: off.has("price_label") ? null : item.price_label, fire_minutes: off.has("fire") ? null : item.fire_minutes});
}
function withoutDetailLines(item: MenuItem, rows: readonly CardFieldRow[] = []) {
  if (contentTypeOf(item) !== "cocktails") return item.description;
  // Only a field the card actually shows can stand in for its old copy in the description text.
  const live = new Set(cardEntries("cocktails", item.details, rows, "team").map(entry => entry.field.id));
  const labels = [["method", "Method"], ["glassware", "Glassware"]].filter(([id]) => live.has(id)).map(([, label]) => label);
  if (!labels.length) return item.description;
  return item.description.replace(new RegExp(`(^|\\n)[ \\t]*(${labels.join("|")})[ \\t]*:[^\\n]*`, "gi"), "").replace(/\n{3,}/g, "\n\n").trim();
}
export function DishCard({ item, score, shift }: { item: MenuItem; score?: ProgressRow; shift?: ShiftBoardEntry }) {
  // The eyebrow names the section in the restaurant’s own words. Hard-coding a noun here
  // is how a sake card came to say “Know the wine”: one section can hold more than one kind.
  const {labelFor} = useTaxonomy();
  // An imported "Source: … Menu Description…" line stays in the data but is not shown on the card.
  const cardRows = useCardRows();
  const entries = cardEntries(contentTypeOf(item), item.details, cardRows, "team");
  const specText = entries.find(entry => entry.field.id === "spec")?.value ?? "";
  const {intro, observation, recipes} = dishDescription(withoutDetailLines(item, cardRows));
  // The built-in extras this library has hidden stay off the card; the item keeps what it holds.
  const off = hiddenCore(contentTypeOf(item), cardRows);
  const observations = off.has("observations") ? "" : item.observations?.trim() || observation;
  const summary = summaryFor(item, cardRows);
  return (
    <article className="panel dish-card overflow-hidden enter">
      {/* The photo, and when the card has one, its video beside it in a small slider (069). */}
      <DishMedia item={item} photo={item.photo_url ? (
        <img
          src={item.photo_url}
          alt={item.name}
          loading="lazy"
          decoding="async"
          className="aspect-[16/10] w-full object-cover"
        />
      ) : contentTypeOf(item) === "wine" ? null : (
        <div className="flex aspect-[16/7] items-center justify-center gap-3 bg-raised text-muted">
          <Utensils size={24} />
          <span className="text-sm">Photo unavailable</span>
        </div>
      )} />
      <div className="p-6">
        <p className="eyebrow muted mb-2">{`Know your ${labelFor(contentTypeOf(item)).name}`}</p>
        <div className="flex items-center gap-2"><h2 className="text-2xl font-semibold tracking-tight">{item.name}</h2><CardQuizScore score={score} /></div>
        <ShiftFlag entry={shift} /><p className="muted mt-2 text-xs uppercase tracking-wide">{categoryOf(item)}{summary && ` · ${summary}`}</p>
        <p className="muted mt-3 whitespace-pre-line leading-relaxed">{intro}</p>
        <dl className="dish-facts">
          <div><dt>Ingredients</dt><dd>{item.ingredients.join(", ")}{item.ingredients.length && !/[.!?]$/.test(item.ingredients.at(-1)!) ? "." : ""}</dd></div>
          {entries.filter(entry => entry.field.id !== "spec").map(entry => <div key={entry.field.id}><dt>{entry.field.label}</dt><dd>{entry.value}</dd></div>)}
          {item.table_setting && !off.has("table_setting") && <div><dt>Table setting</dt><dd>{item.table_setting}</dd></div>}
          {observations && <div><dt>Observations</dt><dd className="dish-observation">{observations}</dd></div>}
        </dl>
        {/* The build sits behind a fold rather than a permission: a bartender opens it every
          time and knows where it is, a server never has to scroll past it to reach the rest. */}
        {!!specText && <details className="team-fold my-5">
          <summary>Spec</summary>
          <div className="team-fold-body"><p className="whitespace-pre-line">{specText}</p></div>
        </details>}
        <section className="dish-allergens" aria-label="Allergen notes">
          <h3>Allergens</h3>
          {item.allergens.some(note => /^\s*(none|no allergens?)\s*$/i.test(note)) ? <p className="mt-2 text-sm">No allergens recorded. The kitchen or bar checked this item. Confirm preparation before offering.</p> : item.allergens.length ? <AllergenList item={item} /> : <p className="mt-2 text-sm">Allergen information not yet provided. Manager review required.</p>}
          {item.details?.reviewed_by && <p className="allergen-reviewed">Reviewed by {item.details.reviewed_by}{item.details.reviewed_on ? ` · ${new Date(`${item.details.reviewed_on}T12:00:00Z`).toLocaleDateString(undefined, {month: "short", day: "numeric", year: "numeric", timeZone: "UTC"})}` : ""}</p>}
          {/* With confirmed sources, the allergen list carries its own short footer (and no "!" marks). */}
          {!readSources(item.details, item.allergens).list.length && <p className="dish-allergen-help">{`Confirm all guest allergies and preparation with the ${contentTypeOf(item) === "food" ? "kitchen" : "bar"}. Notes marked with ! indicate cross-contamination (CC).`}</p>}
        </section>
        {recipes.length>0&&!off.has("sauce")&&<section className="sauce-breakdown"><h3>Sauce breakdown</h3>{recipes.map((recipe,i)=><div className="sauce-recipe" key={i}><h4>{recipe.name}</h4><p>{recipe.details}</p></div>)}</section>}

        <WordsToKnow item={item} />
      </div>
    </article>
  );
}

function AddDish({
  restaurant,
  item,
  defaultContentType = "food",
  cards,
  items,
  onCardRows,
  onRefresh,
  onSaved,
  onCancel,
  backName,
}: {
  // The card this was opened from, for the back button; left out, it goes back to the menu.
  backName?: string;
  restaurant: Restaurant;
  item?: MenuItem;
  defaultContentType?: ContentType;
  // The restaurant's card-field settings. ready is false until the card_fields table exists.
  cards: {ready: boolean; rows: CardFieldRow[]};
  items: MenuItem[];
  onCardRows: (rows: CardFieldRow[]) => void;
  onRefresh: () => Promise<void>;
  onSaved: (contentType: ContentType, kind: "review" | "small" | null) => Promise<void>;
  onCancel: () => void;
}) {
  const details = dishDescription(item ? withoutDetailLines(item, cards.rows) : "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [formType, setFormType] = useState<ContentType>(item ? contentTypeOf(item) : defaultContentType);
  // The version of this item the save is checked against. Deleting a field for good rewrites the items
  // that had an answer in it, so it is read again afterwards instead of failing the save as "changed elsewhere".
  const [stamp, setStamp] = useState(item?.updated_at);
  // The card's video saves on its own (dish-video.tsx), so the editor only mirrors it here.
  const [video, setVideo] = useState<Pick<MenuItem, "video_path" | "video_seconds" | "video_by">>({video_path: item?.video_path ?? null, video_seconds: item?.video_seconds ?? null, video_by: item?.video_by ?? null});
  // Mirrors of the fields the Allergy check reads. The inputs stay uncontrolled -- saving still
  // reads the form, not these -- so this can only ever show what is about to be saved, never change it.
  const [seeIngredients, setSeeIngredients] = useState(item?.ingredients.join(", ") ?? "");
  const [seeAllergens, setSeeAllergens] = useState(item?.allergens.filter(note => !/^\s*(none|no allergens?)\s*$/i.test(note)).map(expandCrossContamination).join(", ") ?? "");
  // Where each allergen comes from (allergen-sources). Untouched, the dish keeps what it had; once a manager
  // answers a block, every answered allergen is saved again with their name and today's date.
  const storedSources = useMemo(() => readSources(item?.details), [item?.details]);
  const [sourceList, setSourceList] = useState<AllergenSource[] | null>(null);
  // How many people have a quiz result on this dish. With some, saving asks whether they should review it (101);
  // with none, or before the database has 101, saving works as it always did.
  const [learners, setLearners] = useState(0);
  const editId = item?.id;
  useEffect(() => {
    let live = true;
    if (editId) void supabase?.rpc("dish_edit_people", {mid: editId}).then(({data, error}) => { if (live && !error) setLearners(Number(data) || 0); });
    return () => { live = false; };
  }, [editId]);
  const [seeNone, setSeeNone] = useState(item?.allergens.some(note => /^\s*(none|no allergens?)\s*$/i.test(note)) ?? false);
  // The dish as the Allergy check would see it, from what is in the boxes right now.
  const allergyPreview = useMemo(() => {
    const draft = {id: "", restaurant_id: "", name: "", description: "", photo_path: null, content_type: formType,
      ingredients: listFromText(seeIngredients),
      allergens: seeNone ? ["None"] : listFromText(seeAllergens)} as MenuItem;
    return menuAllergies([draft])
      .map(label => ({label, result: assessAllergy(draft, label)}))
      .filter(row => row.result.status === "avoid" || row.result.status === "cross-contact")
      .map(row => {
        // A reason that repeats the label is the note being read back. Say where it came from instead.
        const fromRecipe = row.result.reasons.some(reason => /^Possible |^Recipe mentions/.test(reason));
        const fromNote = row.result.reasons.some(reason => !/^Possible |^Recipe mentions/.test(reason));
        // Only the genuinely ambiguous records carry a sentence: a nut with no type, an allium with no name.
        const confirm = row.result.reasons.find(reason => /unspecified|needs confirmation|confirm with the kitchen/.test(reason));
        return {...row, fromRecipe, fromNote, confirm: confirm && /unspecified|needs confirmation|without saying which/.test(confirm) ? confirm : ""};
      });
  }, [seeIngredients, seeAllergens, seeNone, formType]);
  // Found in the recipe but never named in the allergen note -- the note is what a server reads out loud.
  const notInNote = allergyPreview.filter(row => row.fromRecipe && !row.fromNote).map(row => row.label);
  const allergenNotes = listFromText(seeAllergens);
  // "Checked with the kitchen" is about what was saved, so it goes away as soon as any of it is changed here.
  const [opened] = useState({seeIngredients, seeAllergens, seeNone});
  const unchanged = opened.seeIngredients === seeIngredients && opened.seeAllergens === seeAllergens && opened.seeNone === seeNone;
  const addAllergens = (text: string) => {
    setSeeNone(false);
    const next = [...allergenNotes];
    for (const note of listFromText(text)) if (!next.some(have => have.toLowerCase() === note.toLowerCase())) next.push(note);
    setSeeAllergens(next.join(", "));
  };
  // The search behind "Add an allergen". Saving with something typed but not picked stops and asks.
  const [adding, setAdding] = useState(false);
  const [newAllergen, setNewAllergen] = useState("");
  // Which groups are open. A new item starts with the one it can't be saved without.
  const [groups, setGroups] = useState<Set<string>>(() => new Set(item ? [] : ["read"]));
  const flip = (id: string) => setGroups(now => { const next = new Set(now); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  const group = (id: string) => ({id, open: groups.has(id), onToggle: () => flip(id)});
  // Each long box is as tall as its text. Newer browsers do it in the styles (field-sizing); this is for the others,
  // like iPhones before iOS 26. Runs when a group opens too, because a closed box has no height to measure.
  const formBox = useRef<HTMLFormElement>(null);
  const fitBoxes = () => {
    if (CSS.supports("field-sizing", "content")) return;
    for (const box of formBox.current?.querySelectorAll("textarea") ?? []) {
      if (!box.offsetParent) continue;
      const at = window.scrollY;
      box.style.height = "0px";
      box.style.height = `${box.scrollHeight + 2}px`;
      if (window.scrollY !== at) window.scrollTo(0, at);
    }
  };
  useEffect(() => {
    fitBoxes();
    window.addEventListener("resize", fitBoxes);
    return () => window.removeEventListener("resize", fitBoxes);
  }, [groups, formType, cards.rows]);
  const {namesFor, labelFor} = useTaxonomy();
  // What this item is called on the form: dish, cocktail, or wine / sake.
  const noun = formType === "wine" ? "wine or sake" : formType === "cocktails" ? "cocktail" : "dish";
  useEffect(
    () => () => {
      if (preview) URL.revokeObjectURL(preview);
    },
    [preview],
  );
  // The built-in extras this library has hidden are not on the form, so the item keeps what it holds.
  const hid = cards.ready ? hiddenCore(formType, cards.rows) : new Set<string>();
  const many = formType === "wine" ? "wines and sakes" : formType === "cocktails" ? "cocktails" : "dishes";
  const scope = {restaurantId: restaurant.id, contentType: formType, rows: cards.rows, onRows: onCardRows, many};
  async function afterDelete() {
    if (item && supabase) {
      const fresh = await supabase.from("menu_items").select("updated_at").eq("id", item.id).maybeSingle();
      if (fresh.data?.updated_at) setStamp(fresh.data.updated_at as string);
    }
    await onRefresh();
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || busy) return;
    setError("");
    // A box that still needs something may sit in a closed group: open it first, so the browser can point at it.
    const missing = [...event.currentTarget.elements].find((box): box is HTMLInputElement => "checkValidity" in box && !(box as HTMLInputElement).validity.valid);
    if (missing) {
      const closed = missing.closest<HTMLElement>(".df-body[hidden]")?.closest<HTMLElement>("[data-group]")?.dataset.group;
      if (closed) flushSync(() => setGroups(now => new Set(now).add(closed)));
      missing.reportValidity();
      return;
    }
    // Never drop a half-typed allergen in silence, and never save it misspelled.
    if (adding && !seeNone && newAllergen.trim()) {
      setGroups(now => new Set(now).add("allergens"));
      return setError("Pick the allergen from the list or clear the search, then save.");
    }
    const form = new FormData(event.currentTarget);
    const ingredients = listFromText(String(form.get("ingredients")));
    // The "No allergens" tick replaces the list with one explicit note, so the app can tell "checked" from "blank".
    const allergens = form.get("no-allergens") ? ["None"] : listFromText(String(form.get("allergens") ?? ""));
    // Signed at save, every save. The date can never describe ingredients that were changed later.
    let review: Record<string, string> = {};
    if (form.get("allergens-reviewed")) {
      const who = await supabase.auth.getUser();
      review = {
        reviewed_by: String(who.data.user?.user_metadata?.display_name || who.data.user?.user_metadata?.full_name || who.data.user?.email || "Manager"),
        reviewed_on: new Date().toISOString().slice(0, 10),
      };
    }
    // Only sources for allergens still on the dish are kept.
    let sourcesToSave: Record<string, string> = {};
    {
      const keep = (list: AllergenSource[]) => list.filter(s => allergens.some(note => note.trim().toLowerCase() === s.note.trim().toLowerCase()));
      let text = "";
      if (sourceList) {
        const who = await supabase.auth.getUser();
        const by = String(who.data.user?.user_metadata?.display_name || who.data.user?.user_metadata?.full_name || who.data.user?.email || "Manager");
        text = writeSources(keep(sourceList), by, new Date().toISOString().slice(0, 10));
      } else text = writeSources(keep(storedSources.list), storedSources.by, storedSources.on);
      if (text) sourcesToSave = {[SOURCES_KEY]: text};
    }
    const name = String(form.get("name")).trim();
    const priceText = String(form.get("price") || "").trim();
    const fireText = String(form.get("fire-minutes") || "").trim();
    const price = hid.has("price") ? item?.price ?? null : priceText === "" ? null : Number(priceText);
    const fire_minutes = hid.has("fire") ? item?.fire_minutes ?? null : fireText === "" ? null : Number(fireText);
    if (!hid.has("price") && price !== null && (!Number.isFinite(price) || price < 0 || price > 999999.99 || Math.abs(price*100-Math.round(price*100))>0.000001)) return setError("Enter a valid price with at most two decimal places.");
    if (!hid.has("fire") && fire_minutes !== null && (!Number.isInteger(fire_minutes) || fire_minutes < 1 || fire_minutes > 240)) return setError(`Enter ${timeLabel(formType) === "Fire time" ? "a fire time" : "an elaboration time"} between 1 and 240 minutes.`);
    const intro = String(form.get("description") || "").trim();
    const recipeText = hid.has("sauce") ? details.recipeText : String(form.get("sauce-recipes") || "").trim();
    const description = item && !details.observation && intro === details.intro && recipeText === details.recipeText
      ? item.description
      : composeDishDescription(intro, recipeText, details.source);
    if (description.length > 2000) return setError("Keep the description and sauce recipes together under 2,000 characters.");
    if (!name || !description || !ingredients.length)
      return setError("Add a name, description, and at least one ingredient.");
    if (ingredients.length > 50 || allergens.length > 30)
      return setError("Use at most 50 ingredients and 30 allergens.");
    if (!file && !item && formType !== "wine") return setError("Choose a photo for this dish.");
    // Set only when the form asked. Allergens are never a small fix (the database refuses it too).
    const editKind = form.get("edit-kind") as "review" | "small" | null;
    const same = (list: string[]) => [...list].sort().join("\n");
    if (item && editKind === "small" && same(item.allergens) !== same(allergens))
      return setError("The allergens changed, so this can’t be a small fix. Choose “Ask the team to review”.");
    if (file) {
      const photoError = validatePhoto(file);
      if (photoError) return setError(photoError);
    }
    setBusy(true);
    const photo = file ? await shrinkPhoto(file) : null;
    const extension = {
      "image/jpeg": "jpg",
      "image/png": "png",
      "image/webp": "webp",
    }[photo?.type ?? ""];
    const path = photo
      ? `${restaurant.id}/${crypto.randomUUID()}.${extension}`
      : item?.photo_path ?? null;
    let uploaded = false;
    let saved = false;
    try {
      if (photo) {
        const upload = await supabase.storage
          .from("menu-photos")
          .upload(path!, photo, { contentType: photo.type, cacheControl: "31536000" });
        if (upload.error) throw upload.error;
        uploaded = true;
      }
      const values = {
        price,
        price_label: hid.has("price_label") ? item?.price_label ?? null : String(form.get("price-label") || "").trim() || null,
        fire_minutes,
        table_setting: hid.has("table_setting") ? item?.table_setting ?? null : String(form.get("table-setting") || "").trim() || null,
        observations: hid.has("observations") ? item?.observations?.trim() || details.observation : String(form.get("observations") || "").trim(),
        name,
        description,
        ingredients,
        allergens,
        photo_path: path,
        category: String(form.get("category") || "Other"),
        content_type: formType,
        details: {...(cards.ready
          ? detailsToSave(formType, id => String(form.get(`detail-${id}`) || ""), item?.details, cards.rows)
          : detailsFromForm(formType, id => String(form.get(`detail-${id}`) || ""))), ...review, ...sourcesToSave},
      };
      if (item && !item.updated_at)
        throw new Error(
          "Editing setup is not ready. Apply database migration 002 and refresh the menu.",
        );
      const result = item && editKind
        ? await supabase.rpc("save_dish_edit", {mid: item.id, seen: stamp!, changes: values, small: editKind === "small"})
        : item
        ? await supabase
            .from("menu_items")
            .update(values)
            .eq("id", item.id)
            .eq("restaurant_id", restaurant.id)
            .eq("updated_at", stamp!)
            .select("id")
            .maybeSingle()
        : await supabase
            .from("menu_items")
            .insert({ ...values, restaurant_id: restaurant.id })
            .select("id")
            .single();
      if (result.error) throw result.error;
      if (!result.data)
        throw new Error(
          `This ${noun} changed in another session. Go back, refresh the menu, and reopen it before saving.`,
        );
      saved = true;
      if (item && editKind === "review") notify("dish_review", item.id);
      // Keep the previous photo: another open employee session may still display it.
      await onSaved(formType, editKind);
    } catch (e) {
      if (uploaded && !saved)
        await supabase.storage.from("menu-photos").remove([path!]);
      setError(
        e instanceof Error
          ? e.message
          : `The ${noun} could not be saved. Please try again.`,
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="mx-auto max-w-3xl">
    <button type="button" className="btn secondary back-btn mb-4" onClick={onCancel} disabled={busy}><ArrowLeft size={16} aria-hidden="true" />{backName ? <span data-no-translate>{backName}</span> : "Menu"}</button>
    <h1 className="text-2xl font-semibold">{`${item ? "Edit" : "Add a"} ${noun}`}</h1>
    <Notice text={error} error />
    <form ref={formBox} className="dish-form enter" onSubmit={submit} onInput={fitBoxes} onFocus={fitBoxes} onBlur={fitBoxes} noValidate>
      <fieldset disabled={busy}>
        <section className="panel df-card df-basics" aria-label="The basics">
          <div className="df-photo">
            {preview || item?.photo_url
              ? <img src={preview || item?.photo_url} alt={`Your selected ${noun} photo`} />
              : <span className="df-photo-none" aria-hidden="true"><ImagePlus size={19} /></span>}
            <div><b>{formType === "wine" ? "Photo (optional)" : "Photo"}</b><small>JPG, PNG or WebP, up to 5 MB</small>
              <label className="btn secondary df-photo-pick">
                <input id="photo" type="file" className="sr-only" accept="image/jpeg,image/png,image/webp" onChange={(event) => {
                  const selected = event.target.files?.[0];
                  setError("");
                  setFile(null);
                  setPreview("");
                  if (!selected) return;
                  const issue = validatePhoto(selected);
                  if (issue) {
                    setError(issue);
                    event.target.value = "";
                    return;
                  }
                  setFile(selected);
                  setPreview(URL.createObjectURL(selected));
                }} />
                <span>{preview || item?.photo_url ? "Change photo" : "Add photo"}</span>
              </label>
            </div>
          </div>
          <Field label="Name">
            <input id="dish-name" name="name" defaultValue={item?.name} required maxLength={100} placeholder="The name as it reads on your menu" />
          </Field>
          <div className="df-two">
            <Field label="Library"><select id="item-library" value={formType} onChange={e => setFormType(e.target.value as ContentType)}>{CONTENT_TYPES.map(type => <option key={type} value={type}>{labelFor(type).name}</option>)}</select></Field>
            <Field label="Section">
              <select key={formType} id="dish-category" name="category" defaultValue={item && contentTypeOf(item) === formType ? categoryOf(item) : "Other"} required>
                {namesFor(formType).map(category => <option key={category} value={category}>{category}</option>)}
              </select>
            </Field>
          </div>
          <div className="df-two">
            <CoreField id="price" name="Price" label="Price (USD)" ready={cards.ready} scope={scope}><input id="dish-price" name="price" type="number" inputMode="decimal" min="0" max="999999.99" step="0.01" defaultValue={item?.price ?? ""} placeholder="32.00"/></CoreField>
            {formType !== "wine" && <CoreField id="fire" name={timeLabel(formType)} label={`${timeLabel(formType)} (min)`} ready={cards.ready} scope={scope}><input id="dish-fire" name="fire-minutes" type="number" inputMode="numeric" min="1" max="240" step="1" defaultValue={item?.fire_minutes ?? ""} placeholder="10"/></CoreField>}
          </div>
        </section>

        <DishFormGroup {...group("read")} title="What servers read" summary={formType === "wine" ? "Description, grapes or rice, tasting notes, table setting" : formType === "cocktails" ? "Description, ingredients, spec, table setting" : "Description, ingredients, sauces, table setting"}>
          <Field label="Description">
            <textarea id="description" name="description" defaultValue={details.intro} required maxLength={2000} placeholder="How would you describe it to a guest?" />
          </Field>
          <Field label={formType === "wine" ? "Grapes or rice (and anything added)" : "Ingredients"} info={formType === "wine" ? "The grapes (or rice for sake), separated by commas. Used for search, quizzes and the Allergy check." : formType === "cocktails" ? "Separate ingredients with commas or new lines. The Allergy check reads these, not the spec, so whatever you list in the spec needs to be here too." : "Separate ingredients with commas or new lines."}>
            <textarea id="ingredients" name="ingredients" defaultValue={item?.ingredients.join(", ")} onChange={event => setSeeIngredients(event.target.value)} required maxLength={5000} placeholder={formType === "wine" ? "Pinot Noir, or Yamada Nishiki rice" : formType === "cocktails" ? "Pisco, lime, egg white" : "Salmon, citrus sauce, sesame"} />
          </Field>
          {formType !== "wine" && <CoreField id="sauce" name="Sauce breakdown" label="Sauce breakdown (optional)" info="Add each sauce on a new line as Name: details. The app keeps the section heading and design for you." ready={cards.ready} scope={scope}><textarea id="sauce-recipes" name="sauce-recipes" maxLength={2000} defaultValue={details.recipeText} placeholder="Sauce name: description"/></CoreField>}
          <CardFieldInputs part="shipped" restaurantId={restaurant.id} contentType={formType} rows={cards.rows} ready={cards.ready} items={items} many={many} values={item?.details} onRows={onCardRows} onDeleted={afterDelete} />
          <CoreField id="table_setting" name="Table setting" label="Table setting (optional)" ready={cards.ready} scope={scope}><textarea id="table-setting" name="table-setting" maxLength={2000} defaultValue={item?.table_setting ?? ""} placeholder={formType === "wine" ? "Glass type, decanting…" : "Utensils and how to serve this item"} /></CoreField>
        </DishFormGroup>

        <DishFormGroup {...group("allergens")} title="Allergens" summary={<>
          <span>{seeNone ? "No allergens" : allergenNotes.length ? `${allergenNotes.length} ${allergenNotes.length === 1 ? "code" : "codes"}` : "Not provided yet"}</span>
          {unchanged && item?.details?.reviewed_by && item.details.reviewed_on ? <>{" · "}<span>{`checked with the kitchen ${new Date(`${item.details.reviewed_on}T12:00:00Z`).toLocaleDateString("en-US", {month: "short", day: "numeric", timeZone: "UTC"})}`}</span></> : null}
        </>}>
          <input type="hidden" name="allergens" value={seeNone ? "" : seeAllergens} />
          {seeNone && <input type="hidden" name="no-allergens" value="on" />}
          {seeNone ? <p className="df-none">{allergenNotes.length ? "Saving will mark this as having no allergens and take off the codes it has now." : "The kitchen or bar checked this item and it has none."}</p>
            : allergenNotes.length ? <AllergenRows notes={allergenNotes} ingredients={listFromText(seeIngredients)} description={item?.description ?? ""} initial={storedSources} answers={formType === "food"} onChange={setSourceList} onRemove={note => setSeeAllergens(allergenNotes.filter(have => have !== note).join(", "))} />
            : <p className="df-none">Nothing here yet. Until you add them, the team sees that a review is needed.</p>}
          {!seeNone && allergenNotes.length > 0 && formType === "food" && <p className="muted text-xs">Tap one to say where it comes from and if it can be left out. Only answered ones show that to the team.</p>}
          {adding && !seeNone && <AllergenPicker notes={allergenNotes} text={newAllergen} onText={setNewAllergen} onAdd={addAllergens} onDone={() => { setAdding(false); setNewAllergen(""); }} />}
          <div className="df-actions">
            {seeNone ? <button type="button" className="btn secondary" onClick={() => setSeeNone(false)}>It has allergens</button> : <>
              {!adding && <button type="button" className="btn secondary" onClick={() => setAdding(true)}><Plus size={14} aria-hidden="true" />Add an allergen</button>}
              <button type="button" className="btn secondary" onClick={() => { setSeeNone(true); setAdding(false); setNewAllergen(""); }}>No allergens</button>
            </>}
          </div>
          {/* The Allergy check reads the ingredients as well as the note. Here the manager meets the difference
            before a server does. HEAT warns about them either way, but the note is what a server reads out loud. */}
          {!!notInNote.length && <div className="df-also" role="status">
            <b><span>The ingredients also mention:</span>{" "}{notInNote.map((label, n) => <Fragment key={label}>{n > 0 && ", "}<span>{label}</span></Fragment>)}</b>
            <p>Your note does not. Add it?</p>
            <div className="df-actions">{notInNote.map(label => <button key={label} type="button" className="btn secondary" onClick={() => addAllergens(label)}><Plus size={14} aria-hidden="true" /><span>{label}</span></button>)}</div>
          </div>}
          {!seeNone && allergyPreview.filter(row => row.confirm).map(row => <p key={row.label} className="word-note">{row.confirm}</p>)}
          <InfoRow info="Your name and today’s date are recorded, and refresh every time you save with this ticked."><label className="check-row">
            <input type="checkbox" name="allergens-reviewed" defaultChecked={!!item?.details?.reviewed_by} />
            <span>Allergens reviewed by me as a chef or manager</span>
          </label></InfoRow>
        </DishFormGroup>

        <DishFormGroup {...group("video")} title="Video" summary={video.video_path ? "Added" : "None yet"}>
          {item ? <DishVideoEditor item={{...item, ...video}} onChanged={patch => { setVideo(patch); void onRefresh(); }} />
            : <p className="muted text-sm">{`Save the ${noun} first, then you can add a video that explains it.`}</p>}
        </DishFormGroup>

        <DishFormGroup {...group("more")} title="More" summary="Price label, observations, extra fields">
          <CoreField id="price_label" name="Alternative price label" label="Price label (instead of the price)" ready={cards.ready} scope={scope}><input id="price-label" name="price-label" maxLength={40} defaultValue={item?.price_label ?? ""} placeholder="Market price, or $60 / $120" /></CoreField>
          <CoreField id="observations" name="Observations" label="Observations (optional)" ready={cards.ready} scope={scope}><textarea id="observations" name="observations" maxLength={2000} defaultValue={item?.observations?.trim() || details.observation} placeholder={formType === "wine" ? "Pouring, storage, when to offer it" : "Service notes and restrictions"} /></CoreField>
          <CardFieldInputs part="extra" restaurantId={restaurant.id} contentType={formType} rows={cards.rows} ready={cards.ready} items={items} many={many} values={item?.details} onRows={onCardRows} onDeleted={afterDelete} />
        </DishFormGroup>

        <label className="check-row df-check">
          <input type="checkbox" required /><span>I have checked the ingredients and allergens with the kitchen.</span>
        </label>
        {item && learners > 0 && <fieldset className="df-kind">
          <legend>{learners === 1 ? "1 person took this quiz. What kind of change is it?" : `${learners} people took this quiz. What kind of change is it?`}</legend>
          <label><input type="radio" name="edit-kind" value="review" required /><span><b>Ask the team to review</b><small>They get a notification and take the quiz again.</small></span></label>
          <label><input type="radio" name="edit-kind" value="small" /><span><b>Small fix</b><small>Everyone keeps their results. Nobody is notified.</small></span></label>
        </fieldset>}
        <div className="df-save"><button className="btn" disabled={busy}>{busy ? `Saving ${noun}…` : item ? "Save changes" : "Save menu item"}</button></div>
      </fieldset>
    </form>
    </div>
  );
}

// A pre-shift with ten focus items is no focus at all; the database refuses more than this too.
const FOCUS_LIMIT = 10;
// The posted pre-shift on Today: the same grouped board the team sees (the note, Out tonight, Running low,
// Push tonight, Changed, New), in two columns on a wide screen, with the button to print it. It reloads
// every minute and when the tab comes back, so a dish added from a phone shows here too.
// Nothing posted, no card. The row above it (green dot, pencil) is the way in to edit.
function PostedPreShiftCard({restaurantId, items, restaurantName}: {restaurantId: string; items: MenuItem[]; restaurantName: string}) {
  const [board, setBoard] = useState<ShiftBoardResponse["board"]>(null);
  useEffect(() => {
    if (!supabase) return;
    let alive = true;
    const load = () => void supabase!.rpc("get_preshift_board", {rid: restaurantId}).then(({data, error}) => {
      if (!alive || error) return;
      const next = (data as ShiftBoardResponse | null)?.board ?? null;
      setBoard(next && next.restaurant_id === restaurantId ? next : null);
    });
    load();
    const refresh = () => {if (document.visibilityState === "visible") load();};
    const timer = setInterval(refresh, 60000);
    document.addEventListener("visibilitychange", refresh);
    return () => {alive = false;clearInterval(timer);document.removeEventListener("visibilitychange", refresh);};
  }, [restaurantId]);
  const focusIds = board?.focus_item_ids?.length ? board.focus_item_ids : board?.focus_item_id ? [board.focus_item_id] : [];
  // An emptied board is a row with nothing in it, not a missing row.
  if (!board || !(board.note.trim() || board.entries.length || focusIds.length)) return null;
  const nameOf = (id: string) => items.find(item => item.id === id)?.name ?? "Menu item unavailable";
  return <section className="panel today-card pb-today" aria-label="Today’s pre-shift">
    <div className="pb-stamp">
      <span className="section-chip">Pre-shift</span>
      <DownloadSheet label="Print today’s pre-shift" build={async () => preshiftSheet({serviceDate: board.service_date, note: board.note, postedBy: board.posted_by_name?.trim(), updated: board.updated_at, focus: focusIds.map(id => items.find(item => item.id === id)?.name).filter((name): name is string => !!name), groups: Object.entries(SHIFT_STATUS_LABELS).map(([status, label]) => ({label, entries: board.entries.filter(entry => entry.status === status).map(entry => ({name: nameOf(entry.menu_item_id), status, detail: entry.detail}))}))}, {restaurant: restaurantName})} />
    </div>
    <BoardView note={board.note} focusIds={focusIds} entries={board.entries} items={items} />
  </section>;
}
// Pre-shift: one card to write today's board (the note, the dishes to push, the 86 board), with who gets it
// and the lime Post kept at the bottom of the screen. A dish goes on the 86 board as soon as it's picked, with
// its four statuses and its detail right under it. On a wide screen the team's view sits beside the form and
// updates as you type. Once posted, the form gives way to the board as the team sees it, with Edit and Delete.
function PreShiftManager({restaurant, items, itemsLoading, refreshItems, startEditing}: {restaurant: Restaurant; items: MenuItem[]; itemsLoading: boolean; refreshItems: () => Promise<void>; startEditing: boolean}) {
  // Opened from the pencil on Today: start with the posted board already in the form, as the Edit button does.
  const [openInEdit] = useState(startEditing);
  // True while the form is filled with the posted board: the "On the board today" card above would only repeat it.
  const [editing, setEditing] = useState(false);
  const {namesFor, labelFor} = useTaxonomy();
  const [serviceDate, setServiceDate] = useState("");
  // What is actually on the board right now, as opposed to what is being typed.
  const [posted, setPosted] = useState<ShiftBoardResponse["board"]>(null);
  // What is on the board right now: the list, or the single item a board posted before today’s change.
  const postedFocusIds = posted?.focus_item_ids?.length ? posted.focus_item_ids : posted?.focus_item_id ? [posted.focus_item_id] : [];
  const [confirmClear, setConfirmClear] = useState(false);
  const [note, setNote] = useState("");
  const [focusIds, setFocusIds] = useState<string[]>([]);
  const [entries, setEntries] = useState<ShiftBoardEntry[]>([]);
  // The "To" menu under the form, and who the posted board went to ("everyone", "working" or how many picked).
  const [toOpen, setToOpen] = useState(false);
  const [postedTo, setPostedTo] = useState<{kind: "everyone" | "working" | "pick"; count: number}>({kind: "everyone", count: 0});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [teamOptions, setTeamOptions] = useState<{user_id: string; name: string}[]>([]);
  const [audience, setAudience] = useState<"everyone" | "working" | "pick">("everyone");
  const [recipientIds, setRecipientIds] = useState<string[]>([]);
  // Who has a published shift today: one tap sends the board to just them.
  const [workingIds, setWorkingIds] = useState<string[]>([]);
  const sequence = useRef(0);
  const loadBoard = useCallback(async (prefill = false) => {
    const request = ++sequence.current;
    setLoading(true);setError("");setMessage("");
    try {
      if (!supabase) throw new Error("Please connect to your workspace and try again.");
      const [result, team, working] = await Promise.all([
        supabase.rpc("get_preshift_board", {rid: restaurant.id}),
        supabase.rpc("shift_team_options", {rid: restaurant.id}),
        supabase.rpc("preshift_working_today", {rid: restaurant.id}),
      ]);
      if (result.error) throw new Error(result.error.message);
      if (team.error) throw new Error(team.error.message);
      if (working.error) throw new Error(working.error.message);
      const data = result.data as ShiftBoardResponse;
      const recipients = data.board ? await supabase.rpc("shift_recipients", {note_id: data.board.id}) : {data: [], error: null};
      if (recipients.error) throw new Error(recipients.error.message);
      if (request !== sequence.current) return;
      const selected = (recipients.data as {user_id: string; name: string}[]).map(person => person.user_id);
      const onToday = (working.data as {user_id: string}[]).map(person => person.user_id);
      setTeamOptions(team.data as {user_id: string; name: string}[]);
      setWorkingIds(onToday);
      setRecipientIds(prefill ? selected : []);
      setPostedTo({kind: !selected.length ? "everyone" : selected.length === onToday.length && selected.every(id => onToday.includes(id)) ? "working" : "pick", count: selected.length});
      // A board sent to exactly today's people reopens on "Working today".
      const sameAsToday = selected.length > 0 && selected.length === onToday.length && selected.every(id => onToday.includes(id));
      // A new board starts on "Working today" when someone has a shift; with nobody scheduled it stays on Everyone.
      setAudience(!prefill ? (onToday.length ? "working" : "everyone") : !selected.length ? "everyone" : sameAsToday ? "working" : "pick");
      setServiceDate(data.service_date);
      setNote(prefill ? data.board?.note ?? "" : "");
      // A board saved before the focus list existed still has its single item.
      setFocusIds(!prefill ? [] : data.board?.focus_item_ids?.length ? data.board.focus_item_ids : data.board?.focus_item_id ? [data.board.focus_item_id] : []);
      setEntries(prefill ? data.board?.entries ?? [] : []);
      setPosted(data.board ?? null);
      setEditing(prefill && !!data.board);
      setToOpen(false);
    } catch (e) {
      if (request === sequence.current) {setServiceDate("");setError(e instanceof Error ? e.message : "Could not load the pre-shift board.");}
    } finally {
      if (request === sequence.current) setLoading(false);
    }
  }, [restaurant.id]);
  useEffect(() => {void loadBoard(openInEdit);return () => {sequence.current++;};}, [loadBoard, openInEdit]);
  const updateEntry = (id: string, change: Partial<ShiftBoardEntry>) => {setEntries(current => current.map(entry => entry.menu_item_id === id ? {...entry, ...change} : entry));setMessage("");};
  useEffect(() => {
    if (!toOpen) return;
    const away = (e: PointerEvent) => {if (!(e.target as Element).closest?.(".pb-to-wrap")) setToOpen(false);};
    const esc = (e: KeyboardEvent) => {if (e.key === "Escape") setToOpen(false);};
    document.addEventListener("pointerdown", away);document.addEventListener("keydown", esc);
    return () => {document.removeEventListener("pointerdown", away);document.removeEventListener("keydown", esc);};
  }, [toOpen]);
  async function clearBoard() {
    if (!supabase || busy || loading || !serviceDate) return;
    setBusy(true);setError("");setMessage("");
    try {
      // A real delete, not an empty board posted over the top: the row goes and its
      // 86 rows and focus items go with it, so tomorrow starts from nothing.
      const result = await supabase.from("shift_notes").delete().eq("restaurant_id", restaurant.id).eq("service_date", serviceDate);
      if (result.error) throw new Error(result.error.message);
      setNote("");setFocusIds([]);setEntries([]);setConfirmClear(false);
      await loadBoard();
      setMessage("Today’s board is down. Your team no longer sees it.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "The board could not be taken down. Please try again.");
    } finally {setBusy(false);}
  }
  async function post() {
    if (!supabase || busy || loading || !serviceDate) return;
    if (!note.trim() && !focusIds.length && !entries.length) {setError("Write a note or add something first. To remove today’s board, use Delete.");return;}
    if (audience === "working" && !workingIds.length) {setError("No one has a published shift today. Send it to everyone, or pick who's on.");return;}
    setBusy(true);setError("");setMessage("");
    try {
      const result = await supabase.rpc("save_preshift_board", {
        rid: restaurant.id, board_date: serviceDate, board_note: note,
        focus_ids: focusIds,
        board_entries: entries.map(entry => ({menu_item_id: entry.menu_item_id, status: entry.status, detail: entry.detail.trim()})),
      });
      if (result.error) throw new Error(result.error.message);
      const selected = audience === "everyone" ? [] : audience === "working" ? workingIds : recipientIds;
      try {
        const saved = await supabase.rpc("set_shift_recipients", {note_id: result.data, learner_ids: selected});
        if (saved.error) throw new Error(saved.error.message);
      } catch (e) {
        throw new Error(`The board content was saved, but the audience could not be updated. The previous audience still applies; a new board is visible to the whole team. Retry Post to save your selection. ${e instanceof Error ? e.message : ""}`);
      }
      const names = selected.map(id => teamOptions.find(person => person.user_id === id)?.name || "Team member");
      const recipients = names.length <= 2 ? names.join(" and ") : `${names.slice(0, 2).join(", ")} and ${names.length - 2} ${names.length === 3 ? "other" : "others"}`;
      await loadBoard();
      notify("preshift_posted", result.data as string);
      setMessage(audience === "working" ? `Posted to the ${selected.length} ${selected.length === 1 ? "person" : "people"} working today.` : names.length ? `Posted to ${recipients}.` : "Posted to the whole team.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "The board could not be posted. Please try again.");
    } finally {setBusy(false);}
  }
  const itemOptions = CONTENT_TYPES.map(type => <optgroup key={type} label={labelFor(type).heading}>{inMenuOrder(items.filter(item => contentTypeOf(item) === type), namesFor(type)).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</optgroup>);
  // "Delete" asks once more. It is shown under the posted card, and under the Delete and Cancel row while editing.
  const deleteConfirm = confirmClear ? <div className="mt-5 border-t border-line pt-4"><p>Delete today’s board? It comes off every phone. The note, the focus and the 86 board go with it. You can write a new one straight after.</p><div className="mt-3 flex flex-wrap gap-3"><button type="button" className="btn secondary card-admin-danger" disabled={busy} onClick={() => void clearBoard()}>{busy ? "Deleting\u2026" : "Yes, delete"}</button><button type="button" className="btn secondary" disabled={busy} onClick={() => setConfirmClear(false)}>Keep it</button></div></div> : null;
  const isEmpty = !note.trim() && !focusIds.length && !entries.length;
  const nameOfItem = (id: string) => items.find(item => item.id === id)?.name ?? "Menu item unavailable";
  const peopleCount = (n: number) => `${n} ${n === 1 ? "person" : "people"}`;
  const toLabel = audience === "everyone" ? "Everyone" : audience === "working" ? `Working today${workingIds.length ? ` · ${workingIds.length}` : ""}` : recipientIds.length ? peopleCount(recipientIds.length) : "Pick people";
  const chooseAudience = (next: "everyone" | "working" | "pick") => {setAudience(next);setToOpen(false);setMessage("");};
  const hasPosted = !!posted && !!(posted.note.trim() || postedFocusIds.length || posted.entries.length);
  const postedAt = posted?.updated_at ? new Date(posted.updated_at).toLocaleTimeString([], {hour: "numeric", minute: "2-digit"}) : "";
  const postedToLabel = postedTo.kind === "everyone" ? "Everyone" : postedTo.kind === "working" ? "Working today" : peopleCount(postedTo.count);
  const download = posted ? <DownloadSheet label="Print today’s pre-shift" build={async () => preshiftSheet({serviceDate: posted.service_date, note: posted.note, postedBy: posted.posted_by_name?.trim(), updated: posted.updated_at, focus: postedFocusIds.map(id => items.find(item => item.id === id)?.name).filter((name): name is string => !!name), groups: Object.entries(SHIFT_STATUS_LABELS).map(([status, label]) => ({label, entries: posted.entries.filter(entry => entry.status === status).map(entry => ({name: nameOfItem(entry.menu_item_id), status, detail: entry.detail}))}))}, {restaurant: restaurant.name})} /> : null;

  // Posted and not being edited: the board as the team sees it, and what can be done with it.
  const postedCard = posted && hasPosted && !editing ? <section className="panel pb-card pb-posted" aria-label="Board posted today">
    <div className="pb-stamp"><span className="pb-ok"><span className="pb-tick" aria-hidden="true"><Check size={12} /></span><span>Posted</span>{postedAt && <span data-no-translate>{postedAt}</span>}<span aria-hidden="true">·</span><span>{postedToLabel}</span></span>
      <span className="muted text-xs">This is what the team sees</span></div>
    <BoardView note={posted.note} focusIds={postedFocusIds} entries={posted.entries} items={items} />
    {!confirmClear && <div className="pb-actions"><button type="button" className="btn secondary posted-edit" disabled={busy} onClick={() => void loadBoard(true)}><Pencil size={14} aria-hidden="true" />Edit</button>
      <button type="button" className="btn secondary card-admin-danger" disabled={busy} onClick={() => setConfirmClear(true)}>Delete</button><span className="pb-grow" />{download}</div>}
    {deleteConfirm}
  </section> : null;

  const form = <div className="pb-layout">
    <div className="pb-main">
      {editing && <div className="pb-editing"><p className="text-sm"><b>Editing today’s board.</b> Change what you need, then post it again.</p>
        {!confirmClear && <div className="pb-actions"><button type="button" className="btn secondary" disabled={busy} onClick={() => void loadBoard()}>Cancel</button><button type="button" className="btn secondary card-admin-danger" disabled={busy} onClick={() => setConfirmClear(true)}>Delete</button></div>}
        {deleteConfirm}</div>}
      <fieldset disabled={busy} className="panel pb-form">
        <div className="pb-block">
          <label htmlFor="shift-note" className="pb-label">Note to the floor</label>
          <textarea id="shift-note" maxLength={2000} value={note} onChange={e => {setNote(e.target.value);setMessage("");}} placeholder="Two VIPs at 8pm on table 12, both shellfish allergies…" />
          {note.length > 1800 && <p className="muted text-right text-xs">{`${note.length}/2000`}</p>}
        </div>
        <div className="pb-block">
          <div className="pb-label"><label htmlFor="shift-focus">Push tonight</label><small>{`${focusIds.length} of ${FOCUS_LIMIT}`}</small></div>
          {focusIds.length < FOCUS_LIMIT && <DishPicker id="shift-focus" items={items} disabled={itemsLoading} excludedIds={focusIds} placeholder="Type a dish to push" onPick={item => {setFocusIds(current => current.includes(item.id) ? current : [...current, item.id]);setMessage("");}} />}
          {focusIds.length ? <div className="pb-chips">{focusIds.map(id => <button key={id} type="button" className="dish-chip" aria-label={`Remove ${nameOfItem(id)} from today’s focus`} onClick={() => {setFocusIds(current => current.filter(value => value !== id));setMessage("");}}><span data-no-translate>{nameOfItem(id)}</span><X size={13} aria-hidden="true" /></button>)}</div>
            : <p className="muted text-xs">Nothing to push today.</p>}
        </div>
        <div className="pb-block">
          <div className="pb-label"><label htmlFor="shift-item">86 board</label>{!!entries.length && <small>{`${entries.length} ${entries.length === 1 ? "dish" : "dishes"}`}</small>}</div>
          <DishPicker id="shift-item" items={items} disabled={itemsLoading} excludedIds={entries.map(entry => entry.menu_item_id)} placeholder="Type a dish to add" onPick={item => {setEntries(current => current.some(entry => entry.menu_item_id === item.id) ? current : [...current, {menu_item_id: item.id, status: "86", detail: ""}]);setMessage("");}} />
          {entries.length ? <ul className="pb-entries">{entries.map(entry => {
            const name = nameOfItem(entry.menu_item_id);
            return <li key={entry.menu_item_id} className="pb-entry">
              <div className="pb-entry-top"><b data-no-translate>{name}</b><button type="button" className="icon-chip" aria-label={`Remove ${name}`} onClick={() => {setEntries(current => current.filter(row => row.menu_item_id !== entry.menu_item_id));setMessage("");}}><X size={14} aria-hidden="true" /></button></div>
              <div className="category-tabs pb-status" role="group" aria-label={`Status of ${name}`}>{Object.entries(SHIFT_STATUS_LABELS).map(([value, label]) => <button key={value} type="button" aria-pressed={entry.status === value} onClick={() => updateEntry(entry.menu_item_id, {status: value as ShiftBoardEntry["status"]})}>{label}</button>)}</div>
              <input aria-label={`Detail for ${name}`} maxLength={200} placeholder="Detail (optional)" value={entry.detail} onChange={e => updateEntry(entry.menu_item_id, {detail: e.target.value})} />
            </li>;
          })}</ul> : <p className="muted text-xs">Nothing on the 86 board.</p>}
          {itemsLoading && <p role="status" className="muted text-xs">Loading menu items…</p>}
        </div>
        {audience === "pick" && <div className="pb-block" aria-labelledby="shift-pick-heading">
          <div className="pb-label"><span id="shift-pick-heading">Who gets it</span><small>{`${recipientIds.length} of ${teamOptions.length} selected`}</small></div>
          <div className="pb-actions"><button type="button" className="btn secondary" onClick={() => {setRecipientIds(teamOptions.map(person => person.user_id));setMessage("");}}>Select all</button><button type="button" className="btn secondary" onClick={() => {setRecipientIds([]);setMessage("");}}>Clear</button></div>
          <ul className="space-y-2">{teamOptions.map(person => <li key={person.user_id}>
            <label className="!flex min-h-11 cursor-pointer items-center gap-3">
              <input className="!w-4 shrink-0 !p-0" type="checkbox" checked={recipientIds.includes(person.user_id)} onChange={e => {setRecipientIds(current => e.target.checked ? [...current, person.user_id] : current.filter(id => id !== person.user_id));setMessage("");}} />
              <span className="employee-avatar" aria-hidden="true">{(person.name || "Team member").trim().split(/\s+/).slice(0, 2).map(part => part[0]).join("").toUpperCase()}</span>
              <span className="min-w-0 break-words" data-no-translate>{person.name || "Team member"}</span>
            </label>
          </li>)}</ul>
          {!recipientIds.length && <p className="muted text-xs">No one selected means the whole team will see today's board.</p>}
        </div>}
      </fieldset>
      <div className="pb-bar">
        {isEmpty && <p className="muted text-xs">Write a note or add a dish, then post.</p>}
        <div className="pb-bar-row">
          <span className="pb-to"><span className="muted text-xs">To</span>
            <span className="pb-to-wrap">
              <button type="button" className="pb-to-btn" aria-haspopup="menu" aria-expanded={toOpen} disabled={busy} onClick={() => setToOpen(open => !open)}><span>{toLabel}</span><ChevronDown size={14} aria-hidden="true" /></button>
              {toOpen && <div className="pb-menu" role="menu">
                <button type="button" role="menuitemradio" aria-checked={audience === "everyone"} onClick={() => chooseAudience("everyone")}><span>Everyone</span><small>{peopleCount(teamOptions.length)}</small></button>
                <button type="button" role="menuitemradio" aria-checked={audience === "working"} disabled={!workingIds.length} onClick={() => chooseAudience("working")}><span>Working today</span><small>{workingIds.length ? `${workingIds.length} on today's schedule` : "Nobody on today's schedule"}</small></button>
                <button type="button" role="menuitemradio" aria-checked={audience === "pick"} onClick={() => chooseAudience("pick")}><span>Pick people</span><small>Choose names</small></button>
              </div>}
            </span>
          </span>
          <button type="button" className="btn" disabled={busy || itemsLoading || isEmpty} onClick={() => void post()}>{busy ? "Posting…" : editing ? "Post again" : "Post to the floor"}</button>
        </div>
        {error && <button type="button" className="btn secondary" disabled={busy} onClick={() => {void loadBoard();void refreshItems().catch(e => setError(e instanceof Error ? e.message : "Could not load menu items."));}}>Reload saved board</button>}
      </div>
    </div>
    <aside className="pb-preview" aria-label="Team view">
      <div className="pb-preview-head"><span className="section-chip">Team view</span><span className="muted text-xs">Updates as you type</span></div>
      <div className="panel pb-card">{isEmpty ? <p className="muted text-sm">The board shows here as your team will see it.</p> : <BoardView note={note} focusIds={focusIds} entries={entries} items={items} />}</div>
    </aside>
  </div>;

  return <section className="preshift pb-page mx-auto">
    <PageEyebrow>Manager workspace · {restaurant.name}</PageEyebrow>
    <h1 className="mt-3 text-2xl font-semibold">Pre-shift</h1>
    {serviceDate && <p className="muted mt-2 mb-5"><time dateTime={serviceDate}>{new Date(`${serviceDate}T12:00:00Z`).toLocaleDateString(undefined, {dateStyle: "full", timeZone: "UTC"})}</time></p>}
    <Notice text={error} error /><Notice text={message} />
    {loading ? <p role="status" className="muted py-8">Loading today’s board…</p> : !serviceDate ? <button className="btn secondary" onClick={() => void loadBoard()}>Try again</button> : postedCard ?? form}
  </section>;
}

// Light or dark, remembered on this phone. "Match my phone" is the default, so a server
// who already prefers light screens gets one without finding a setting.
type Theme = "system" | "light" | "dark";
function ThemeChoice() {
  const [theme, setTheme] = useState<Theme>("system");
  useEffect(() => {
    let saved: Theme = "system";
    try { saved = (localStorage.getItem("heat-theme") as Theme) || "system"; } catch {}
    setTheme(saved);
  }, []);
  function choose(next: Theme) {
    setTheme(next);
    try { localStorage.setItem("heat-theme", next); } catch {}
    const root = document.documentElement;
    if (next === "system") root.removeAttribute("data-theme");
    else root.setAttribute("data-theme", next);
  }
  return <div className="theme-choice mt-6">
    <p className="eyebrow muted mb-2">Appearance</p>
    <div className="category-tabs" role="group" aria-label="Appearance">
      {([["system", "Auto"], ["light", "Light"], ["dark", "Dark"]] as const).map(([value, label]) =>
        <button key={value} type="button" aria-pressed={theme === value} onClick={() => choose(value)}>{label}</button>)}
    </div>
  </div>;
}
// The owner can rename themselves. Employees are renamed by a manager from the Team tab.
function AccountName({user}: {user: User}) {
  const saved = String(user.user_metadata?.display_name || user.user_metadata?.full_name || "").trim();
  const [name, setName] = useState(String(user.user_metadata?.display_name || user.user_metadata?.full_name || ""));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  async function save() {
    if (!supabase || busy) return;
    const trimmed = name.trim();
    if (!trimmed) {setError("Enter the name your team should see."); return;}
    setBusy(true); setError(""); setMessage("");
    const result = await supabase.auth.updateUser({data: {display_name: trimmed}});
    setBusy(false);
    if (result.error) {setError(result.error.message); return;}
    setMessage("Name updated.");
  }
  // Once a name exists this is done with: change it later from the Team tab.
  if (saved && !message) return null;
  return <section className="panel mt-7 p-5" aria-label="Your account">
    <h2 className="text-xl font-semibold">Your name</h2>
    <p className="muted mt-2 text-sm">What your team sees on the board, and beside anything you review. You can change it later from the Team tab.</p>
    <Notice text={error} error /><Notice text={message} />
    <div className="account-name-row mt-4">
      <input id="account-name" aria-label="Your name" maxLength={80} value={name} disabled={busy} onChange={e => {setName(e.target.value); setMessage(""); setError("");}} />
      <button type="button" className="btn secondary" disabled={busy} onClick={() => void save()}>{busy ? "Saving\u2026" : "Save"}</button>
    </div>
  </section>;
}
type TeamMember = {user_id: string; name: string; role: string; is_owner: boolean; items_taken: number; correct_sum: number; total_sum: number; needs_review: number; last_attempt_at: string | null};
type TeamAttempt = {attempt_count: number; menu_item_id: string; item_name: string; correct: number; total: number; created_at: string; needs_review: boolean};
type TeamAssignment = {id: string; menu_item_id: string; item_name: string; note: string; due_on: string | null; created_at: string};
// Suggestions, not a list to choose from: every kitchen names its jobs differently,
// and a restaurant that calls somebody a captain should be able to type captain.
const TEAM_ROLES = POSITIONS;
// Which job an invite link is for (migration 042). "Anyone" is the restaurant's plain link; each
// position has a link of its own, and whoever joins with it starts in that position.
function InviteFor({restaurantId, busy, action, current, onAnyone, onPick}: {restaurantId: string; busy: boolean; action: (work: () => Promise<void>) => Promise<void>; current: string; onAnyone: () => void; onPick: (role: string, token: string) => void}) {
  const [typing, setTyping] = useState(false);
  const [custom, setCustom] = useState("");
  const pick = (role: string, fresh = false) => void action(async () => {
    if (!supabase) throw new Error("Please reconnect to your workspace.");
    const result = await supabase.rpc("create_position_invite", {rid: restaurantId, member_role: role, fresh});
    if (result.error) throw new Error(result.error.message.includes("create_position_invite") ? "Invite links for a position need database update 042." : result.error.message);
    onPick(role, result.data as string);
  });
  const isChip = TEAM_ROLES.some(value => value.toLowerCase() === current.toLowerCase());
  return <fieldset className="mb-4" disabled={busy}>
    <legend className="mb-2 block text-sm font-semibold">Link for</legend>
    <PositionChips value={current} otherOn={typing || (!!current && !isChip)} onPick={value => {setTyping(false);pick(value);}} onOther={() => setTyping(true)}
      before={<button type="button" className="word-chip" aria-pressed={!current && !typing} onClick={() => {setTyping(false);onAnyone();}}>Anyone</button>} />
    {typing && <form className="mt-3 flex gap-2" onSubmit={event => {event.preventDefault();if (custom.trim()) {setTyping(false);pick(custom.trim());}}}>
      <input id="invite-position" aria-label="Position for this link" maxLength={40} value={custom} placeholder="Captain, maître d’, expo…" onChange={e => setCustom(e.target.value)} />
      <button className="btn secondary shrink-0" disabled={!custom.trim()}>Create link</button>
    </form>}
    <p className="muted mt-3 text-sm">{current ? `Whoever joins with this link starts as ${current}.` : "Whoever joins with this link starts as Server until you choose their position below."}</p>
    {current && <button type="button" className="btn secondary mt-3" onClick={() => pick(current, true)}>Replace this link</button>}
  </fieldset>;
}
function teamLastActive(value: string | null) {
  if (!value) return "Not started yet";
  const date = new Date(value), today = new Date();
  const day = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  const days = Math.max(0, Math.round((day(today) - day(date)) / 86400000));
  return days === 0 ? "Today" : days === 1 ? "Yesterday" : days < 7 ? `${days} days ago` : `${Math.floor(days / 7)} ${days < 14 ? "week" : "weeks"} ago`;
}
function TeamSummary({member, total}: {member: TeamMember; total: number}) {
  return <div className="team-summary"><p className="text-sm">{member.items_taken} of {total} completed · {member.total_sum ? `${Math.round(member.correct_sum / member.total_sum * 100)}% accuracy` : "No quiz results"}</p><p className="muted mt-1 text-xs">{teamLastActive(member.last_attempt_at)}</p></div>;
}
// Five areas, because those are the five places anything can be changed.
// Allergy is not one of them: it is a lookup screen everybody already reads, and
// allergens are typed on the dish card -- so the content library chip is the allergen chip.
const ACCESS_AREAS: {key: string; label: string}[] = [
  {key: "library", label: "Content library"},
  {key: "words", label: "Words, Guides & Our story"},
  {key: "standards", label: "Standards"},
  {key: "preshift", label: "Pre-shift"},
  {key: "team", label: "Team"},
  {key: "schedule_foh", label: "Schedule: front of house"},
  {key: "schedule_boh", label: "Schedule: kitchen"},
];
// Team access builds the whole schedule, so it can also hand out the two schedule chips (048).
const canGive = (key: string, mine: string[]) => mine.includes(key) || (key.startsWith("schedule_") && mine.includes("team"));
function accessSummary(held: string[]) {
  if (held.length >= ACCESS_AREAS.length) return "Full access";
  if (!held.length) return "Read only";
  return held.length === 1 ? "1 area" : held.length + " areas";
}
// Reading is not a chip: everyone reads everything, which is what HEAT is for.
// A chip means "can change things here", and nothing ticked is what a new hire gets.
function AccessPanel({restaurantId, member, current, myAccess, meId, busy, action, setMessage, onSaved}: {restaurantId: string; member: TeamMember; current: string[]; myAccess: string[]; meId: string; busy: boolean; action: (work: () => Promise<void>) => Promise<void>; setMessage: (text: string) => void; onSaved: () => Promise<void>}) {
  const saved = [...current].sort().join(",");
  const [picked, setPicked] = useState<string[]>(current);
  // A different person, or a save that went through, resets what is ticked.
  useEffect(() => {setPicked(current);}, [saved, member.user_id]);
  const firstName = member.name.trim().split(/\s+/)[0] || "They";
  const self = member.user_id === meId;
  const missing = ACCESS_AREAS.some(area => !canGive(area.key, myAccess));
  if (member.is_owner) return <section className="panel my-5 p-5"><h3 className="text-lg font-semibold">What they can change</h3><p className="muted mt-2 text-sm">Everything. The owner&rsquo;s access is not a setting, so there is nothing here to switch off.</p></section>;
  return <section className="panel my-5 p-5">
    <h3 className="text-lg font-semibold">What they can change</h3>
    <p className="muted mt-2 text-sm">{firstName} reads everything either way. Tick where they can add, edit and delete.</p>
    <div className="word-chips mt-4">{ACCESS_AREAS.map(area => {
      const held = picked.includes(area.key);
      return <button key={area.key} type="button" className="word-chip" aria-pressed={held} disabled={busy || self || !canGive(area.key, myAccess)} onClick={() => setPicked(held ? picked.filter(key => key !== area.key) : [...picked, area.key])}>{area.label}</button>;
    })}</div>
    <p className="muted mt-4 text-sm"><strong>Content library</strong> covers dishes, cocktails, wine &amp; sake &mdash; and their allergens. Anyone with it can change what a guest with an allergy is told.</p>
    <p className="muted mt-2 text-sm"><strong>Schedule</strong>: a floor manager gets front of house, the head chef or sous chef gets kitchen. They build, publish and approve changes and time off for their side only. Team builds both.</p>
    {self && <p className="muted mt-2 text-sm">This is you. Nobody can change their own access &mdash; ask the owner or a GM.</p>}
    {!self && missing && <p className="muted mt-2 text-sm">Dimmed areas are ones you do not hold yourself. You can only hand out access you have.</p>}
    {!self && <button className="btn mt-4" disabled={busy || [...picked].sort().join(",") === saved} onClick={() => void action(async () => {
      if (!supabase) throw new Error("Please reconnect to your workspace.");
      const result = await supabase.rpc("set_member_access", {rid: restaurantId, learner_id: member.user_id, new_access: picked});
      if (result.error) throw new Error(result.error.message);
      await onSaved();setMessage("Access saved.");
    })}>Save access</button>}
  </section>;
}
// The roster in groups by position. Positions match whatever case people typed ("server" joins "Server").
function teamGroups<T extends {user_id: string; name: string; role: string; is_owner?: boolean}>(rows: T[], unplaced: Set<string>) {
  const order = [...FOH_POSITIONS, ...KITCHEN_POSITIONS].map(p => p.toLowerCase());
  const groups = new Map<string, {key: string; label: string; rank: number; rows: T[]}>();
  for (const row of rows) {
    const role = row.role.trim();
    const [key, label, rank] = row.is_owner ? ["owner", "Owner", -1]
      : unplaced.has(row.user_id) || !role ? ["none", "No position yet", 10000]
      : [role.toLowerCase(), role, order.includes(role.toLowerCase()) ? order.indexOf(role.toLowerCase()) : 1000];
    const group = groups.get(key) ?? {key, label, rank, rows: []};
    group.rows.push(row);
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) => a.rank - b.rank || a.label.localeCompare(b.label))
    .map(group => ({...group, rows: group.rows.sort((a, b) => a.name.localeCompare(b.name))}));
}
function TeamWorkspace({restaurantId, restaurantName, items, itemsLoading, busy, action, setMessage, onOpenItem, myAccess, meId, onViewing, openMemberId, onOpened, onCount}: {restaurantId: string; restaurantName: string; items: MenuItem[]; itemsLoading: boolean; busy: boolean; action: (work: () => Promise<void>) => Promise<void>; setMessage: (text: string) => void; onOpenItem: (item: MenuItem) => void; myAccess: string[]; meId: string; onViewing: (id: string | null) => void; openMemberId?: string | null; onOpened?: () => void; onCount?: (n: number) => void}) {
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [accessRows, setAccessRows] = useState<Record<string, string[]>>({});
  const [learnerId, setLearnerId] = useState<string | null>(null);
  const [completions, setCompletions] = useState<Completion[]>([]);
  const [teamQuery, setTeamQuery] = useState("");
  // Members whose position nobody has chosen yet (042): asked for here instead of assumed to be Server.
  const [unplaced, setUnplaced] = useState<Set<string>>(new Set());
  // New hires in training (089).
  const {training, reload: reloadTraining} = useTraining(restaurantId);
  const [overdue, setOverdue] = useState<Map<string, number>>(new Map());
  // Assigned study not done yet, per person: "All passed" needs the whole menu passed and none of this left.
  const [openStudy, setOpenStudy] = useState<Map<string, number>>(new Map());
  // Opening somebody is a screen of its own: the page hides the invite panel while it is up.
  const openMember = (id: string | null) => {
    setLearnerId(id); onViewing(id);
    // Opening someone counts as seeing what they finished; a red one stays until it is dealt with.
    if (id && supabase) void Promise.resolve(supabase.rpc("mark_member_completions_seen", {rid: restaurantId, learner: id})).then(() => setCompletions(rows => rows.map(row => row.learner_id === id ? {...row, seen: true} : row)));
  };
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  // Position groups you folded away (Diego, Dec 18). Remembered on this device only; a search opens them all.
  const [closedGroups, setClosedGroups] = useState<Set<string>>(() => {
    try { return new Set(JSON.parse(localStorage.getItem("heat-team-closed") || "[]") as string[]); } catch { return new Set(); }
  });
  const toggleGroup = (key: string) => setClosedGroups(old => {
    const next = new Set(old);
    if (next.has(key)) next.delete(key); else next.add(key);
    try { localStorage.setItem("heat-team-closed", JSON.stringify([...next])); } catch {}
    return next;
  });
  const sequence = useRef(0);
  const loadRoster = useCallback(async () => {
    const request = ++sequence.current;
    setLoading(true);setError("");
    try {
      if (!supabase) throw new Error("Please reconnect to your workspace.");
      const result = await supabase.rpc("team_learning_roster", {rid: restaurantId});
      if (result.error) throw new Error(result.error.message);
      // Someone with no name and no email (a demo, or an owner who hasn't set a name) comes back as
      // their account id; show "Team member" instead of a string of letters and numbers.
      if (request === sequence.current) setMembers((result.data as TeamMember[]).map(m => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(m.name.trim()) ? {...m, name: "Team member"} : m));
      const rights = await supabase.rpc("team_access", {rid: restaurantId});
      if (rights.error) throw new Error(rights.error.message);
      const open = await supabase.rpc("team_without_position", {rid: restaurantId});
      if (!open.error && request === sequence.current) setUnplaced(new Set((open.data ?? []) as string[]));
      // Assigned study that's late, per person (087): shown as a red tag in the list.
      const study = await supabase.rpc("team_study_overview", {rid: restaurantId});
      if (request === sequence.current) {
        const rows = study.error ? [] : (study.data ?? []) as {user_id: string; total: number; done: number; overdue: number}[];
        setOverdue(new Map(rows.map(r => [r.user_id, r.overdue] as const)));
        setOpenStudy(new Map(rows.map(r => [r.user_id, Math.max(0, (r.total ?? 0) - (r.done ?? 0))] as const)));
      }
      const done = await supabase.rpc("team_completions", {rid: restaurantId});
      if (!done.error && request === sequence.current) setCompletions((done.data ?? []) as Completion[]);
      if (request === sequence.current) {
        const map: Record<string, string[]> = {};
        for (const row of ((rights.data as {user_id: string; access: string[]}[]) || [])) map[row.user_id] = row.access || [];
        setAccessRows(map);
      }
    } catch (e) {
      if (request === sequence.current) setError(e instanceof Error ? e.message : "Could not load team progress.");
    } finally {if (request === sequence.current) setLoading(false);}
  }, [restaurantId]);
  useEffect(() => {void loadRoster();return () => {sequence.current++;};}, [loadRoster]);
  useEffect(() => { onCount?.(members.length); }, [members.length, onCount]);
  // Arriving from a line on Home: open that person straight away.
  useEffect(() => {if (openMemberId) {openMember(openMemberId); onOpened?.();}}, [openMemberId]);
  const member = members.find(row => row.user_id === learnerId);
  if (loading || itemsLoading) return <p role="status" className="muted py-8">Loading team progress…</p>;
  if (error) return <section className="panel my-6 p-5"><p role="alert">{error}</p><button className="btn secondary mt-3" onClick={() => void loadRoster()}>Try again</button></section>;
  const needle = teamQuery.trim().toLowerCase();
  const shown = needle ? members.filter(row => row.name.toLowerCase().includes(needle) || row.role.toLowerCase().includes(needle)) : members;
  const statusOf = (row: TeamMember) => {
    const late = overdue.get(row.user_id) ?? 0;
    return unplaced.has(row.user_id) ? <span className="mp-tag">Choose position</span> : late ? <span className="mp-tag late">{`${late} overdue`}</span> : row.needs_review > 0 ? <span className="tm-meta">{`${row.needs_review} to review`}</span> : !items.length ? null : row.items_taken >= items.length && !(openStudy.get(row.user_id) ?? 0) ? <span className="tm-pass"><Check size={12} aria-hidden="true" />All passed</span> : <span className="tm-meta">{row.items_taken > 0 ? `${Math.min(row.items_taken, items.length)} of ${items.length} passed` : "Not started"}</span>;
  };
  const initials = (text: string) => text.split(/\s+/).slice(0,2).map(part => part[0]).join("").toUpperCase();
  const go = (id: string) => {openMember(id);setMessage("");window.scrollTo(0, 0);};
  // One person (Gaby, Dec 28; mockup team-options, D). On a computer the whole team stays on the left, A to Z, so you
  // can go from person to person; on a phone the arrows at the top do that, in the order of the Team list.
  if (member) {
    const order = teamGroups(members, unplaced).flatMap(group => group.rows);
    return <div className="tmd">
      <aside className="tmd-side" aria-label="Your team">
        <button type="button" className="btn secondary" disabled={busy} onClick={() => openMember(null)}><ArrowLeft size={16} />Team</button>
        <div className="team-search"><Search size={18} aria-hidden="true" /><input type="text" aria-label="Search your team" placeholder="Search your team" autoComplete="off" value={teamQuery} onChange={e => setTeamQuery(e.target.value)} />{teamQuery && <button type="button" className="team-search-clear" aria-label="Clear the search" onClick={() => setTeamQuery("")}><X size={16} /></button>}</div>
        {shown.length ? <ul className="panel tmd-list">{[...shown].sort((a, b) => a.name.localeCompare(b.name)).map(row => <li key={row.user_id}><button type="button" className="tmd-row" aria-current={row.user_id === member.user_id ? "true" : undefined} disabled={busy} onClick={() => {if (row.user_id !== member.user_id) go(row.user_id);}}>
          <span className="ts-av" aria-hidden="true" data-no-translate>{initials(row.name)}</span>
          <span className="tmd-name"><b data-no-translate>{row.name}</b><small>{unplaced.has(row.user_id) ? "No position yet" : row.is_owner ? "Owner" : row.role}</small></span>
          {statusOf(row)}
        </button></li>)}</ul> : <p className="muted py-6 text-center">No one matches “{teamQuery.trim()}”.</p>}
      </aside>
      <TeamMemberDetail key={member.user_id} training={training.get(member.user_id)} reloadTraining={reloadTraining} restaurantId={restaurantId} restaurantName={restaurantName} member={member} needsPosition={unplaced.has(member.user_id)} items={items} busy={busy} action={action} setMessage={setMessage} onBack={() => openMember(null)} onReload={loadRoster} onRemoved={async () => {openMember(null);await loadRoster();}} onOpenItem={onOpenItem} access={member.is_owner ? ACCESS_AREAS.map(area => area.key) : (accessRows[member.user_id] || [])} myAccess={myAccess} meId={meId} place={order.findIndex(row => row.user_id === member.user_id)} count={order.length} onStep={by => {const next = order[order.findIndex(row => row.user_id === member.user_id) + by]; if (next) go(next.user_id);}} />
    </div>;
  }
  // One card of rows (Dec 2026, mockups/team-list-colour.html): owner first, then A to Z; name over position,
  // cobalt initials, red overdue, grey to review or how much of the menu is passed, green All passed.
  return <section className="mt-5 tm-roster" aria-label="Team roster">{!!members.length && <div className="team-search"><Search size={18} aria-hidden="true" /><input type="text" aria-label="Search your team" placeholder="Search your team" autoComplete="off" value={teamQuery} onChange={e => setTeamQuery(e.target.value)} />{teamQuery && <button type="button" className="team-search-clear" aria-label="Clear the search" onClick={() => setTeamQuery("")}><X size={16} aria-hidden="true" /></button>}</div>}{unplaced.size > 0 && <p className="notice mb-3">{unplaced.size === 1 ? "1 new person needs a position. Until you choose one, they show as Server on the schedule." : `${unplaced.size} new people need a position. Until you choose one, they show as Server on the schedule.`}</p>}
    {/* Grouped by position (Diego, Dec 18): owners first, then the floor and the kitchen in the usual order, then
        anything else A to Z, and people without a position last. A to Z inside each group. */}
    {teamGroups(shown, unplaced).map(group => { const open = !!needle || !closedGroups.has(group.key); return <div key={group.key} className={open ? "tm-group" : "tm-group closed"}>
    <button type="button" className="tm-group-head" aria-expanded={open} aria-controls={`tm-group-${group.key.replace(/\W+/g, "-")}`} disabled={!!needle} onClick={() => toggleGroup(group.key)}>
      <span className="section-chip tm-group-chip"><span>{group.label}</span><span>{`\u00a0· ${group.rows.length}`}</span></span>
      <ChevronDown size={18} className="tm-group-chev" aria-hidden="true" />
    </button>
    {open && <div id={`tm-group-${group.key.replace(/\W+/g, "-")}`} className="panel mp-card tm-card"><ul className="mp-list">{group.rows.map(row => <li key={row.user_id}><button type="button" className="mp-row" disabled={busy} onClick={() => {openMember(row.user_id);setMessage("");}}>
      <span className="ts-av" aria-hidden="true" data-no-translate>{row.name.split(/\s+/).slice(0,2).map(part => part[0]).join("").toUpperCase()}</span>
      <span className="mp-text tm-name"><b data-no-translate>{row.name}</b><small>{unplaced.has(row.user_id) ? "No position yet" : row.is_owner ? "Owner" : row.role}</small></span>
      <TrainingTag t={training.get(row.user_id)} />
      {statusOf(row)}
      <ChevronRight size={16} className="muted" aria-hidden="true" />
    </button></li>)}</ul></div>}</div>; })}
    {!!members.length && !shown.length && <p className="muted py-6 text-center">No one matches “{teamQuery.trim()}”.</p>}</section>;
}
function TeamMemberDetail({training, reloadTraining, restaurantId, restaurantName, member, needsPosition = false, items, busy, action, setMessage, onBack, onReload, onRemoved, onOpenItem, access, myAccess, meId, place, count, onStep}: {place: number; count: number; onStep: (by: number) => void; training: Training | undefined; reloadTraining: () => Promise<void>; restaurantId: string; restaurantName: string; member: TeamMember; needsPosition?: boolean; items: MenuItem[]; busy: boolean; action: (work: () => Promise<void>) => Promise<void>; setMessage: (text: string) => void; onBack: () => void; onReload: () => Promise<void>; onRemoved: () => Promise<void>; onOpenItem: (item: MenuItem) => void; access: string[]; myAccess: string[]; meId: string}) {
  const {namesFor, labelFor, rank} = useTaxonomy();
  const [name, setName] = useState(member.name);
  // Name & role and Can change start closed, so what this person studies is the first thing you see.
  // Someone new with no position yet opens straight on it, with nothing picked for them.
  const [openPanel, setOpenPanel] = useState<"" | "profile" | "access" | "sidework" | "training">(needsPosition ? "profile" : "");
  // Side work for someone who doesn't usually get it (a host, a bartender…; 081). Servers, S.A.s, runners and
  // the kitchen don't get the box.
  const sidework = useMemberSidework(restaurantId, member.user_id);
  const offersSidework = !!member.role.trim() && !isServer(member.role) && !isHelper(member.role) && !KITCHEN_POSITIONS.some(k => k.toLowerCase() === member.role.trim().toLowerCase());
  const [role, setRole] = useState(needsPosition ? "" : member.role);
  // The box starts hidden unless this person already has a title none of the chips offer.
  const [typing, setTyping] = useState(!needsPosition && !TEAM_ROLES.some(value => value.toLowerCase() === member.role.trim().toLowerCase()));
  const [attempts, setAttempts] = useState<TeamAttempt[]>([]);
  const [assignments, setAssignments] = useState<TeamAssignment[]>([]);
  const [confirmRemove, setConfirmRemove] = useState(false);
  // The Assign study picker, on its own screen.
  // Which dishes it opens on: To review, or one section (from Assign next to it).
  const [assigning, setAssigning] = useState<Show | "">("");
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const sequence = useRef(0);
  const loadDetail = useCallback(async () => {
    const request = ++sequence.current;
    setLoading(true);setError("");
    try {
      if (!supabase) throw new Error("Please reconnect to your workspace.");
      const [scores, assigned] = await Promise.all([
        supabase.rpc("team_member_print_progress", {rid: restaurantId, learner_id: member.user_id}),
        supabase.rpc("team_member_assignments", {rid: restaurantId, learner_id: member.user_id}),
      ]);
      if (scores.error) throw new Error(scores.error.message);
      if (assigned.error) throw new Error(assigned.error.message);
      if (request === sequence.current) {setAttempts(scores.data as TeamAttempt[]);setAssignments(assigned.data as TeamAssignment[]);}
    } catch (e) {
      if (request === sequence.current) setError(e instanceof Error ? e.message : "Could not load member details.");
    } finally {if (request === sequence.current) setLoading(false);}
  }, [restaurantId, member.user_id]);
  useEffect(() => {void loadDetail();return () => {sequence.current++;};}, [loadDetail]);
  // The sign-in email, so a manager can tell someone which one they used. If the database has not been updated yet, the line is simply left off.
  useEffect(() => {
    let live = true;
    if (supabase) void Promise.resolve(supabase.rpc("team_member_email", {rid: restaurantId, learner_id: member.user_id})).then(result => {
      if (live) setEmail(!result.error && typeof result.data === "string" ? result.data : "");
    });
    return () => {live = false;};
  }, [restaurantId, member.user_id]);
  const review = attempts.filter(row => learningStatus(row) !== "At target").sort((a,b) => a.correct / a.total - b.correct / b.total);
  // Standards and Our story assigned to read (087), and the pages to pick from.
  const study = useStudyPages(restaurantId, member.user_id);
  const readingsDone = study.readings.filter(r => r.read_at).length;
  const readingsLate = study.readings.filter(r => !r.read_at && r.due_on && daysUntil(r.due_on) < 0).length;
  // What happened with each assigned item. The scores above already know; the Assigned list just never asked.
  const assignmentStatus = (assignment: TeamAssignment) => {
    const score = attempts.find(row => row.menu_item_id === assignment.menu_item_id);
    // Plain words and one small tag (Gaby, Dec 16): no codes, nothing that wraps.
    if (!score || !score.total) return {done: false, label: "Not done yet", tag: "To do", tone: "new"};
    const passed = learningStatus(score) === "At target";
    // A pass from before the assignment does not finish it: the employee is being asked to study it again.
    if (passed && new Date(score.created_at).getTime() < new Date(assignment.created_at).getTime()) return {done: false, label: `Not done yet · passed ${score.correct}/${score.total} before`, tag: "To do", tone: "new"};
    if (score.needs_review) return {done: false, label: `Quiz changed since their ${score.correct}/${score.total}`, tag: "Review", tone: "changed"};
    return passed ? {done: true, label: `Done · ${score.correct}/${score.total}`, tag: "Done", tone: "passed"} : {done: false, label: `Needs practice · ${score.correct}/${score.total}`, tag: "Practice", tone: "practice"};
  };
  // Still to do first, finished at the bottom; due date order holds inside each group.
  // Remind (on an overdue dish) sends one notification; the button then says Reminded until the page is opened again.
  const [reminded, setReminded] = useState(false);
  // Past its due day and not done: Overdue, in red (Dec 2026).
  const withOverdue = (assignment: TeamAssignment) => {
    const status = assignmentStatus(assignment);
    return !status.done && assignment.due_on && daysUntil(assignment.due_on) < 0 ? {...status, tag: "Overdue", tone: "practice", overdue: true} : {...status, overdue: false};
  };
  const assignmentRows = assignments.map(assignment => ({assignment, status: withOverdue(assignment)})).sort((a, b) => Number(a.status.done) - Number(b.status.done) || Number(b.status.overdue) - Number(a.status.overdue));
  const assignmentsDone = assignmentRows.filter(row => row.status.done).length;
  const assignmentsLate = assignmentRows.filter(row => row.status.overdue).length;
  // Dishes already handed over and not finished: the list shows "Assigned" instead of a button.
  const assignedIds = new Set(assignmentRows.filter(row => !row.status.done).map(row => row.assignment.menu_item_id));
  const scores = new Map(attempts.filter(row => row.total > 0).map(row => [row.menu_item_id, (row.needs_review ? {text: "Quiz changed", tone: "changed"} : {text: `${row.correct}/${row.total}`, tone: learningStatus(row) === "At target" ? "passed" : "practice"}) as DishScore] as const));
  // Assign study is its own screen (Dec 2026, mockups/person-page.html): the person page stays short.
  if (assigning) return <section className="tmd-assign">
    <div className="mb-5"><button type="button" className="btn secondary" disabled={busy} onClick={() => setAssigning("")}><ArrowLeft size={16} /><span data-no-translate>{member.name}</span></button></div>
      <AssignDishes start={assigning} title={<>Assign study to <span data-no-translate>{member.name}</span></>} items={items} pages={study.pages} practiceIds={new Set(review.map(row => row.menu_item_id))} quizzedIds={new Set(attempts.filter(row => row.total > 0).map(row => row.menu_item_id))} scores={scores} assignedIds={assignedIds} busy={busy} group={list => CONTENT_TYPES.map(type => ({key: type, heading: labelFor(type).heading, items: inMenuOrder(list.filter(item => contentTypeOf(item) === type), namesFor(type))})).filter(section => section.items.length)} onAssign={(ids, note, due, pages) => action(async () => {
        if (!supabase) throw new Error("Please reconnect to your workspace.");
        if (ids.length) {
          const result = await supabase.rpc("assign_menu_items", {rid: restaurantId, learner_id: member.user_id, mids: ids, note, due: due || null});
          if (result.error) throw new Error(result.error.message);
        }
        // Standards and story topics go through 087's assign_study_many, for this one person.
        if (pages.sops.length || pages.stories.length) {
          const result = await supabase.rpc("assign_study_many", {rid: restaurantId, learner_ids: [member.user_id], mids: [], sop_ids: pages.sops, story_ids: pages.stories, note, due: due || null});
          if (result.error) throw new Error(result.error.message);
        }
        notify("study_assigned", restaurantId, member.user_id);
        await loadDetail();await study.reload();
        const n = ids.length + pages.sops.length + pages.stories.length;
        setMessage(n === 1 ? "Study item assigned." : "Study items assigned.");
        setAssigning("");window.scrollTo(0, 0);
      })} />
  </section>;
  // Summary sits by the name on a computer, and in Settings on a phone, where the arrows take its place.
  const summary = (label: string) => !loading && !error && <DownloadSheet variant="button" buttonLabel={label} label="Download employee training summary" build={async () => employeeSheet({name: member.name, role: member.role, owner: member.is_owner, access: ACCESS_AREAS.filter(area => access.includes(area.key)).map(area => area.label), items, results: attempts, assignments}, {restaurant: restaurantName})} />;
  const offTraining = !member.is_owner && !(training && training.live_on > localDate());
  // The person page (Gaby, Dec 28; mockup team-options, D): what they have to do, how they're doing, then settings.
  return <section className="tmd-person">
    <div className="tmd-top"><button className="btn secondary" disabled={busy} onClick={onBack}><ArrowLeft size={16} />Team</button>{count > 1 && place >= 0 && <div className="tmd-step"><button type="button" className="btn secondary" aria-label="Previous person" disabled={busy || place === 0} onClick={() => onStep(-1)}><ChevronLeft size={16} aria-hidden="true" /></button><span className="muted">{`${place + 1} of ${count}`}</span><button type="button" className="btn secondary" aria-label="Next person" disabled={busy || place === count - 1} onClick={() => onStep(1)}><ChevronRight size={16} aria-hidden="true" /></button></div>}</div>
    <div className="tmd-head"><span className="ts-av pp-av" aria-hidden="true" data-no-translate>{member.name.split(/\s+/).slice(0,2).map(part => part[0]).join("").toUpperCase()}</span><div className="min-w-0"><h2 className="text-xl font-semibold break-words">{member.name}</h2><p className="muted mt-1 text-sm">{[needsPosition ? "No position yet" : member.role, member.is_owner ? "Owner" : "", member.last_attempt_at ? `Last quiz ${teamLastActive(member.last_attempt_at).toLowerCase()}` : "No quizzes yet"].filter(Boolean).map((part, i) => <span key={part}>{i > 0 && <span aria-hidden="true"> · </span>}<span>{part}</span></span>)}</p>{email && <p className="muted mt-1 text-sm">Signs in with <span className="break-all font-semibold" style={{color: "var(--c-text)"}}>{email}</span></p>}</div><div className="tmd-wide">{summary("Summary")}</div></div>
    {!offTraining && !member.is_owner && <TrainingCard restaurantId={restaurantId} userId={member.user_id} t={training} reload={reloadTraining} busy={busy} action={action} setMessage={setMessage} />}
    {loading ? <p role="status" className="muted py-8">Loading member details…</p> : error ? <div className="panel p-5"><p role="alert">{error}</p><button className="btn secondary mt-3" onClick={() => void loadDetail()}>Try again</button></div> : <>
      <section className="panel mp-card ad-assigned pp-assigned" aria-label="Assigned study">
        <div className="mp-head"><h2>Assigned study</h2>{assignmentsLate + readingsLate > 0 && <span className="mp-tag late">{`${assignmentsLate + readingsLate} overdue`}</span>}<button type="button" className="btn" disabled={busy} onClick={() => {setAssigning("practice");window.scrollTo(0, 0);}}><Plus size={14} aria-hidden="true" />Assign study</button></div>
        {assignments.length + study.readings.length ? <p className="muted text-xs">{`${assignmentsDone + readingsDone} of ${assignments.length + study.readings.length} done`}</p> : <p className="muted text-xs">Nothing assigned yet.</p>}
        {!!(assignments.length + study.readings.length) && <ul>{assignmentRows.map(({assignment, status}) => <li key={assignment.id}><div className="ad-assigned-text"><b>{assignment.item_name}</b><small>{status.label}{assignment.due_on ? ` · due ${dueDate(assignment.due_on)}` : ""}</small>{assignment.note && <small className="ad-note">{assignment.note}</small>}</div><span className={`ad-tag ${status.tone}`}>{status.tag}</span>{status.overdue && <button type="button" className="btn secondary" disabled={busy || reminded} onClick={() => {notify("study_reminder", restaurantId, member.user_id); setReminded(true); setMessage(`Reminder sent to ${member.name}.`);}}>{reminded ? "Reminded" : "Remind"}</button>}<button type="button" className="icon-chip" title="Remove" disabled={busy} aria-label={`Remove assignment for ${assignment.item_name}`} onClick={() => void action(async () => {
          if (!supabase) throw new Error("Please reconnect to your workspace.");
          const result = await supabase.rpc("remove_assignment", {assignment_id: assignment.id});
          if (result.error) throw new Error(result.error.message);
          await loadDetail();setMessage("Assignment removed.");
        })}><X size={14} aria-hidden="true" /></button></li>)}{study.readings.map(r => {
          const late = !r.read_at && !!r.due_on && daysUntil(r.due_on) < 0;
          const label = [r.kind === "standard" ? "Standard" : "Our story", r.read_at ? `Read ${new Date(r.read_at).toLocaleDateString("en-US", {weekday: "short"})}` : "Not read yet", r.due_on ? `due ${dueDate(r.due_on)}` : ""].filter(Boolean).join(" · ");
          return <li key={r.id}><div className="ad-assigned-text"><b>{r.title}</b><small>{label}</small>{r.note && <small className="ad-note">{r.note}</small>}</div>
            <span className={`ad-tag ${r.read_at ? "passed" : late ? "practice" : "new"}`}>{r.read_at ? "Done" : late ? "Overdue" : "To do"}</span>
            {late && <button type="button" className="btn secondary" disabled={busy || reminded} onClick={() => {notify("study_reminder", restaurantId, member.user_id); setReminded(true); setMessage(`Reminder sent to ${member.name}.`);}}>{reminded ? "Reminded" : "Remind"}</button>}
            <button type="button" className="icon-chip" title="Remove" disabled={busy} aria-label={`Remove assignment for ${r.title}`} onClick={() => void action(async () => {
              if (!supabase) throw new Error("Please reconnect to your workspace.");
              const result = await supabase.rpc("remove_reading", {reading_id: r.id});
              if (result.error) throw new Error(result.error.message);
              await study.reload();setMessage("Assignment removed.");
            })}><X size={14} aria-hidden="true" /></button></li>;
        })}</ul>}
      </section>
      <ProgressSummary items={items} progress={attempts} title="Menu knowledge" footer={<SectionProgress items={items} progress={attempts} assignedIds={assignedIds} busy={busy} onOpen={onOpenItem} onAssign={key => {setAssigning(key);window.scrollTo(0, 0);}} />} />
    </>}
    <section className="panel mp-card pp-settings" aria-label="Settings"><div className="mp-head"><h2>Settings</h2></div><ul className="mp-list">
      <li><button type="button" className="mp-row" aria-expanded={openPanel === "profile"} onClick={() => setOpenPanel(openPanel === "profile" ? "" : "profile")}><span className="mp-text"><b>Name &amp; role</b></span><span className="tm-meta">{needsPosition ? "Choose position" : member.role}</span><ChevronRight size={16} className="muted pp-chev" aria-hidden="true" /></button></li>
      <li><button type="button" className="mp-row" aria-expanded={openPanel === "access"} onClick={() => setOpenPanel(openPanel === "access" ? "" : "access")}><span className="mp-text"><b>What they can change</b></span><span className="tm-meta">{accessSummary(member.is_owner ? ACCESS_AREAS.map(area => area.key) : access)}</span><ChevronRight size={16} className="muted pp-chev" aria-hidden="true" /></button></li>
      {offersSidework && <li><button type="button" className="mp-row" aria-expanded={openPanel === "sidework"} onClick={() => setOpenPanel(openPanel === "sidework" ? "" : "sidework")}><span className="mp-text"><b>Gets side work</b></span><span className="tm-meta">{sidework.summary}</span><ChevronRight size={16} className="muted pp-chev" aria-hidden="true" /></button></li>}
      {offTraining && <li><button type="button" className="mp-row" aria-expanded={openPanel === "training"} onClick={() => setOpenPanel(openPanel === "training" ? "" : "training")}><span className="mp-text"><b>Training</b></span><span className="tm-meta">Not in training</span><ChevronRight size={16} className="muted pp-chev" aria-hidden="true" /></button></li>}
      <li className="tmd-narrow"><div className="mp-row"><span className="mp-text"><b>Training summary</b></span>{summary("Download")}</div></li>
    </ul></section>
    {offTraining && openPanel === "training" && <TrainingCard restaurantId={restaurantId} userId={member.user_id} t={training} reload={reloadTraining} busy={busy} action={action} setMessage={setMessage} />}
    <div hidden={openPanel !== "profile"}>
    <form className="panel my-5 p-5" onSubmit={event => {event.preventDefault();void action(async () => {
      if (!supabase) throw new Error("Please reconnect to your workspace.");
      const result = await supabase.rpc("set_member_profile", {rid: restaurantId, learner_id: member.user_id, name, member_role: role});
      if (result.error) throw new Error(result.error.message);
      // Renaming yourself here must also move the name in the header and on anything you sign.
      const me = await supabase.auth.getUser();
      if (me.data.user?.id === member.user_id) await supabase.auth.updateUser({data: {display_name: name.trim()}});
      await onReload();setMessage("Team member profile saved.");
    });}}><fieldset disabled={busy}><Field label="Name"><input id="team-member-name" maxLength={80} value={name} onChange={e => setName(e.target.value)} /></Field>
        {/* Chips, not a dropdown: a datalist filters its own suggestions against whatever is already
          typed, so somebody already called Server was only ever offered Server and Server assistant.
          The box is hidden until it is needed, because a chip already says what the title is. */}
        <fieldset className="field mt-4"><legend className="mb-2 block text-sm font-semibold">Role</legend>
          <PositionChips value={role} otherOn={typing} onPick={value => {setTyping(false);setRole(value);}} onOther={() => setTyping(true)} />
          {typing && <><input id="team-member-role" className="mt-3" maxLength={40} value={role} placeholder="Captain, maître d’, expo…" onChange={e => setRole(e.target.value)} /><p className="muted mt-2 text-xs">Whatever this restaurant calls the job.</p></>}
        </fieldset>
        {needsPosition && !role.trim() && <p className="muted mt-3 text-xs">Choose a position to save. It's what the schedule uses for their shifts.</p>}
        <button className="btn mt-4" type="submit" disabled={!role.trim()}>Save profile</button></fieldset></form>
    {/* Remove from team lives here, away from everyday buttons (Gaby, Dec 16). */}
    {!member.is_owner && <section className="team-remove-wrap">{confirmRemove ? <div className="panel p-5"><p>Remove {member.name} from the team?</p><div className="mt-4 flex flex-wrap gap-3"><button className="btn secondary" disabled={busy} onClick={() => void action(async () => {
      if (!supabase) throw new Error("Please reconnect to your workspace.");
      const result = await supabase.rpc("remove_team_member", {rid: restaurantId, learner_id: member.user_id});
      if (result.error) throw new Error(result.error.message);
      await onRemoved();setMessage(`${member.name} removed from the team. Their study history is preserved.`);
    })}>Yes, remove</button><button className="btn secondary" disabled={busy} onClick={() => setConfirmRemove(false)}>Cancel</button></div></div> : <button className="btn secondary team-remove" disabled={busy} onClick={() => setConfirmRemove(true)}>Remove from team</button>}</section>}</div>
    {offersSidework && <div hidden={openPanel !== "sidework"}><MemberSideworkPanel restaurantId={restaurantId} userId={member.user_id} name={member.name} position={member.role.trim()} value={sidework.value} missing={sidework.missing} busy={busy} action={action} setMessage={setMessage} onSaved={sidework.reload} /></div>}
    <div hidden={openPanel !== "access"}><AccessPanel restaurantId={restaurantId} member={member} current={access} myAccess={myAccess} meId={meId} busy={busy} action={action} setMessage={setMessage} onSaved={onReload} /></div>
  </section>;
}

// "Osaka - Miami" → "OM": the first letter of the first two words, for the restaurant picker.
const initialsOf = (name: string) => name.split(/[^\p{L}\p{N}]+/u).filter(Boolean).slice(0, 2).map(w => w[0]).join("").toUpperCase();

function Workspace({
  user,
  invitation,
  clearInvite,
}: {
  user: User;
  invitation: string;
  clearInvite: () => void;
}) {
  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  // Where this tab was before a reload (lib/last-screen.ts); a fresh start has nothing kept and opens on Home.
  const [lastScreen] = useState(() => readLastScreen(user.id));
  const [selected, setSelected] = useState(() => lastScreen?.restaurant || readLastRestaurant(user.id));
  const [items, setItems] = useState<MenuItem[]>([]);
  const [archivedItems, setArchivedItems] = useState<MenuItem[]>([]);
  const [detailItem, setDetailItem] = useState<MenuItem | null>(null);
  // The card the Tutor was opened from ("Practice with the tutor"), so it starts on that card and can
  // go back to it. Opening the Tutor from the menu clears it.
  const [tutorCard, setTutorCard] = useState<MenuItem | null>(null);
  const [quizEditing, setQuizEditing] = useState(false);
  const [quizItem, setQuizItem] = useState<MenuItem | null>(null);
  const [quizProgress, setQuizProgress] = useState<ProgressRow[]>([]);
  const [progressLoading, setProgressLoading] = useState(true);
  const [progressError, setProgressError] = useState("");
  const progressSequence = useRef(0);
  const loadProgress = useCallback(async () => {
    const sequence = ++progressSequence.current;
    setProgressLoading(true);setProgressError("");
    try {if(!selected){setQuizProgress([]);return;}const {data,error}=await supabase!.rpc("get_quiz_progress",{rid:selected});if(error)throw error;if(sequence===progressSequence.current)setQuizProgress(data as ProgressRow[]);}
    catch(e){if(sequence===progressSequence.current)setProgressError(e instanceof Error?e.message:"Could not load progress");}
    finally{if(sequence===progressSequence.current)setProgressLoading(false);}
  },[selected]);
  useEffect(()=>{setQuizItem(null);setQuizProgress([]);void loadProgress();},[loadProgress]);
  const [loading, setLoading] = useState(true);
  const [itemsLoading, setItemsLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [adding, setAdding] = useState(false);
  const [cards, setCards] = useState<{ready: boolean; rows: CardFieldRow[]}>({ready: false, rows: []});
  const [editing, setEditing] = useState<MenuItem | undefined>();
  const [creating, setCreating] = useState(
    user.user_metadata?.onboarding_role === "manager" && !invitation,
  );
  const [employeeView, setEmployeeView] = useState(false);
  const [view, setView] = useState<View>(() => VIEWS.find(one => one === lastScreen?.view) ?? "home");
  // Where a card was opened from, so its back button can return there instead of
  // always landing in the library. Null is the old behaviour: back goes to the menu.
  const [cameFrom, setCameFrom] = useState<{view: View; label: string; search?: boolean} | null>(null);
  const [allergyPick, setAllergyPick] = useState<AllergyMemory>(ALLERGY_START);
  const allergyScroll = useRef(0);
  const [searchOpen, setSearchOpen] = useState(false);
  // What was typed and which dishes matched, kept so the card opened from a search can lead back to it.
  const [searchText, setSearchText] = useState("");
  const [searchMatches, setSearchMatches] = useState<MenuItem[] | null>(null);
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [contentType, setContentType] = useState<ContentType>(() => CONTENT_TYPES.find(type => type === lastScreen?.type) ?? "food");
  const [category, setCategory] = useState("All");
  const [query, setQuery] = useState("");
  const [navOpen, setNavOpen] = useState(false);
  // On a computer or tablet the side menu can be hidden, so a page like the week's schedule gets the whole width
  // (docs/mockups/menu-escondible.html). ☰ brings it back. Remembered on this device. Phones are unchanged.
  const [navHidden, setNavHidden] = useState(false);
  useEffect(() => { try { setNavHidden(localStorage.getItem("heat-nav-hidden") === "1"); } catch { /* private mode */ } }, []);
  const hideNav = (hide: boolean) => {
    setNavHidden(hide);
    try { localStorage.setItem("heat-nav-hidden", hide ? "1" : "0"); } catch { /* private mode */ }
    // Keep the keyboard where the next step is: ☰ after hiding, the Hide button after showing.
    window.requestAnimationFrame(() => (document.querySelector(hide ? ".nav-toggle" : ".nav-hide") as HTMLElement | null)?.focus());
  };
  // The side menu sits beside the page (not the phone's drawer): wide screens, except a phone turned sideways.
  const besideMenu = () => window.matchMedia("(min-width: 768px)").matches && !window.matchMedia("(orientation: landscape) and (max-height: 520px)").matches;
  // The side menu sticks to the top of the screen, so it's one screen tall. Until the header and the
  // demo banner have scrolled away it starts lower down, so it gives up exactly that much height and
  // its last links stay on screen instead of hanging below the bottom edge.
  const sideNav = useRef<HTMLElement | null>(null);
  const fitSideNav = useRef<() => void>(() => {});
  // The menu only exists once the workspace has loaded, so it fits itself the moment it appears too.
  const attachSideNav = useCallback((node: HTMLElement | null) => {sideNav.current = node; if (node) fitSideNav.current();}, []);
  useEffect(() => {
    let frame = 0;
    const fit = fitSideNav.current = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const nav = sideNav.current;
        if (!nav) return;
        if (!window.matchMedia("(min-width: 768px)").matches) { nav.style.height = ""; return; }
        nav.style.height = `${window.innerHeight - Math.max(0, nav.getBoundingClientRect().top)}px`;
      });
    };
    fit();
    window.addEventListener("scroll", fit, {passive: true});
    window.addEventListener("resize", fit);
    return () => {cancelAnimationFrame(frame); window.removeEventListener("scroll", fit); window.removeEventListener("resize", fit);};
  }, []);
  const [libraryExpanded, setLibraryExpanded] = useState(false);
  // Settings in the side menu, opened by hand (it also shows open on its own pages).
  const [settingsExpanded, setSettingsExpanded] = useState(false);
  // The manager's own order of the Today tab's cards (Settings → Edit dashboard, 097).
  const {layout: todayLayout} = useTodayLayout(user.id);
  const [hideTaken, setHideTaken] = useState(false);
  const [studyType, setStudyType] = useState<ContentType>("food");
  const [shiftFlags, setShiftFlags] = useState<Record<string, ShiftBoardEntry>>({});
  const [customTerms, setCustomTerms] = useState<CustomTerm[]>([]);
  const [taxonomy, setTaxonomy] = useState<Taxonomy>({categories: [], sections: {}});
  const glossary = useMemo(() => mergeTerms(customTerms), [customTerms]);
  const libraryItems = items.filter(item => contentTypeOf(item) === contentType);
  const archivedHere = archivedItems.filter(item => contentTypeOf(item) === contentType);
  const takenIds = new Set(quizProgress.map(row => row.menu_item_id));
  const categoryItems = filterContent(items, category, query, contentType);
  const notTakenCount = categoryItems.filter(item => !takenIds.has(item.id)).length;
  const categoryOrder = namesIn(taxonomy, contentType);
  // Menu order, not database order: the restaurant's own section order. Items inside a section keep the order they came in.
  const filteredItems = (hideTaken ? categoryItems.filter(item => !takenIds.has(item.id)) : categoryItems)
    .slice().sort((a, b) => categoryOrder.indexOf(categoryOf(a)) - categoryOrder.indexOf(categoryOf(b)));
  function openCard(item: MenuItem) {
    setDetailItem(item);
    window.scrollTo(0, 0);
  }
  // Swiping between cards, one-handed. The arrows stay: this is a second way through, not a replacement.
  const swipe = useRef<{x: number; y: number; lock: "" | "swipe" | "scroll"} | null>(null);
  const cardSwipe = {
    onTouchStart: (event: TouchEvent) => {
      const touch = event.touches[0];
      // One finger, and never from the screen edge — that belongs to the browser's own back gesture.
      swipe.current = event.touches.length === 1 && touch.clientX > 25 && touch.clientX < window.innerWidth - 25
        ? {x: touch.clientX, y: touch.clientY, lock: ""}
        : null;
    },
    onTouchMove: (event: TouchEvent) => {
      const start = swipe.current;
      if (!start) return;
      if (event.touches.length > 1) {swipe.current = null; return;}
      if (start.lock) return;
      const touch = event.touches[0];
      const across = Math.abs(touch.clientX - start.x), down = Math.abs(touch.clientY - start.y);
      // Decided once, early: a gesture that begins vertical is a scroll and stays a scroll,
      // so reading the ingredients can never flick you onto the next dish.
      if (across > 10 || down > 10) start.lock = down > across ? "scroll" : "swipe";
    },
    onTouchEnd: (event: TouchEvent) => {
      const start = swipe.current;
      swipe.current = null;
      if (!start || start.lock !== "swipe" || !detailItem) return;
      const across = event.changedTouches[0].clientX - start.x;
      if (Math.abs(across) < 60) return;
      const index = detailItems.findIndex(item => item.id === detailItem.id);
      if (index < 0) return;
      // Stop at the ends rather than looping: working through a list, wrapping around is disorienting.
      const wanted = across < 0 ? detailItems[index + 1] : detailItems[index - 1];
      if (wanted) openCard(wanted);
    },
  };

  const counts = namesIn(taxonomy, contentType).map(name => ({name, count: libraryItems.filter(i => categoryOf(i) === name).length}));
  function navigate(next: View, nextCategory = "All", nextType: ContentType = "food") {
    window.scrollTo(0, 0);
    if (next === "team" && view === "team") setTeamReset(count => count + 1);
    if (next !== "allergy" || view !== "allergy") setAllergyPick(ALLERGY_START);
    setDetailItem(null);setView(next); setContentType(nextType); setCategory(nextCategory); setQuery(""); setCameFrom(null);
    setQuizItem(null); setAdding(false); setEditing(undefined); setCreating(false); setNavOpen(false); setViewingMember(null);
    setError(""); setMessage(""); setScheduleTab(null); setReportsTab(null); setPreshiftEdit(false); setTutorCard(null); setOpenPage(null); setChatStart(""); setBinderTerm("");
  }
  // Going in or out of "Preview as a server" starts at Home: a server has no Dashboard or Team, so staying on
  // one of those left the screen empty.
  function previewAsServer(on: boolean) { navigate("home"); setEmployeeView(on); }
  // The Binder (app/binder.tsx): Our story, Standards and the Glossary behind one menu entry. Each part keeps
  // its own view, so links from readings and notifications still land in the right place.
  const [wordsSide, setWordsSide] = useState<"words" | "guides">(lastScreen?.side === "guides" ? "guides" : "words");
  const [binderTerm, setBinderTerm] = useState("");
  function openBinder(open: BinderOpen) {
    navigate(open.part === "home" ? "binder" : open.part === "guides" ? "words" : open.part);
    if (open.part === "words" || open.part === "guides") { setWordsSide(open.part); setBinderTerm(open.term ?? ""); }
    if (open.id) setOpenPage({kind: open.part === "standards" ? "standard" : "story", id: open.id});
  }
  const inBinder = view === "binder" || view === "words" || view === "standards" || view === "story";
  // A standard or story topic straight open, from an assigned reading (087).
  const [openPage, setOpenPage] = useState<{kind: PageKind; id: string} | null>(null);
  // The conversation a chat notification is about, opened straight.
  const [chatStart, setChatStart] = useState("");
  // From "New messages" on Home: Chat, straight into that conversation when one was tapped.
  const openChat = (channel?: string) => { navigate("chat"); if (channel) setChatStart(channel); };
  // How many people are on the team, shown in the "Your team" chip.
  const [teamCount, setTeamCount] = useState(0);
  function openReading(kind: PageKind, id: string) { navigate(kind === "standard" ? "standards" : "story"); setOpenPage({kind, id}); }
  // Schedule straight on one of its tabs, from a chip on Home.
  const [scheduleTab, setScheduleTab] = useState<ScheduleTab | null>(null);
  function openSchedule(tab: ScheduleTab) { navigate("schedule"); setScheduleTab(tab); }
  // Pre-shift straight in edit mode, from the pencil on Today: the posted board is already filled in.
  const [preshiftEdit, setPreshiftEdit] = useState(false);
  // Shift reports straight on Past reports, from the Service part of the dashboard.
  const [reportsTab, setReportsTab] = useState<"past" | null>(null);
  function openPastReports() { navigate("reports"); setReportsTab("past"); }
  // The manager's Today, the first part of the Dashboard: what the day needs, in the order a manager asks.
  // Buttons and their dots, anything waiting (nothing shows when nothing waits), the posted pre-shift,
  // who is working, then the two doors out. Everything else that used to crowd Home waits underneath.
  function renderBinder() {
    if (!restaurant) return null;
    const part: BinderPart = view === "binder" ? "home" : view === "words" ? wordsSide : view as BinderPart;
    const rid = restaurant.id;
    return <section className="binder mx-auto max-w-3xl">
      <BinderBar restaurantName={restaurant.name} part={part} counts={binderCounts} onPart={next => openBinder({part: next})}
        info="Everything about how this restaurant works, in one place: our story, our standards and the words we use. Search it all from here." />
      {part === "home" ? <BinderHome key={rid} restaurantId={rid} terms={customTerms} onOpen={openBinder} />
        : part === "story" ? <Story key={`${rid}-${openPage?.id ?? ""}`} embedded openId={openPage?.kind === "story" ? openPage.id : ""} restaurantId={rid} restaurantName={restaurant.name} canEdit={can("words")} />
        : part === "standards" ? <Standards key={`${rid}-${openPage?.id ?? ""}`} embedded openId={openPage?.kind === "standard" ? openPage.id : ""} restaurantId={rid} canEdit={can("standards")} restaurantName={restaurant.name} />
        : <WordsManager key={`${rid}-${part}-${binderTerm}`} embedded side={part} openTerm={binderTerm} restaurantId={rid} restaurantName={restaurant.name} custom={customTerms} onChanged={loadGlossary} canEdit={can("words")} />}
    </section>;
  }
  // The + Notice button's place, beside the restaurant's name on the dashboard (null until it's on the screen).
  const [noticeSlot, setNoticeSlot] = useState<HTMLElement | null>(null);
  function renderToday() {
    if (!restaurant) return null;
    const rid = restaurant.id;
    const canSchedule = can("team") || can("schedule_foh") || can("schedule_boh");
    const canReports = can("preshift") || can("team");
    // Tonight first (Gaby, Dec 28; mockups/dashboard-tonight.html): what needs you, tonight, last night, then your
    // own shift and the rest of the day under one fold. The data comes from TodayData, around the whole dashboard.
    const cards: Record<TodayCardKey, ReactNode> = {
      messages: <NewMessages key={`messages-${rid}`} restaurantId={rid} userId={user.id} onOpen={openChat} />,
      tonight: <TonightCard />,
      night: canReports ? <LastNightCard onOpen={openPastReports} /> : null,
      week: <MyWeek key={`week-${rid}`} restaurantId={rid} userId={user.id} onOpen={() => openSchedule("mine")} />,
      more: <details className="dash-fold">
        <summary><span><b>More about today</b><small>Timeline · team</small></span><ChevronDown size={16} aria-hidden="true" /></summary>
        <div className="today-col mt-4">
          <TodayPlan key={`plan-${rid}`} restaurantId={rid} items={items} onOpenSchedule={() => openSchedule("week")} />
          {can("preshift") && <PostedPreShiftCard key={`posted-${rid}`} restaurantId={rid} items={items} restaurantName={restaurant.name} />}
          {can("team") && !itemsLoading && <RecentCompletions key={`recent-${rid}`} restaurantId={rid} onOpenMember={id => {setTeamOpenId(id);navigate("team");}} />}
        </div>
      </details>,
    };
    // Notices and Needs you (urgent reports) stay on top; the rest follow the manager's own order (Settings →
    // Edit dashboard, Gaby Dec 19). On a computer Tonight has the right column to itself; on a phone the two
    // columns become one and each card's place in the order decides.
    const order = shownCards(todayLayout);
    const place = (key: TodayCardKey) => <div key={key} className="dt-place" style={{order: order.indexOf(key) + 1}}>{cards[key]}</div>;
    return <div className="today">
      <TeamNotices key={`notices-${rid}`} restaurantId={rid} userId={user.id} canPost={canPostNotices} setMessage={setMessage} buttonSlot={noticeSlot} />
      <div className={`dt-cols${order.includes("tonight") ? "" : " one"}`}>
        <div className="dt-col">
          <div className="dt-place"><NeedsYou onOpen={openNeed} /></div>
          {order.filter(key => key !== "tonight").map(place)}
        </div>
        {order.includes("tonight") && <div className="dt-col">{place("tonight")}</div>}
      </div>
      {itemsLoading ? <p role="status" className="muted py-10">Loading your library…</p> : <>
        {!can("preshift") && <>
          <h2 className="text-xl font-semibold">Explore your menu</h2>
          <div className="grid grid-cols-2 gap-2 xl:grid-cols-3">{counts.filter(c => c.count > 0).map(c => <button key={c.name} className="panel category-card flex items-center gap-2 p-3 text-left" onClick={() => navigate("library", c.name, contentType)}><span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{c.name}</span><span className="muted mt-1 block text-xs">{c.count} {c.count === 1 ? wordsIn(taxonomy, contentType).item_one : wordsIn(taxonomy, contentType).item_many}</span></span><ArrowRight size={15} className="muted shrink-0" /></button>)}</div></>}
        {!items.length && <p className="panel muted p-6">{can("library") ? "Add your first dish to start building the library." : "Your manager hasn’t added content yet."}</p>}
        {can("library") && <div id="retake-requests"><RetakeRequests restaurantId={rid} /></div>}
        {/* A new restaurant's steps to get going: at the bottom now, gone once done or hidden. */}
        {(isOwner || can("team")) && !employeeView && <GettingStarted key={`start-${rid}`} restaurantId={rid} menuCount={items.length}
          onGo={place => place === "library" ? navigate("library", "All", "food") : navigate(place)} />}
        {isManager && <AccountName user={user} />}
      </>}
    </div>;
  }
  function openNeed(target: NeedTarget) {
    if (target === "urgent" || target === "order") openPastReports();
    else if (target === "preshift") navigate("preshift");
    else if (target === "sidework") navigate("checklists");
    else if (target === "events") navigate("events");
    else if (target === "write_report" || target === "missed_report") navigate("reports");
    else if (target === "missed_reports") openPastReports();
    else if (target === "schedule") openSchedule("week");
    else if (target === "assign_study") { setDashJump("training"); window.scrollTo(0, 0); }
    else openAttention(target);
  }
  function openAttention(target: AttentionTarget) {
    if (target === "shift_changes" || target === "released") openSchedule("requests");
    else if (target === "time_off") openSchedule("timeoff");
    else if (target === "positions") { setTeamTab("team"); navigate("team"); }
    else if (target === "urgent") navigate("reports");
    else document.getElementById("retake-requests")?.scrollIntoView({behavior: "smooth", block: "start"});
  }
  const [inviteLink, setInviteLink] = useState("");
  // Team has two tabs: the people, and inviting (by email or a shared link).
  // Team opens on the people (Gaby, Dec 16); Invite is the second chip, for when someone new joins.
  const [teamTab, setTeamTab] = useState<"team" | "invite">("team");
  // A Needs you item can switch the dashboard to one of its tabs (Assign study opens Training).
  const [dashJump, setDashJump] = useState<"training" | null>(null);
  // The plain link stays at hand while the manager tries the position links (042).
  const [generalInvite, setGeneralInvite] = useState("");
  const [inviteRole, setInviteRole] = useState("");
  const [viewingMember, setViewingMember] = useState<string | null>(null);
  const [teamOpenId, setTeamOpenId] = useState<string | null>(null);
  // Tapping Team while already on Team starts the screen over, so an opened person closes and the roster comes back.
  const [teamReset, setTeamReset] = useState(0);
  const fetchSequence = useRef(0);
  const restaurant = restaurants.find((r) => r.id === selected);
  const binderCounts = useBinderCounts(restaurant?.id ?? "", customTerms);
  // A tapped notification opens what it's about (notification-link.ts). It waits until the restaurant is
  // loaded, switching to the notification's restaurant first when it's another of yours.
  const [pendingLink, setPendingLink] = useState<NotificationLink | null>(null);
  useNotificationLinks(setPendingLink);
  useEffect(() => {
    const link = pendingLink;
    if (!link || !restaurant) return;
    if (link.restaurant && link.restaurant !== restaurant.id && restaurants.some(r => r.id === link.restaurant)) { setSelected(link.restaurant); return; }
    setPendingLink(null);
    const rid = restaurant.id;
    switch (link.open) {
      case "chat_message": navigate("chat"); if (link.chat) setChatStart(link.chat); break;
      case "study_assigned": void openNewStudy(rid); break;
      case "study_reminder": case "dish_review": navigate("progress"); break;
      case "schedule_published": case "schedule_side_changed": case "shift_released": case "shift_offered":
      case "shift_change_declined": case "shift_change_decided":
      case "shift_removed": case "open_shift_posted": case "open_shift_decided": openSchedule("mine"); break;
      case "shift_change_pending": case "open_shift_wanted": openSchedule("requests"); break;
      case "time_off_requested": openSchedule("timeoff"); break;
      case "time_off_decided": openSchedule("mytimeoff"); break;
      case "preshift_posted": navigate("preshift"); break;
      case "urgent_report": openPastReports(); break;
      case "sidework_posted": case "sidework_during": case "sidework_approve": navigate("checklists"); break;
      default: navigate("home");
    }
  // navigate and the openers are plain functions remade each render; the link is what matters here.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingLink, restaurant, restaurants]);
  // "Your manager assigned you study": one new dish or page opens straight; several open the list.
  async function openNewStudy(rid: string) {
    const [dishes, pages] = await Promise.all([supabase!.rpc("my_assignments", {rid}), supabase!.rpc("my_readings", {rid})]);
    const all = [
      ...((dishes.data ?? []) as {menu_item_id: string; created_at: string}[]).map(row => ({dish: row.menu_item_id, page: null as null | {kind: PageKind; id: string}, at: Date.parse(row.created_at)})),
      ...((pages.data ?? []) as {kind: PageKind; ref_id: string; created_at: string; read_at: string | null}[]).filter(row => !row.read_at).map(row => ({dish: "", page: {kind: row.kind, id: row.ref_id}, at: Date.parse(row.created_at)})),
    ];
    const newest = Math.max(0, ...all.map(row => row.at));
    const batch = all.filter(row => newest - row.at < 120000);
    const dish = batch.length === 1 && batch[0].dish ? items.find(item => item.id === batch[0].dish) : undefined;
    if (dish) { navigate("progress"); setCameFrom({view: "progress", label: "My progress"}); openCard(dish); }
    else if (batch.length === 1 && batch[0].page) openReading(batch[0].page.kind, batch[0].page.id);
    else navigate("progress");
  }
  // The brand's owner runs every one of its locations, as the database already allows.
  const brand = organizations.find(o => o.id === restaurant?.organization_id);
  const ownsBrand = !!brand && brand.owner_id === user.id;
  const isOwner = restaurant?.owner_id === user.id || ownsBrand;
  const [dashboardScope, setDashboardScope] = useState<"location" | "brand">("location");
  // The guided tour: once for every new account, then on request from "Take the tour".
  const [touring, setTouring] = useState(false);
  // Team chat (064): unread count for the header icon; the open chat keeps it current while it's on screen.
  const polledUnread = useChatUnread(restaurant?.id, view === "chat");
  const [liveUnread, setLiveUnread] = useState<number | null>(null);
  const chatUnread = view === "chat" && liveUnread !== null ? liveUnread : polledUnread;
  // The language chosen on another device comes along with the account.
  useEffect(() => {
    const saved = user.user_metadata?.heat_lang;
    if ((saved === "es" || saved === "en") && saved !== currentLang()) setLang(saved, false);
  }, [user]);
  // Access is per person, not a rank: holding an area means "can change things here".
  // The owner holds every area and has no stored access to take away.
  const [access, setAccess] = useState<string[]>([]);
  // The restaurant whose access has arrived, so "no access" isn't mistaken for "not loaded yet".
  const [accessFor, setAccessFor] = useState("");
  // Important notices (092): the owner or anyone with a manager access, the same people who send chat notices.
  const canPostNotices = !employeeView && (isOwner || access.length > 0);
  useEffect(() => {
    if (!supabase || !restaurant || isOwner) {setAccess([]); return;}
    let live = true;
    void supabase.rpc("my_access", {rid: restaurant.id}).then(({data}) => {
      if (!live) return;
      setAccess(Array.isArray(data) ? (data as string[]) : []);
      setAccessFor(restaurant.id);
    });
    return () => {live = false;};
  }, [restaurant?.id, isOwner]);
  // Once per tour (team, manager, sandbox), and only when this person's access is known, so a manager gets theirs.
  const tour = tourKind(isOwner || access.length > 0, restaurant?.name ?? "");
  const tourOffered = useRef("");
  useEffect(() => {
    if (loading || creating || !restaurant || (!isOwner && accessFor !== restaurant.id)) return;
    if (tourOffered.current === tour || tourSeen(user, tour)) return;
    tourOffered.current = tour;
    setTouring(true);
  }, [loading, creating, restaurant, isOwner, accessFor, tour, user]);
  // After a reload: keep the screen only if this is still the same restaurant and this person may still open it.
  const screenChecked = useRef(!lastScreen);
  useEffect(() => {
    if (screenChecked.current || !restaurant) return;
    const sameRestaurant = restaurant.id === lastScreen?.restaurant;
    if (sameRestaurant && !isOwner && accessFor !== restaurant.id) return;
    screenChecked.current = true;
    if (!sameRestaurant || !mayOpen(lastScreen.view, isOwner, access)) setView(now => (now === lastScreen?.view ? "home" : now));
  }, [restaurant?.id, isOwner, access, accessFor, lastScreen]);
  useEffect(() => {
    if (!restaurant) return;
    saveLastScreen({user: user.id, restaurant: restaurant.id, view, type: contentType, side: wordsSide});
    saveLastRestaurant(user.id, restaurant.id);
  }, [user.id, restaurant?.id, view, contentType, wordsSide]);
  // The manager home, its eyebrow and the employee-view preview belong to whoever runs the
  // content library. Somebody who only holds Pre-shift is a server with one extra tab, and
  // should still land on the employee home. manages ignores the employee-view toggle, so that
  // toggle can always switch itself back off.
  const manages = isOwner || access.includes("library");
  const isManager = manages && !employeeView;
  // The small line above each screen's title names its group in the side menu, so people know where they are.
  const teamNav = isManager || ((isOwner || access.length > 0) && !employeeView);
  const pageGroup = ({home: "Today", dashboard: "Today", preshift: "Today", checklists: "Today", events: "Today", chat: "Today", reports: "Today",
    schedule: teamNav ? "Team" : "Today", team: "Team", assistant: "Team", files: teamNav ? "Team" : "Menu & training",
    allergy: "Menu & training", binder: "Menu & training", words: "Menu & training", standards: "Menu & training", story: "Menu & training",
    library: "Menu & training", tostudy: "Menu & training", review: "Menu & training", tutor: "Menu & training", progress: "Menu & training", "library-settings": "Menu & training",
  } as Partial<Record<View, string>>)[view] ?? "";
  const can = (area: string) => !employeeView && (isOwner || access.includes(area));
  const learnerName = String(user.user_metadata?.display_name || user.user_metadata?.full_name || "Team member");
  // Weakest first, then menu order: the dish someone is actually lost on comes to the top.
  const reviewItems = items.filter(item => {const score=quizProgress.find(p=>p.menu_item_id===item.id);return score && (score.needs_review || score.correct/score.total<0.8);})
    .sort((a, b) => {
      const rate = (item: MenuItem) => {const row = quizProgress.find(p => p.menu_item_id === item.id); return row ? row.correct / row.total : 1;};
      return rate(a) - rate(b);
    });
  const detailItems = cameFrom?.search && searchMatches
    ? searchMatches
    : view === "review"
    ? reviewItems.filter(item => contentTypeOf(item) === contentTypeOf(detailItem ?? item))
    : view === "tostudy"
      ? items.filter(item => !takenIds.has(item.id) && contentTypeOf(item) === studyType)
      : filteredItems;
  const loadRestaurants = useCallback(async () => {
    if (!supabase) return;
    const result = await supabase
      .from("restaurants")
      // "*" rather than a column list, so the trial and demo columns are read when present without breaking a database that predates them.
      .select("*")
      .order("created_at");
    if (result.error) throw result.error;
    const list = result.data as Restaurant[];
    // The brands these restaurants belong to. Before migration 035 there are none, and nothing else changes.
    const brands = await supabase.from("organizations").select("id,name,owner_id");
    setOrganizations(brands.error ? [] : (brands.data as Organization[]));
    setRestaurants(list);
    if (list.length) setCreating(false);
    setSelected((current) =>
      list.some((r) => r.id === current) ? current : (list[0]?.id ?? ""),
    );
  }, []);
  useEffect(() => {
    loadRestaurants()
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [loadRestaurants]);
  const loadItems = useCallback(async () => {
    const sequence = ++fetchSequence.current;
    if (!supabase || !selected) {
      setItems([]); setArchivedItems([]);
      return;
    }
    setItemsLoading(true);
    setItems([]);
    try {
      const result = await supabase
        .from("menu_items")
        .select("*")
        .eq("restaurant_id", selected)
        .order("created_at", { ascending: false });
      if (result.error) throw result.error;
      const records = result.data as MenuItem[];
      const links = await photoLinks(records.map((i) => i.photo_path).filter((p): p is string => !!p));
      if (sequence === fetchSequence.current) {
        const all = records.map((item) => ({
          ...item,
          photo_url: item.photo_path ? links[item.photo_path] : undefined,
        }));
        // Archived dishes (080) only reach people who edit the library; they live under Archived, off the menu.
        setItems(all.filter(item => !item.archived_at));
        setArchivedItems(all.filter(item => !!item.archived_at));
      }
    } finally {
      if (sequence === fetchSequence.current) setItemsLoading(false);
    }
  }, [selected]);
  // The 86 board is a nice-to-have on these screens: if it fails, the menu still loads.
  const loadShiftBoard = useCallback(async () => {
    if (!supabase || !selected) return;
    const result = await supabase.rpc("get_preshift_board", {rid: selected});
    if (result.error) return;
    const data = result.data as ShiftBoardResponse;
    const board = data?.board && data.board.service_date === data.service_date ? data.board : null;
    setShiftFlags(Object.fromEntries((board?.entries ?? []).map(entry => [entry.menu_item_id, entry])));
  }, [selected]);
  // The manager's own words. If they can't load, cards fall back to the built-in list.
  const loadGlossary = useCallback(async () => {
    if (!supabase || !selected) return;
    const result = await supabase.from("glossary_terms").select("id, term, say, means, note, also, hidden, story, photo_path").eq("restaurant_id", selected);
    if (!result.error) setCustomTerms((result.data ?? []) as CustomTerm[]);
  }, [selected]);
  useEffect(() => { setCustomTerms([]); void loadGlossary(); }, [loadGlossary]);
  // The restaurant's own section and category names. If they can't load, a neutral starter list is used.
  const loadTaxonomy = useCallback(async () => {
    if (!supabase || !selected) return;
    const [categories, sections] = await Promise.all([
      supabase.from("menu_categories").select("content_type, name, sort_order, archived").eq("restaurant_id", selected),
      supabase.from("menu_sections").select("content_type, name, heading, about, item_one, item_many").eq("restaurant_id", selected),
    ]);
    if (categories.error || sections.error) return;
    const words: Partial<Record<ContentType, SectionWords>> = {};
    for (const row of (sections.data ?? []) as (SectionWords & {content_type: ContentType})[]) words[row.content_type] = row;
    setTaxonomy({categories: (categories.data ?? []) as MenuCategoryRow[], sections: words});
  }, [selected]);
  useEffect(() => { setTaxonomy({categories: [], sections: {}}); void loadTaxonomy(); }, [loadTaxonomy]);
  // The restaurant's own card-field settings. Until the card_fields table exists the form simply shows
  // the fields the app ships with, exactly as before.
  const loadCardFields = useCallback(async () => {
    if (!supabase || !selected) return;
    const result = await supabase.from("card_fields").select("content_type, field_key, custom, label, kind, hidden, on_card, show_team, sort_order").eq("restaurant_id", selected);
    setCards(result.error ? {ready: false, rows: []} : {ready: true, rows: (result.data ?? []) as CardFieldRow[]});
  }, [selected]);
  useEffect(() => { setCards({ready: false, rows: []}); void loadCardFields(); }, [loadCardFields]);
  useEffect(() => {
    void loadShiftBoard();
    loadItems().catch((e) => setError(e.message));
    const timer = setInterval(
      () => {
        void loadShiftBoard();
        loadItems().catch((e) => setError(e.message));
      },
      50 * 60 * 1000,
    );
    return () => {
      clearInterval(timer);
      fetchSequence.current++;
    };
  }, [loadItems]);
  async function action(work: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await work();
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Something went wrong. Please try again.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function joinRestaurant(value: string) {
    await action(async () => {
      let token = value.trim();
      if (token.includes("://")) {
        try {
          token = new URL(token).searchParams.get("invite") ?? "";
        } catch {
          throw new Error("Paste the complete invite link from your manager.");
        }
      }
      if (
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
          token,
        )
      ) {
        throw new Error("Paste the complete invite link from your manager.");
      }
      const result = await supabase!.rpc("join_restaurant", {
        invite_token: token,
      });
      if (result.error) throw result.error;
      await loadRestaurants();
      setSelected(result.data);
      setCreating(false);
      clearInvite();
      setMessage("You joined the restaurant. Your menu is ready below.");
    });
  }
  async function createRestaurant(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const name = String(form.get("restaurant")).trim();
    const code = String(form.get("access-code") ?? "").trim();
    if (!name) return setError("Enter a restaurant name.");
    await action(async () => {
      // The code is checked in the database, not here: it decides whether the restaurant is created at all.
      // No code means a free trial, which the database also limits: one per account, 14 days.
      const result = code
        ? await supabase!.rpc("create_restaurant_with_code", {access_code: code, restaurant_name: name})
        : await supabase!.rpc("start_trial_restaurant", {restaurant_name: name});
      if (result.error) throw new Error(result.error.message);
      if (!result.data) throw new Error("That access code doesn't work: it's wrong, used or expired. Check it with the person who gave it to you.");
      // Give the new restaurant its own libraries and a starter set of sections to edit.
      await setUpLibraries(result.data as string);
      await loadRestaurants();
      setSelected(result.data as string);
      setCreating(false);
      setMessage("Restaurant created. Add your first menu item.");
    });
  }
  return (
    <GlossaryContext.Provider value={glossary}>
    <TaxonomyContext.Provider value={taxonomy}>
    <CardRowsContext.Provider value={cards.rows}>
    <div className={`min-h-screen${navHidden ? " nav-hidden" : ""}`}>
      <header className="app-header border-b border-line bg-surface">
        <div className="mx-auto flex max-w-[1920px] items-center justify-between gap-3 px-4 py-3 md:px-9">
          <div className="flex min-w-0 items-center gap-3">
            <button className="nav-toggle rounded-lg p-2 hover:bg-raised md:hidden" aria-label="Toggle navigation" aria-expanded={navHidden ? false : navOpen} aria-controls="workspace-navigation" onClick={event => {if (navHidden && besideMenu()) { hideNav(false); return; } const header = event.currentTarget.closest("header"); if (header) document.documentElement.style.setProperty("--header-h", `${Math.round(header.getBoundingClientRect().bottom)}px`); setNavOpen(!navOpen);}}><Menu size={22} /></button>
            {restaurant && !isManager ? <div className="flex min-w-0 items-center gap-3"><button type="button" className="header-home" aria-label="Go to Home" onClick={() => navigate("home")}><HeatIcon /></button><div className="header-who"><p className="text-sm font-semibold" data-no-translate>{learnerName}</p><p className="muted text-xs" data-no-translate>{restaurant.name}</p></div></div> : <button type="button" className="header-home" aria-label="Go to Home" onClick={() => navigate("home")}><Brand /></button>}
          </div>
          <div className="app-header-actions flex items-center gap-2">
            <span className="muted hidden max-w-56 truncate text-sm md:inline">
              {user.email}
            </span>
            {restaurant && !user.is_anonymous && <button
              type="button"
              aria-label={chatUnread ? `Team chat, ${chatUnread} unread` : "Team chat"}
              title="Team chat"
              className={`header-chat rounded-lg p-3 hover:bg-raised${view === "chat" ? " active" : ""}`}
              onClick={() => navigate("chat")}
            >
              <MessageCircle size={20} />
              {chatUnread > 0 && <span className="header-chat-count" aria-hidden="true">{chatUnread > 99 ? "99+" : chatUnread}</span>}
            </button>}
            <button
              type="button"
              aria-label="Allergy check"
              title="Allergy check"
              className="rounded-lg p-3 hover:bg-raised"
              onClick={() => navigate("allergy")}
            >
              <ShieldCheck size={20} />
            </button>
            <button
              type="button"
              aria-label="Search the menu"
              title="Search the menu"
              className="rounded-lg p-3 hover:bg-raised"
              onClick={() => { setSearchText(""); setSearchOpen(true); }}
            >
              <Search size={20} />
            </button>
            <button
              aria-label="Sign out"
              title="Sign out"
              className="rounded-lg p-3 hover:bg-raised"
              disabled={busy}
              onClick={() => setConfirmSignOut(true)}
            >
              <LogOut size={20} />
            </button>
          </div>
        </div>
      </header>
      {confirmSignOut && (
        <div
          className="confirm-scrim"
          onClick={() => setConfirmSignOut(false)}
          onKeyDown={event => { if (event.key === "Escape") setConfirmSignOut(false); }}
        >
          <div
            className="confirm-card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="sign-out-title"
            onClick={event => event.stopPropagation()}
          >
            <h2 id="sign-out-title">Sign out of HEAT?</h2>
            <p className="muted">You will need your email and password to sign back in.</p>
            <div className="confirm-actions">
              <button type="button" className="btn" autoFocus onClick={() => setConfirmSignOut(false)}>
                Stay signed in
              </button>
              <button
                type="button"
                className="btn secondary"
                disabled={busy}
                onClick={() => {
                  setConfirmSignOut(false);
                  action(async () => {
                    forgetPhotoLinks();
                    const result = await supabase!.auth.signOut();
                    if (result.error) throw result.error;
                  });
                }}
              >
                Sign out
              </button>
            </div>
          </div>
        </div>
      )}
      {searchOpen && (
        <MenuSearch
          items={items}
          initialText={searchText}
          onClose={() => setSearchOpen(false)}
          onPick={(item, matches, text) => {
            setSearchOpen(false);
            navigate("library", "All", contentTypeOf(item));
            setSearchText(text);
            setSearchMatches(matches);
            setCameFrom({view: "library", label: "Search", search: true});
            openCard(item);
          }}
        />
      )}
      {/* A mode you can forget is a mode that bites. While the preview is on it says so across
        the top, and the way out is the bar itself. */}
      {/* Each person's tour holds only the screens they can open. */}
      {touring && restaurant && <Tour
        key={employeeView ? "preview" : tour}
        user={user}
        kind={employeeView ? tourKind(false, restaurant.name) : tour}
        steps={tourSteps({
          access: employeeView ? [] : isOwner ? ACCESS_AREAS.map(area => area.key) : access,
          demo: !!user.is_anonymous,
          restaurantName: restaurant.name,
        })}
        onGo={next => navigate(next)}
        onClose={() => setTouring(false)}
        onFinishLink={async href => {if (user.is_anonymous) await supabase?.auth.signOut(); window.location.href = href;}}
      />}
      {employeeView && <button type="button" className="preview-bar" onClick={() => previewAsServer(false)}>
        <BookOpen size={15} aria-hidden="true" />
        <span>Previewing as a server</span>
        <span className="preview-bar-exit">Back to your view</span>
      </button>}
      {/* A demo visitor is an anonymous account inside the shared demo kitchen. Saying so keeps them from
        mistaking it for their own restaurant, and the way to their own one is right there. */}
      {user.is_anonymous ? <div className="preview-bar" role="note">
        <span>Demo kitchen · Your own copy for 7 days</span>
        <a className="preview-bar-exit" href="/trial" onClick={async event => {event.preventDefault(); await supabase?.auth.signOut(); window.location.href = "/trial";}}>Start your own free trial</a>
      </div> : isOwner && restaurant?.trial_ends_at && <div className="preview-bar" role="note">
        <span>{trialLabel(restaurant.trial_ends_at)}</span>
      </div>}
      <div className="workspace-shell mx-auto grid max-w-[1920px] md:grid-cols-[225px_1fr]">
        <aside id="workspace-navigation" ref={attachSideNav} className={`mobile-drawer ${navOpen ? "block" : "hidden"} border-b border-line bg-surface p-5 md:sticky md:top-0 md:block md:h-screen md:self-start md:overflow-y-auto md:border-r md:border-b-0 md:p-6`}>
          <div className="nav-top mb-3"><p className="eyebrow muted">Workspace</p>
            <button type="button" className="btn secondary nav-hide" aria-label="Hide the menu" onClick={() => hideNav(true)}><ChevronsLeft size={14} aria-hidden="true" />Hide</button></div>
          {restaurants.length > 0 && (
            <>
              <label htmlFor="restaurant-select" className="sr-only">
                Restaurant
              </label>
              {/* The restaurant picker, in the app's look: initials, name, a small arrow (menu polish, Dec 2026). */}
              <div className="ws-pick">
                <span className="ws-pick-badge" aria-hidden="true" data-no-translate>{initialsOf(restaurants.find(r => r.id === selected)?.name ?? "")}</span>
                <select
                  id="restaurant-select"
                  value={selected}
                  onChange={(e) => {
                    setDetailItem(null);setSelected(e.target.value);
                    setCategory("All"); setQuery(""); setView("home"); setNavOpen(false);
                    setAdding(false);
                    setEditing(undefined);
                    setEmployeeView(false);
                    setInviteLink("");setGeneralInvite("");setInviteRole("");
                    setError("");
                    setMessage("");
                  }}
                >
                  {/* Locations of a brand sit together under its name; restaurants on their own come first. */}
                  {restaurants.filter(r => !organizations.some(o => o.id === r.organization_id)).map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                  {organizations.map(o => {
                    const inBrand = restaurants.filter(r => r.organization_id === o.id);
                    return inBrand.length ? <optgroup key={o.id} label={o.name}>
                      {inBrand.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
                    </optgroup> : null;
                  })}
                </select>
                <ChevronDown size={14} className="ws-pick-arrow" aria-hidden="true" />
              </div>
            </>
          )}
          {/* The menu in three groups, in the order of a working day: what's on today, the team, then the menu and
            training. A team member gets today's things first (Home, side work, their schedule). */}
          <nav aria-label="Main navigation" className="nav-groups space-y-2" data-tour="nav">
            <p className="nav-group">Today</p>
            {!isManager && <button className={`nav-item ${view === "home" && !adding && !editing && !creating ? "active" : ""}`} aria-current={view === "home" && !adding && !editing && !creating ? "page" : undefined} onClick={() => navigate("home")}><HomeIcon size={19} />Home</button>}
            {isManager && <button className={`nav-item ${(view === "dashboard" || view === "home") && !adding && !editing && !creating ? "active" : ""}`} aria-current={(view === "dashboard" || view === "home") && !adding && !editing && !creating ? "page" : undefined} onClick={() => navigate("dashboard")}><LayoutDashboard size={19} />Dashboard</button>}
            {can("preshift") && <button className={`nav-item ${view === "preshift" && !adding && !editing && !creating ? "active" : ""}`} aria-current={view === "preshift" && !adding && !editing && !creating ? "page" : undefined} onClick={() => navigate("preshift")}><ClipboardList size={19} />Pre-shift</button>}
            <button className={`nav-item ${view === "checklists" && !adding && !editing && !creating ? "active" : ""}`} aria-current={view === "checklists" && !adding && !editing && !creating ? "page" : undefined} onClick={() => navigate("checklists")}><ListChecks size={19} />Side work</button>
            {restaurant && !user.is_anonymous && <button className={`nav-item ${view === "events" && !adding && !editing && !creating ? "active" : ""}`} aria-current={view === "events" && !adding && !editing && !creating ? "page" : undefined} onClick={() => navigate("events")}><PartyPopper size={19} />Events</button>}
            {restaurant && !user.is_anonymous && <button className={`nav-item ${view === "chat" && !adding && !editing && !creating ? "active" : ""}`} aria-current={view === "chat" && !adding && !editing && !creating ? "page" : undefined} onClick={() => navigate("chat")}><MessageCircle size={19} />Chat{chatUnread > 0 && <span className="nav-count" aria-label={`${chatUnread} unread`}>{chatUnread > 99 ? "99+" : chatUnread}</span>}</button>}
            {(can("preshift") || can("team")) && <button data-tour="nav-reports" className={`nav-item ${view === "reports" && !adding && !editing && !creating ? "active" : ""}`} aria-current={view === "reports" && !adding && !editing && !creating ? "page" : undefined} onClick={() => navigate("reports")}><FileText size={19} />Shift report</button>}
            {!isManager && <button data-tour="nav-schedule" className={`nav-item ${view === "schedule" && !adding && !editing && !creating ? "active" : ""}`} aria-current={view === "schedule" && !adding && !editing && !creating ? "page" : undefined} onClick={() => navigate("schedule")}><CalendarDays size={19} />Schedule</button>}
            {(isManager || (isOwner || access.length > 0) && !employeeView) && <p className="nav-group">Team</p>}
            {isManager && <button data-tour="nav-schedule" className={`nav-item ${view === "schedule" && !adding && !editing && !creating ? "active" : ""}`} aria-current={view === "schedule" && !adding && !editing && !creating ? "page" : undefined} onClick={() => navigate("schedule")}><CalendarDays size={19} />Schedule</button>}
            {can("team") && <button className={`nav-item ${view === "team" && !adding && !editing && !creating ? "active" : ""}`} aria-current={view === "team" && !adding && !editing && !creating ? "page" : undefined} onClick={() => navigate("team")}><Users size={19} />Team</button>}
            {(isOwner || access.length > 0) && !employeeView && <button className={`nav-item ${view === "assistant" && !adding && !editing && !creating ? "active" : ""}`} aria-current={view === "assistant" && !adding && !editing && !creating ? "page" : undefined} onClick={() => navigate("assistant")}><Sparkles size={19} />Assistant</button>}
            {isManager && restaurant && <button className={`nav-item ${view === "files" && !adding && !editing && !creating ? "active" : ""}`} aria-current={view === "files" && !adding && !editing && !creating ? "page" : undefined} onClick={() => navigate("files")}><FolderOpen size={19} />Files</button>}
            <p className="nav-group">Menu &amp; training</p>
            <button className={`nav-item ${view === "library" || adding || editing ? "active" : ""}`} aria-expanded={libraryExpanded} aria-controls="library-options" onClick={() => setLibraryExpanded(expanded => !expanded)}><BookOpen size={19} /><span className="flex-1">Content library</span><ChevronDown size={18} className="nav-fold" aria-hidden="true" /></button>
            <div id="library-options" hidden={!libraryExpanded} className="ml-5 space-y-1 border-l border-line pl-3" aria-label="Libraries">
              <button className={`category-nav ${view === "library" && contentType === "food" ? "active" : ""}`} aria-pressed={view === "library" && contentType === "food"} onClick={() => navigate("library", "All", "food")}>Food</button>
              <button className={`category-nav ${view === "library" && contentType === "cocktails" ? "active" : ""}`} aria-pressed={view === "library" && contentType === "cocktails"} onClick={() => navigate("library", "All", "cocktails")}>Cocktails</button>
              <button className={`category-nav ${view === "library" && contentType === "wine" ? "active" : ""}`} aria-pressed={view === "library" && contentType === "wine"} onClick={() => navigate("library", "All", "wine")}>Wine &amp; Sake</button>
            </div>
            <button className={`nav-item ${view === "allergy" && !adding && !editing && !creating ? "active" : ""}`} aria-current={view === "allergy" && !adding && !editing && !creating ? "page" : undefined} onClick={() => navigate("allergy")}><ShieldAlert size={19} />Allergy</button>
            <button className={`nav-item ${inBinder && !adding && !editing && !creating ? "active" : ""}`} aria-current={inBinder && !adding && !editing && !creating ? "page" : undefined} onClick={() => openBinder({part: "home"})}><BookMarked size={19} /><span data-no-translate>{binderName()}</span></button>
            {!isManager && restaurant && !user.is_anonymous && <button className={`nav-item ${view === "files" && !adding && !editing && !creating ? "active" : ""}`} aria-current={view === "files" && !adding && !editing && !creating ? "page" : undefined} onClick={() => navigate("files")}><FolderOpen size={19} />Files</button>}
          </nav>
          {restaurant && <nav aria-label="Learning navigation" className="space-y-2"><button className={`nav-item ${view === "tutor" && !adding && !editing && !creating ? "active" : ""}`} aria-current={view === "tutor" && !adding && !editing && !creating ? "page" : undefined} onClick={() => navigate("tutor")}><GraduationCap size={19} />Tutor</button><button className={`nav-item ${view==='progress'||view==='review'?'active':''}`} onClick={()=>navigate('progress')}><BarChart3 size={19}/>My progress</button></nav>}
          {/* Settings folds like Content library (closed unless you're on one of its pages or previewing) and holds
            Library settings, Locations, Create restaurant, Preview as a server, Take the tour and notifications
            (menu polish, Dec 2026). */}
          {(() => {
            const canCreate = !user.is_anonymous && !employeeView && restaurants.some((r) => r.owner_id === user.id);
            const here = (v: string) => view === v && !adding && !editing && !creating;
            const settingsOpen = settingsExpanded || here("account") || here("library-settings") || here("dashboard-edit") || here("locations") || creating || employeeView;
            return <nav aria-label="Settings" className="mt-4 space-y-2">
              <button type="button" className={`nav-item ${here("account") || here("library-settings") || here("dashboard-edit") || here("locations") || creating || employeeView ? "active" : ""}`} aria-expanded={settingsOpen} aria-controls="settings-options" onClick={() => setSettingsExpanded(open => !open)}><Settings size={19} /><span className="flex-1">Settings</span><ChevronDown size={18} className="nav-fold" aria-hidden="true" /></button>
              <div id="settings-options" hidden={!settingsOpen} className="ml-5 space-y-1 border-l border-line pl-3">
                {can("library") && <button type="button" className={`category-nav ${here("library-settings") ? "active" : ""}`} aria-current={here("library-settings") ? "page" : undefined} onClick={() => navigate("library-settings")}>Library settings</button>}
                {/* Settings → Edit dashboard (Gaby, Dec 19): each manager orders their own Today tab. */}
                {isManager && <button type="button" className={`category-nav ${here("dashboard-edit") ? "active" : ""}`} aria-current={here("dashboard-edit") ? "page" : undefined} onClick={() => navigate("dashboard-edit")}>Edit dashboard</button>}
                {can("library") && <button type="button" className={`category-nav ${here("locations") ? "active" : ""}`} aria-current={here("locations") ? "page" : undefined} onClick={() => navigate("locations")}>Locations</button>}
                {/* Owners only, and never while previewing as a server: a server can't create a restaurant. */}
                {canCreate && <button type="button" className={`category-nav ${creating ? "active" : ""}`} onClick={() => { setCreating(true); setNavOpen(false); setAdding(false); setEditing(undefined); }}>Create restaurant</button>}
                {manages && <button type="button" className={`category-nav ${employeeView ? "active" : ""}`} aria-pressed={employeeView} onClick={() => previewAsServer(!employeeView)}>
                  {employeeView ? "Back to your view" : "Preview as a server"}
                </button>}
                {restaurant && <button type="button" data-tour="tour-button" className="category-nav" onClick={() => {setNavOpen(false); setTouring(true);}}>Take the tour</button>}
                {!user.is_anonymous && <button type="button" className={`category-nav ${here("account") ? "active" : ""}`} aria-current={here("account") ? "page" : undefined} onClick={() => navigate("account")}>Your account</button>}
                <NotificationSwitch variant="settings" />
              </div>
            </nav>;
          })()}
          <LanguageSwitch />
          <ThemeChoice />
        </aside>
        <main className="workspace-main min-w-0 p-4 md:p-9">
          <PageGroup.Provider value={pageGroup}>
          <div id={ERROR_SLOT} />
          <Notice text={error} error />
          <Notice text={message} />
          {invitation && (
            <section className="panel mb-6 p-5">
              <h2 className="font-semibold">
                You have a restaurant invitation
              </h2>
              <p className="muted mt-2 text-sm">
                Join to view your team’s menu and dish details.
              </p>
              <div className="mt-4 flex gap-3">
                <button
                  disabled={busy}
                  className="btn"
                  onClick={() => joinRestaurant(invitation)}
                >
                  Join restaurant
                </button>
                <button className="btn secondary" onClick={clearInvite}>
                  Dismiss
                </button>
              </div>
            </section>
          )}
          {loading ? (
            <p role="status" className="muted py-12">
              Loading your workspace…
            </p>
          ) : view === "account" && !creating && !user.is_anonymous ? (
            <AccountScreen user={user} restaurant={restaurant} isOwner={isOwner && !employeeView} ownsAny={restaurants.some(r => r.owner_id === user.id)} onBack={() => navigate("home")} />
          ) : !restaurants.length && !creating ? (
            invitation ? null : (
              <section className="panel mx-auto max-w-lg p-7 md:mt-10">
                <Users className="mb-5 text-heat" size={30} />
                <h1 className="text-2xl font-semibold">Join your restaurant</h1>
                <p className="muted mt-3 mb-7">
                  Joining as an employee? Paste the invite link your manager
                  shared. You do not need to create a restaurant.
                </p>
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    const value = String(
                      new FormData(event.currentTarget).get("invite-link"),
                    );
                    void joinRestaurant(value);
                  }}
                >
                  <Field label="Manager’s invite link">
                    <input
                      id="join-invite"
                      name="invite-link"
                      type="text"
                      required
                      placeholder="Paste your invite link"
                    />
                  </Field>
                  <button disabled={busy} className="btn w-full">
                    {busy ? "Joining…" : "Join restaurant"}
                  </button>
                </form>
                <p className="muted mt-5 text-sm">
                  Already confirmed your email? Use the same employee account
                  here.
                </p>
                <div className="mt-6 border-t border-line pt-5">
                  <p className="font-semibold">Setting up HEAT for your own restaurant?</p>
                  <p className="muted mt-2 text-sm">
                    Create it here, then add your menu, your words and your team.
                  </p>
                  <button
                    type="button"
                    className="btn secondary mt-4"
                    onClick={() => setCreating(true)}
                  >
                    Create a restaurant
                  </button>
                </div>
              </section>
            )
          ) : creating ? (
            <section className="panel mx-auto max-w-lg p-7 md:mt-10">
              <div className="mb-5 inline-flex rounded-xl bg-raised p-3">
                <Utensils size={27} />
              </div>
              <h1 className="text-2xl font-semibold">
                {restaurants.length ? "A new restaurant" : "Set the table."}
              </h1>
              <p className="muted mt-3 mb-7">
                Managers: create your restaurant to start building its menu.
              </p>
              <form onSubmit={createRestaurant}>
                <Field label="Restaurant name">
                  <input
                    id="restaurant-name"
                    name="restaurant"
                    placeholder="e.g. HEAT Demo Kitchen"
                    required
                    maxLength={100}
                  />
                </Field>
                <Field label="Access code (optional)">
                  <input
                    id="restaurant-code"
                    name="access-code"
                    placeholder="The code you were given"
                    autoCapitalize="characters"
                    autoComplete="off"
                    maxLength={40}
                  />
                </Field>
                <p className="muted -mt-3 mb-5 text-sm">No code? Leave it empty to start a 14-day free trial.</p>
                <button disabled={busy} className="btn w-full">
                  {busy ? "Creating…" : "Create restaurant"}
                </button>
              </form>
              {
                <button
                  className="muted mt-4 text-sm"
                  onClick={() => setCreating(false)}
                >
                  Cancel
                </button>
              }
            </section>
          ) : quizItem && restaurant ? (
            <>{quizEditing && can("library") ? <QuizQuestions key={quizItem.id} item={quizItem} restaurantId={restaurant.id} restaurantName={restaurant.name} onClose={() => {setQuizItem(null);setQuizEditing(false);window.scrollTo(0,0);}} onSaved={async () => {await loadItems();await loadProgress();}} /> : <QuizPanel key={quizItem.id} item={quizItem} onClose={() => {setQuizItem(null);window.scrollTo(0,0);}} onMenu={() => {setQuizItem(null);setDetailItem(null);setView("library");setContentType(contentTypeOf(quizItem));window.scrollTo(0,0);}} onSaved={loadProgress} items={items} progress={quizProgress} restaurantId={restaurant?.id} onNext={next => {setQuizItem(null);setDetailItem(next);window.scrollTo(0,0);}}>
              {!progressLoading && !progressError && <ProgressSummary items={items} progress={quizProgress} compact title="My progress" />}
            </QuizPanel>}</>
          ) : (adding || editing) && restaurant ? (
            <AddDish
              key={editing?.id ?? "new"}
              restaurant={restaurant}
              item={editing}
              defaultContentType={contentType}
              cards={cards}
              items={items}
              onCardRows={rows => setCards({ready: true, rows})}
              backName={editing?.name}
              onRefresh={async () => { await loadItems(); }}
              onCancel={() => {
                // Back to the dish it was opened from, like the button says.
                if (editing) openCard(editing);
                setAdding(false);
                setEditing(undefined);
              }}
              onSaved={async (savedType, kind) => {
                const changed = editing;
                setAdding(false);
                setEditing(undefined);
                // The restaurant can ask the AI to write a changed dish's questions again (app/quiz-questions.tsx).
                if (changed && restaurant && kind !== "small") void redoQuizAfterEdit(changed.id, restaurant.id).then(note => { if (note) setMessage(note); });
                setView("library"); setContentType(savedType); setCategory("All"); setQuery("");
                setMessage(kind === "small" ? "Small fix saved. Everyone keeps their quiz results." : kind === "review" ? "Saved. The people who took this quiz were asked to review it." : "Menu item saved. Your employees can now view it.");
                window.scrollTo(0, 0);
                await loadItems();
                await loadProgress();
              }}
            />
          ) : detailItem && restaurant ? (
            <section className="mx-auto max-w-2xl item-detail" {...cardSwipe}><div className="mb-4 flex items-center justify-between gap-3"><button className="btn secondary" onClick={()=>{const back=cameFrom;setDetailItem(null);setCameFrom(null);if(back){setView(back.view);if(back.search)setSearchOpen(true);}else{setView("library");setContentType(contentTypeOf(detailItem));}window.scrollTo(0,0);if(back?.view==="allergy"){const y=allergyScroll.current;setTimeout(()=>window.scrollTo(0,y),80);}}}><ArrowLeft size={16} />{cameFrom ? cameFrom.label : "Menu"}</button></div><CardNavigation items={detailItems} current={detailItem} onOpen={openCard}/><DishCard item={detailItem} shift={shiftFlags[detailItem.id]} score={!progressLoading&&!progressError ? quizProgress.find(row => row.menu_item_id === detailItem.id) : undefined}/><button className="btn quiz-cta mt-5" onClick={()=>{setQuizEditing(false);setQuizItem(detailItem);window.scrollTo(0,0);}}>QUIZ ME</button><button className="btn secondary tutor-cta mt-3" onClick={()=>{setTutorCard(detailItem);setDetailItem(null);setView("tutor");window.scrollTo(0,0);}}><GraduationCap size={16} />Practice with the tutor</button>{can("library")&&<div className="card-admin"><p className="eyebrow muted mb-3">Manager only</p>{detailItem.archived_at&&<p className="muted mb-3 text-sm">Archived: the team doesn&apos;t see this dish. Bring it back to put it on the menu again.</p>}<div className="card-admin-actions"><button className="btn secondary" onClick={()=>{setQuizEditing(true);setQuizItem(detailItem);window.scrollTo(0,0);}}>Edit quiz</button><button className="btn secondary" onClick={()=>{setEditing(detailItem);setDetailItem(null);window.scrollTo(0,0);}}>Edit {contentTypeOf(detailItem) === "wine" ? "wine" : contentTypeOf(detailItem) === "cocktails" ? "drink" : "dish"}</button><DownloadSheet variant="button" label="Download this card" build={async () => dishCard({item: detailItem, photo: await loadPhoto(detailItem.photo_url), cardFields: cards.rows}, {restaurant: restaurant?.name ?? "HEAT"})} /><DishRemoval key={detailItem.id} item={detailItem} busy={busy} onArchive={archived => action(async () => {
              if (!supabase || !restaurant || !can("library")) throw new Error("Manager access required.");
              const item = detailItem;
              const result = await supabase.from("menu_items").update({archived_at: archived ? new Date().toISOString() : null}).eq("id", item.id).eq("restaurant_id", restaurant.id).select("id");
              if (result.error) throw new Error(result.error.message);
              if (!result.data?.length) throw new Error("This item changed or is no longer available. Refresh the menu before trying again.");
              setDetailItem(null);setView("library");setContentType(contentTypeOf(item));setCategory(archived ? "All" : ARCHIVED);
              await loadItems();await loadProgress();
              setMessage(archived ? `${item.name} was archived. Bring it back any time from Archived.` : `${item.name} is back on the menu.`);
              window.scrollTo(0, 0);
            })} onDelete={() => action(async () => {
              if (!supabase || !restaurant || !can("library")) throw new Error("Manager access required.");
              const item = detailItem;
              const result = await supabase.from("menu_items").delete().eq("id", item.id).eq("restaurant_id", restaurant.id).eq("updated_at", item.updated_at!).select("id");
              if (result.error) throw new Error(result.error.message);
              if (!result.data?.length) throw new Error("This item changed or is no longer available. Refresh the menu before trying again.");
              setDetailItem(null);setView("library");setContentType(contentTypeOf(item));
              await loadItems();await loadProgress();
              setMessage(`${item.name} was deleted.`);
            })}/></div></div>}</section>
          ) : (
            restaurant && (view === "preshift" ? (can("preshift") ? <PreShiftManager key={restaurant.id} restaurant={restaurant} items={items} itemsLoading={itemsLoading} refreshItems={loadItems} startEditing={preshiftEdit} /> : null) : view === "dashboard-edit" ? (isManager ? <ArrangeToday userId={user.id} onDone={() => {navigate("dashboard"); window.scrollTo(0, 0);}} setMessage={setMessage} /> : null): view === "library-settings" ? (can("library") ? <LibrarySettings key={restaurant.id} restaurantId={restaurant.id} taxonomy={taxonomy} items={items} onChanged={loadTaxonomy} onItemsChanged={loadItems} onOpenQuiz={id => {const dish = items.find(one => one.id === id); if (dish) {setQuizEditing(true); setQuizItem(dish); window.scrollTo(0, 0);}}} /> : null) : (view === "dashboard" || (view === "home" && isManager)) ? ((can("team") || isManager) ? <section className="mx-auto max-w-4xl">
              <TodayData key={restaurant.id} restaurantId={restaurant.id} items={items} canPreshift={can("preshift")} canSchedule={can("team") || can("schedule_foh") || can("schedule_boh")} canTeam={can("team")} canReports={can("preshift") || can("team")}>
              {dashboardScope === "brand" && brand ? <><PageEyebrow>Dashboard</PageEyebrow><h1 className="mt-3 mb-5 text-2xl font-semibold">{brand.name}</h1></>
                : <TodayTop name={restaurant.name} action={<span className="dt-action" ref={setNoticeSlot} />} />}
              {/* The brand's owner can step back from one location to all of them. */}
              {ownsBrand && brand && <div className="library-switch mb-5" aria-label="Dashboard scope">
                <button type="button" aria-pressed={dashboardScope === "location"} onClick={() => setDashboardScope("location")}>{restaurant.name}</button>
                <button type="button" aria-pressed={dashboardScope === "brand"} onClick={() => setDashboardScope("brand")}>All {brand.name} locations</button>
              </div>}
              {dashboardScope === "brand" && ownsBrand && brand
                ? <BrandDashboard key={brand.id} organization={brand} currentId={restaurant.id} onOpen={id => {setSelected(id);setDashboardScope("location");window.scrollTo(0, 0);}} />
                : can("team") ? <ManagerDashboard key={restaurant.id} userId={user.id} jump={dashJump} onJumped={() => setDashJump(null)} today={renderToday()} restaurantId={restaurant.id} restaurantName={restaurant.name} onOpenMember={id => {setTeamOpenId(id);navigate("team");}} onOpenSchedule={() => openSchedule("week")} onOpenReports={openPastReports} onAssignStudy={() => navigate("team")} training={<TeamStudy key={`study-${restaurant.id}`} restaurantId={restaurant.id} items={items} group={list => CONTENT_TYPES.map(type => ({key: type, heading: wordsIn(taxonomy, type).heading, items: inMenuOrder(list.filter(item => contentTypeOf(item) === type), namesIn(taxonomy, type))})).filter(section => section.items.length)} onOpenMember={id => {setTeamOpenId(id);navigate("team");}} onMessage={setMessage} />} /> : renderToday()}
              </TodayData>
            </section> : null) : view === "schedule" ? <Schedule key={`${restaurant.id}-${scheduleTab ?? ""}`} initialTab={scheduleTab} restaurantId={restaurant.id} restaurantName={restaurant.name} userId={user.id} canManage={(can("team") || can("schedule_foh") || can("schedule_boh")) && !employeeView} access={{all: can("team"), foh: can("schedule_foh"), kitchen: can("schedule_boh")}} setMessage={setMessage} onOpenChat={() => navigate("chat")} /> : view === "reports" ? (can("preshift") || can("team") ? <ShiftReports key={`${restaurant.id}-${reportsTab ?? ""}`} initialTab={reportsTab ?? undefined} restaurant={restaurant} restaurants={restaurants} brand={brand} ownsBrand={ownsBrand} canWrite={can("preshift")} canManageRecipients={can("team")} setMessage={setMessage} /> : null) : view === "locations" ? (can("library") ? <Locations key={restaurant.id} userId={user.id} restaurant={restaurant} restaurants={restaurants} organizations={organizations} items={items} canImport={can("library")} busy={busy} action={action} setMessage={setMessage} onChanged={loadRestaurants} onItemsChanged={loadItems} onOpen={id => {setDetailItem(null);setSelected(id);setCategory("All");setQuery("");setNavOpen(false);setEmployeeView(false);setInviteLink("");window.scrollTo(0, 0);}} /> : null) : inBinder ? renderBinder() : view === "assistant" ? ((isOwner || access.length > 0) && !employeeView ? <Assistant key={restaurant.id} restaurantId={restaurant.id} restaurantName={restaurant.name} /> : null) : view === "tutor" ? <Tutor key={`${restaurant.id}-${tutorCard?.id ?? ""}`} restaurantId={restaurant.id} restaurantName={restaurant.name} userId={user.id} card={tutorCard ? {name: tutorCard.name, onBack: () => openCard(tutorCard)} : undefined} items={items} progress={quizProgress} onQuiz={item => {navigate("library", "All", contentTypeOf(item));setDetailItem(item);setQuizEditing(false);setQuizItem(item);window.scrollTo(0, 0);}} onOpen={item => {navigate("library", "All", contentTypeOf(item));setCameFrom({view: "tutor", label: "Tutor"});openCard(item);}} /> : view === "chat" ? <TeamChat key={`${restaurant.id}-${chatStart}`} start={chatStart} restaurantId={restaurant.id} userId={user.id} isManager={isOwner || access.length > 0} onUnread={setLiveUnread} /> : view === "files" ? <Files key={restaurant.id} restaurantId={restaurant.id} userId={user.id} isManager={(isOwner || access.length > 0) && !employeeView} /> : view === "events" ? <Events key={restaurant.id} restaurantId={restaurant.id} restaurantName={restaurant.name} userId={user.id} canManage={can("preshift") && !employeeView} items={items} /> : view === "checklists" ? <Checklists key={restaurant.id} restaurantId={restaurant.id} canManage={can("preshift")} onOpenSchedule={can("team") ? () => navigate("schedule") : undefined} onMessage={id => openChat(dmKey(user.id, id))} /> : view === "team" ? (can("team") ? <section className="mx-auto max-w-3xl">{!viewingMember && <ScreenHeader eyebrow="Team" title="Team" info="Everyone on your team: their role, what they can change and what they study. Bring someone new in from Invite." />}{!viewingMember && <div className="category-tabs team-tabs" role="group" aria-label="Team view"><button type="button" aria-pressed={teamTab === "team"} onClick={() => setTeamTab("team")}>{teamCount ? `Your team · ${teamCount}` : "Your team"}</button><button type="button" data-tour="invite" aria-pressed={teamTab === "invite"} onClick={() => setTeamTab("invite")}>Invite</button></div>}{!viewingMember && teamTab === "invite" && <><EmailInvites key={`invites-${restaurant.id}`} restaurantId={restaurant.id} restaurantName={restaurant.name} /><section className="panel mt-5 mb-5 p-5"><InfoRow info={<>Create an invitation link and share it through WhatsApp, text, or email. Employees can create an account or sign in to join {restaurant.name}.<br /><br />Links expire after 7 days. Creating a replacement disables the previous link.</>}><h2 className="text-xl font-semibold">Or share a link (WhatsApp, text)</h2></InfoRow>                    {can("team") && (
                      <button
                        disabled={busy}
                        className="btn mt-6"
                        onClick={() =>
                          action(async () => {
                            const result = await supabase!.rpc(
                              "create_employee_invite",
                              { rid: selected },
                            );
                            if (result.error) throw result.error;
                            const link = `${window.location.origin}/app?invite=${result.data}`;
                            setInviteLink(link);
                            setGeneralInvite(link);
                            setInviteRole("");
                          })
                        }
                      >
                        <Users size={18} />
                        {inviteLink
                          ? "Replace invite link"
                          : "Invite employees"}
                      </button>
                    )}</section>                {inviteLink && !employeeView && (
                  <section className="panel mb-7 p-5">
                    <div className="flex justify-between">
                      <h2 className="font-semibold">Invite your team</h2>
                      <button
                        aria-label="Close invitation panel"
                        onClick={() => setInviteLink("")}
                      >
                        <X size={18} />
                      </button>
                    </div>
                    <p className="muted mt-2 mb-4 text-sm">
                      Share this link with your employees. It expires in 7 days.
                      Replacing it disables the previous link.
                    </p>
                    <InviteFor
                      restaurantId={restaurant.id}
                      busy={busy}
                      action={action}
                      current={inviteRole}
                      onAnyone={() => {setInviteRole("");setInviteLink(generalInvite);}}
                      onPick={(role, token) => {setInviteRole(role);setInviteLink(`${window.location.origin}/app?invite=${token}`);}}
                    />
                    <label htmlFor="invite-link" className="sr-only">
                      Employee invite link
                    </label>
                    <input
                      id="invite-link"
                      value={inviteLink}
                      readOnly
                      onFocus={(e) => e.target.select()}
                    />
                    <button
                      className="btn secondary mt-3"
                      onClick={() =>
                        action(async () => {
                          await navigator.clipboard.writeText(inviteLink);
                          setMessage("Invite link copied.");
                        })
                      }
                    >
                      Copy link
                    </button>
                  </section>
                )}</>}{(teamTab === "team" || viewingMember || teamOpenId) && <TeamWorkspace key={`${restaurant.id}-${teamReset}`} restaurantId={restaurant.id} restaurantName={restaurant.name} items={items} itemsLoading={itemsLoading} busy={busy} myAccess={isOwner ? ACCESS_AREAS.map(area => area.key) : access} meId={user.id} onViewing={setViewingMember} openMemberId={teamOpenId} onOpened={() => setTeamOpenId(null)} onCount={setTeamCount} action={action} setMessage={setMessage} onOpenItem={item => {navigate("library", "All", contentTypeOf(item));openCard(item);}} />}</section> : <section><h1 className="text-2xl font-semibold">Team</h1><p className="muted mt-3">Employee invitations are managed by your restaurant manager.</p></section>) : view === "progress" || view === "review" ? <section><p className="eyebrow muted">Your learning</p><h1 className="mt-3 text-2xl font-semibold">My progress</h1><MyProgressPage restaurantId={restaurant?.id} onOpenPage={openReading} items={items} progress={quizProgress} loading={itemsLoading||progressLoading} error={progressError} onRetry={()=>void loadProgress()} onOpen={item=>{setCameFrom({view: "progress", label: "My progress"});openCard(item);}} tutor={restaurant&&<TutorProgress key={`tutor-${restaurant.id}`} restaurantId={restaurant.id} userId={user.id} items={items} onOpen={item=>{setCameFrom({view: "progress", label: "My progress"});openCard(item);}} onTutor={()=>navigate("tutor")}/>}/></section> : view === "tostudy" ? (() => {
            const left = items.filter(item => !takenIds.has(item.id));
            const types = CONTENT_TYPES.filter(type => type !== "wine" || items.some(item => contentTypeOf(item) === "wine"));
            const typeNames: Record<ContentType, string> = { food: "Food", cocktails: "Cocktails", wine: "Wine & Sake" };
            const typeLeft = left.filter(item => contentTypeOf(item) === studyType);
            const order = namesIn(taxonomy, studyType);
            const cats = Array.from(new Set(typeLeft.map(item => categoryOf(item)))).sort((a, b) => order.indexOf(a) - order.indexOf(b));
            return <section>
              <button className="btn secondary mb-5" onClick={() => navigate("home")}><ArrowLeft size={16} aria-hidden="true" />{isManager ? "Dashboard" : "Home"}</button>
              <h1 className="text-2xl font-semibold">Still to study</h1>
              {itemsLoading || progressLoading ? <p role="status" className="muted mt-4">Loading…</p> : progressError ? <p role="alert" className="mt-4">Progress could not load. <button className="btn secondary ml-2" onClick={() => void loadProgress()}>Try again</button></p> : <>
                <p className="muted mt-3">{left.length ? left.length + (left.length === 1 ? " dish" : " dishes") + " you haven’t taken the quiz for yet. Tap one to open it." : "You have taken every quiz. Nice work."}</p>
                {left.length > 0 && <div className="library-switch study-switch mt-5" role="group" aria-label="Menu section">{types.map(type => <button key={type} type="button" aria-pressed={studyType === type} onClick={() => setStudyType(type)}><span className="block">{typeNames[type]}</span><span className="study-switch-count block">{left.filter(item => contentTypeOf(item) === type).length} left</span></button>)}</div>}
                {left.length > 0 && !typeLeft.length && <p className="muted mt-5">Nothing left to take in {typeNames[studyType]}.</p>}
                {cats.map(cat => { const rows = typeLeft.filter(item => categoryOf(item) === cat); return <div key={cat}>
                  <p className="eyebrow muted mt-6 mb-2">{cat} · {rows.length}</p>
                  <div className="space-y-2">{rows.map(item => <button key={item.id} className="panel compact-menu-row w-full text-left" onClick={() => {setCameFrom({view: "tostudy", label: "Still to study"});openCard(item);}}>
                    {item.photo_url ? <img src={item.photo_url} alt="" loading="lazy" decoding="async" className="h-12 w-12 shrink-0 rounded-lg object-cover" /> : <BookOpen size={24} className="muted shrink-0" />}
                    <span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{item.name}</span><span className="muted mt-1 block text-xs uppercase tracking-wider">{categoryOf(item)}</span></span>
                    <ArrowRight size={16} aria-hidden="true" className="muted shrink-0" />
                  </button>)}</div></div>; })}
              </>}
            </section>;
          })() : view === "home" ? (
              <section>
                {!isManager ? <EmployeeHome key={restaurant.id} notices={<><TeamNotices key={`notices-${restaurant.id}`} restaurantId={restaurant.id} userId={user.id} canPost={canPostNotices} setMessage={setMessage} /><NewMessages key={`messages-${restaurant.id}`} restaurantId={restaurant.id} userId={user.id} onOpen={openChat} /></>} onOpenPage={openReading} waiting={<><ShiftChangesWaiting key={`waiting-${restaurant.id}`} restaurantId={restaurant.id} userId={user.id} onOpen={() => openSchedule("mine")} setMessage={setMessage} /></>} schedule={<NotificationSwitch variant="card" />} onSchedule={() => openSchedule("mine")} onEvents={() => navigate("events")} onProgress={() => navigate("progress")} onChecklists={() => navigate("checklists")} restaurantId={restaurant.id} canDownloadBoard={can("preshift")} restaurantName={restaurant.name} onFocusQuiz={item => {navigate("library", "All", contentTypeOf(item));setDetailItem(item);setQuizEditing(false);setQuizItem(item);}} onBoardItem={item => {navigate("library", "All", contentTypeOf(item));setCameFrom({view: "home", label: "Pre-shift board"});openCard(item);}} user={user} items={items} progress={quizProgress} loading={itemsLoading || progressLoading} error={progressError || error} onRetry={() => {void loadItems();void loadProgress();}} onStudy={(item, mode) => {if(item && mode === "list"){setStudyType(CONTENT_TYPES.find(type => items.some(other => contentTypeOf(other) === type && !takenIds.has(other.id))) ?? "food");navigate("tostudy");return;}navigate("library", item ? categoryOf(item) : "All", item ? contentTypeOf(item) : "food");setHideTaken(false);if(item)setQuery(item.name);}} /> : null}
              </section>
            ) : view === "allergy" ? <AllergyView key={restaurant.id} items={items} loading={itemsLoading} refresh={loadItems} shift={shiftFlags} restaurantName={restaurant.name} memory={allergyPick} onMemory={setAllergyPick} onOpen={item => {allergyScroll.current = window.scrollY; setContentType(contentTypeOf(item)); setCameFrom({view: "allergy", label: "Allergy"}); openCard(item);}} /> : <>
                {/* The switch below already says which library you are in, in coral.
                    A heading that has to be kept in step with it is a heading that can be wrong:
                    this one was written for two libraries and called wine "Cocktails" for months. */}
                <ScreenHeader
                  quiet={!can("library")}
                  eyebrow={can("library") ? "Manager workspace" : "Ready for service"}
                  title="Content library"
                  info={can("library") ? "The details your team needs. All in one place." : undefined}
                  description={can("library") ? undefined : "Get to know every dish before your next shift."}
                  action={can("library") && (
                    <button
                      className="btn"
                      data-tour="add-item"
                      onClick={() => {
                        setAdding(true);
                        setError("");
                        setMessage("");
                      }}
                    >
                      <Plus size={16} />
                      Add menu item
                    </button>
                  )}
                />


                <section aria-label="Filter content" className="mb-5 min-w-0">
                  <div className="library-switch mb-4" aria-label="Content type">{CONTENT_TYPES.map(type => <button key={type} aria-pressed={contentType === type} onClick={() => {setContentType(type);setCategory("All");setQuery("");}}>{wordsIn(taxonomy, type).name}</button>)}</div>
                  {wordsIn(taxonomy, contentType).about.trim() && <details className="panel about-kero mb-4"><summary className="cursor-pointer font-semibold">About {wordsIn(taxonomy, contentType).name}</summary><p className="muted text-sm">{wordsIn(taxonomy, contentType).about}</p></details>}
                  <label className="sr-only" htmlFor="content-search">Search content</label><input id="content-search" type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder={`Search ${libraryItems.length} ${wordsIn(taxonomy, contentType).item_many} or an ingredient…`} />
                  <div className="category-tabs mt-3" role="group" aria-label="Menu categories">{[{name:"All",count:libraryItems.length},...counts.filter(c => c.count > 0)].map(c => <button key={c.name} type="button" aria-pressed={category === c.name} onClick={() => setCategory(c.name)}>{c.name} <span className="tab-count">· {c.count}</span></button>)}
                  {can("library") && archivedHere.length > 0 && <button type="button" className="archived-chip" aria-pressed={category === ARCHIVED} onClick={() => setCategory(ARCHIVED)}>{`Archived · ${archivedHere.length}`}</button>}
                  </div>
                </section>
                <div className="content-head mb-4 flex items-center justify-between">
                  <h2 className="text-sm font-semibold" aria-live="polite">
                    {category === "All" ? "All content" : category === ARCHIVED ? "Archived" : category}{" "}
                    <span className="muted">{`· ${category === ARCHIVED ? archivedHere.length : filteredItems.length}`}</span>
                  </h2>
                  <div className="results-actions">
                    <button type="button" className="not-taken-chip" aria-pressed={hideTaken} onClick={() => setHideTaken(value => !value)}>Not completed · {notTakenCount}</button>
                    <button
                      type="button"
                      className="icon-chip"
                      aria-label="Refresh the menu"
                      title="Refresh"
                      disabled={itemsLoading}
                      onClick={() => action(loadItems)}
                    >
                      <RotateCcw size={15} />
                    </button>
                  </div>
                </div>
                {category === ARCHIVED ? (
                  <div className="menu-list grid items-start gap-2 xl:grid-cols-2" aria-label="Archived">
                    {archivedHere.map(item => <div key={item.id} className="panel compact-menu-row archived-row w-full">
                      <button type="button" className="archived-open" onClick={()=>{setDetailItem(item);window.scrollTo(0,0);}}>
                        {item.photo_url ? <img src={item.photo_url} alt="" loading="lazy" decoding="async" className="h-12 w-12 shrink-0 rounded-lg object-cover"/> : <BookOpen size={24} className="muted shrink-0"/>}
                        <span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{item.name}</span><span className="muted mt-1 block text-xs">{`${categoryOf(item)} · Archived ${new Date(item.archived_at!).toLocaleDateString(currentLang() === "es" ? "es" : "en-US", {month: "short", day: "numeric"})} · quiz and scores kept`}</span></span>
                      </button>
                      <button type="button" className="btn secondary shrink-0" disabled={busy} onClick={() => action(async () => {
                        if (!supabase || !restaurant || !can("library")) throw new Error("Manager access required.");
                        const result = await supabase.from("menu_items").update({archived_at: null}).eq("id", item.id).eq("restaurant_id", restaurant.id).select("id");
                        if (result.error) throw new Error(result.error.message);
                        if (archivedHere.length === 1) setCategory("All");
                        await loadItems(); await loadProgress();
                        setMessage(`${item.name} is back on the menu.`);
                      })}>Bring back</button>
                    </div>)}
                  </div>
                ) : itemsLoading ? (
                  <p role="status" className="muted py-12">
                    Loading the menu…
                  </p>
                ) : filteredItems.length ? (
                  <div className="menu-list grid items-start gap-2 xl:grid-cols-2">
                    {filteredItems.map((item) => (
                      <button key={item.id} className="panel compact-menu-row w-full text-left" onClick={()=>{setDetailItem(item);window.scrollTo(0,0);}}>
                        {item.photo_url ? <img src={item.photo_url} alt="" loading="lazy" decoding="async" className="h-12 w-12 shrink-0 rounded-lg object-cover"/> : <BookOpen size={24} className="muted shrink-0"/>}
                        <span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{item.name}</span><ShiftFlag entry={shiftFlags[item.id]} /><span className="muted mt-1 block text-xs uppercase tracking-wider">{categoryOf(item)}{summaryFor(item, cards.rows) && ` · ${summaryFor(item, cards.rows)}`}</span></span>
                        <span className="menu-side">{!progressLoading&&!progressError&&<CardQuizScore score={quizProgress.find(row => row.menu_item_id === item.id)} />}<span className="menu-badges" aria-label="Some recorded allergen notes">{badgeCodes(item.allergens).slice(0,3).map((badge,index)=><span key={index} className={`menu-badge ${badge.cc?'cc':''}`} title={badge.text} aria-label={badge.text}>{badge.code}</span>)}{badgeCodes(item.allergens).length>3&&<span className="muted text-xs">+{badgeCodes(item.allergens).length-3}</span>}{!item.allergens.length&&<span className="menu-badge unknown" title="Allergen information not yet provided" aria-label="Allergen information not yet provided">?</span>}</span></span>
                      </button>
                    ))}
                  </div>
                ) : libraryItems.length ? (
                  <section className="panel px-6 py-14 text-center"><Search className="muted mx-auto mb-4" size={32} /><h2 className="text-xl font-semibold">No matching content</h2><p className="muted mt-3">Try another category or a different search.</p><button className="btn secondary mt-5" onClick={() => {setCategory("All");setQuery("");setHideTaken(false);}}>Clear filters</button></section>
                ) : (
                  <section className="panel px-6 py-14 text-center">
                    <BookOpen
                      className="mx-auto mb-5 text-muted"
                      size={36}
                    />
                    <h2 className="text-xl font-semibold">
                      {`The first ${wordsIn(taxonomy, contentType).item_one} starts here.`}
                    </h2>
                    <p className="muted mx-auto mt-3 max-w-sm">
                      {can("library")
                        ? "Add a photo, ingredients, and allergen notes to give your team a confident start."
                        : "Your manager hasn’t added any dishes yet. Check back before service."}
                    </p>
                    {can("library") && (
                      <button
                        className="btn mt-6"
                        data-tour="add-item"
                        onClick={() => setAdding(true)}
                      >
                        <Plus size={16} />
                        {`Add your first ${wordsIn(taxonomy, contentType).item_one}`}
                      </button>
                    )}
                  </section>
                )}
              </>
            )
          )}
          </PageGroup.Provider>
        </main>
      </div>

    </div>
    </CardRowsContext.Provider>
    </TaxonomyContext.Provider>
    </GlossaryContext.Provider>
  );
}

// Search from the header: one field across Food, Cocktails and Wine & Sake. Names, descriptions,
// ingredients and allergens, with the same matching rules as the library search.
function MenuSearch({ items, initialText = "", onClose, onPick }: { items: MenuItem[]; initialText?: string; onClose: () => void; onPick: (item: MenuItem, matches: MenuItem[], text: string) => void }) {
  const [text, setText] = useState(initialText);
  const q = text.trim();
  const results = useMemo(() => (q ? filterContent(items, "All", q).slice(0, 15) : []), [items, q]);
  const field = useRef<HTMLInputElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  // The panel follows the visible screen and the page behind it stays put. The iPhone slides the page up when the
  // keyboard opens, and the search box went off the top of the screen with it (Gaby, Dec 28).
  useEffect(() => {
    const root = document.documentElement, vv = window.visualViewport, el = panel.current;
    if (!vv || !el) return;
    const fit = () => {
      if (vv.scale > 1.01) return; // zoomed in with two fingers: leave it alone
      el.style.setProperty("--ms-top", `${Math.max(0, vv.offsetTop)}px`);
      el.style.setProperty("--ms-height", `${vv.height}px`);
      // On a computer it is a small panel under the search button (Gaby, Dec 29).
      const buttons = document.querySelector(".app-header-actions")?.getBoundingClientRect();
      if (buttons) {
        el.style.setProperty("--ms-under", `${Math.max(0, Math.round(buttons.bottom)) + 4}px`);
        el.style.setProperty("--ms-right", `${Math.max(12, Math.round(root.clientWidth - buttons.right))}px`);
      }
    };
    fit();
    root.classList.add("menu-search-open");
    vv.addEventListener("resize", fit); vv.addEventListener("scroll", fit);
    return () => { vv.removeEventListener("resize", fit); vv.removeEventListener("scroll", fit); root.classList.remove("menu-search-open"); };
  }, []);
  // New words, new results: start again from the best match.
  useEffect(() => { panel.current?.scrollTo(0, 0); }, [q]);
  useEffect(() => { field.current?.focus(); }, []);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const typeName: Record<ContentType, string> = { food: "Food", cocktails: "Cocktails", wine: "Wine & Sake" };
  return (<>
    <div className="menu-search-away" aria-hidden="true" onClick={onClose} />
    <div ref={panel} className="menu-search" role="dialog" aria-label="Search the menu">
      <div className="menu-search-bar">
        <div className="menu-search-field">
          <Search size={18} aria-hidden="true" className="menu-search-lens" />
          <input
            ref={field}
            type="search"
            value={text}
            style={{ paddingLeft: 44, paddingRight: text ? 44 : 18 }}
            onChange={event => setText(event.target.value)}
            onKeyDown={event => { if (event.key === "Enter" && results[0]) onPick(results[0], results, text); }}
            placeholder="Search the menu"
            aria-label="Search dishes, drinks and ingredients"
          />
          {text && <button type="button" className="menu-search-clear" aria-label="Clear search" onClick={() => { setText(""); field.current?.focus(); }}><X size={14} /></button>}
        </div>
        <button type="button" className="menu-search-cancel" onClick={onClose}>Cancel</button>
      </div>
      {!q && <p className="muted menu-search-hint">Searches names and ingredients across Food, Cocktails and Wine &amp; Sake.</p>}
      {q && !results.length && <p className="muted menu-search-hint">No matches for “{q}”.</p>}
      {results.length > 0 && <>
        <p className="eyebrow menu-search-count">{results.length === 1 ? "1 match" : `${results.length} matches`}</p>
        <div className="menu-search-results">
          {results.map(item => (
            <button type="button" key={item.id} className="menu-search-row" onClick={() => onPick(item, results, text)}>
              {item.photo_url ? <img src={item.photo_url} alt="" loading="lazy" decoding="async" className="menu-search-thumb" /> : <span className="menu-search-thumb" aria-hidden="true" />}
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">{item.name}</span>
                <span className="muted block text-xs uppercase tracking-wider">{[categoryOf(item), typeName[contentTypeOf(item)]].filter(Boolean).join(" · ")}</span>
              </span>
              <ArrowRight size={16} aria-hidden="true" className="muted" />
            </button>
          ))}
        </div>
      </>}
    </div>
  </>);
}

export default function Home() {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(!supabase);
  const [invitation, setInvitation] = useState("");
  const [trial, setTrial] = useState(false);
  const [authError, setAuthError] = useState("");
  const [recovering, setRecovering] = useState(false);
  useEffect(() => {
    // Password reset: the email link lands on /?reset=1. An expired link comes back with an error instead.
    if (new URLSearchParams(window.location.search).get("reset") === "1") setRecovering(true);
    const linkError = new URLSearchParams(window.location.hash.slice(1)).get("error_code");
    if (linkError) setAuthError(linkError === "otp_expired" ? "That link has expired. Ask for a new one with “Forgot password?”." : "That link isn't valid anymore. Please try again.");
    const incoming = new URLSearchParams(window.location.search).get("invite");
    if (incoming) sessionStorage.setItem("heat-invite", incoming);
    setInvitation(incoming || sessionStorage.getItem("heat-invite") || "");
    setTrial(new URLSearchParams(window.location.search).get("start") === "trial");
    if (!supabase) return;
    let active = true;
    supabase.auth
      .getSession()
      .then(({ data, error }) => {
        if (!active) return;
        if (error) setAuthError(error.message);
        setUser(data.session?.user ?? null);
        setReady(true);
      })
      .catch(() => {
        if (active) {
          setAuthError("Unable to connect. Please refresh to try again.");
          setReady(true);
        }
      });
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "PASSWORD_RECOVERY") setRecovering(true);
      if (event === "SIGNED_OUT") clearLastScreen();
      if (active) {
        setUser(session?.user ?? null);
        setReady(true);
      }
    });
    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, []);
  if (!ready)
    return (
      <main
        className="flex min-h-screen items-center justify-center"
        role="status"
      >
        Opening HEAT…
      </main>
    );
  return (
    <>
      {authError && <Notice text={authError} error />}
      {user && !recovering && <AcceptTerms key={user.id} user={user} />}
      {user && recovering ? (
        <NewPassword onDone={() => {setRecovering(false);window.history.replaceState({}, "", "/app");}} />
      ) : user ? (
        <Workspace
          key={user.id}
          user={user}
          invitation={invitation}
          clearInvite={() => {
            sessionStorage.removeItem("heat-invite");
            setInvitation("");
            window.history.replaceState({}, "", "/app");
          }}
        />
      ) : (
        <Auth key={trial ? "trial" : "sign-in"} invitation={invitation} trial={trial} />
      )}
    </>
  );
}
