// What the guided tour says (shown by app/tour.tsx). It follows the side menu from top to bottom.
// Every sentence here needs its Spanish in lib/i18n-es.ts; tests/tour-steps.test.ts checks it.
export type TourView = "home" | "library" | "allergy" | "preshift" | "team" | "dashboard" | "progress" | "reports" | "schedule" | "checklists" | "tutor" | "assistant" | "events" | "chat" | "files" | "binder";
export type TourStep = {title: string; body: string; view?: TourView;
  /** What to point at: everything the step talks about. A list is in order of preference, and all the matches of
   *  one selector count together. Never by aria-label: those are translated, so in Spanish nothing would be found. */
  target?: string | string[];
  /** A tab to open first, when what the step explains is behind one. */
  press?: string; cta?: {label: string; href: string};
  /** Something to do right there. Shown only in a sandbox, where nothing reaches the real restaurant. */
  tryIt?: string;
  /** Any one of these access areas opens the screen. Left out: everyone on the team can open it. */
  needs?: string[];
  /** Not in a demo copy: visitors without an account don't have this screen. */
  members?: true};

/** A restaurant made to try HEAT (docs/osaka-sandbox.md). */
export const SANDBOX = /^sandbox\b/i;

// The whole screen that is open, for steps that explain all of it.
const SCREEN = ".workspace-main > section";
const SCHEDULE = ["team", "schedule_foh", "schedule_boh"];

export function tourSteps({access, demo, restaurantName}: {access: readonly string[]; demo: boolean; restaurantName: string}): TourStep[] {
  const sandbox = SANDBOX.test(restaurantName);
  const manager = access.length > 0;
  const replay: TourStep = {title: "Need a refresher?", body: "Open this tour any time from Settings › Take the tour, here in the menu. If you close it halfway, it opens where you left it.", view: "home", target: '#workspace-navigation [aria-controls="settings-options"]'};
  const finish: TourStep = demo
    ? {title: "Ready for your own menu?", body: "Start a free trial and set up your restaurant with your own dishes and team. 14 days, no card.", cta: {label: "Start free trial", href: "/trial"}}
    : {title: "You're all set", body: sandbox ? "Look around and change anything. Write down what's missing or what you would do differently: that's what this sandbox is for."
      : manager ? "Start with your menu: the rest of HEAT builds on it." : "Good luck at your next service."};
  const welcome: TourStep = {title: "Welcome to HEAT", body: demo
    ? "This is your own copy of a sample restaurant. Change anything you like: it's yours for 7 days. This short tour shows you around."
    : sandbox ? (manager
      ? "This is a sandbox with your real dishes, photos and standards. The team, hours, sales and reports are made up. Nothing you change here reaches your real restaurant. The people you invite are real, and so are the messages they get."
      : "This is a sandbox to try HEAT. The dishes are real; the team, the shifts and the numbers are made up. Nothing you do here reaches the real restaurant.")
    : manager ? `A short tour of the things you'll use every day at ${restaurantName}. Skip it now and replay it any time.`
    : `A quick tour of how to get ready for service at ${restaurantName}. It takes about a minute.`};
  const home: TourStep = {title: "Your home", body: "Your next shifts, tonight's pre-shift, what to study next and your progress, all on one screen.", view: "home", target: SCREEN};

  const team: TourStep[] = [
    welcome,
    home,
    {title: "Tonight's pre-shift", body: "What ran out, the dishes to push and your manager's note for tonight. Tap a dish to see how to offer it.", view: "home", target: ["#preshift-board", ".today-card"]},
    {title: "Your side work", body: "Your section and your jobs for the shift, in order: before service, during and after close. Tap the circle when a job is done.", view: "checklists", target: SCREEN},
    {title: "Events", body: "Private dinners and groups: the menu, the times, the guests' allergies and who works them.", view: "events", target: SCREEN, members: true},
    {title: "Chat", body: "Talk with your area or write to one person. You can send photos and voice notes. Messages go after 30 days.", view: "chat", target: [".tc-list", SCREEN], members: true, tryIt: "Say hello in your area's group."},
    {title: "Your schedule", body: "My shifts shows your week. Can't make one? Release it, offer it to someone or swap it. Say when you can't work in Availability and ask for days in Time off. Your manager approves.", view: "schedule", target: SCREEN, press: ".sched-tabs button:first-child", tryIt: "Ask for a day off: your manager gets it in Requests."},
    {title: "The menu", body: "Every dish, cocktail and wine. Tap one to see its card: ingredients, allergens and how it's served.", view: "library", target: SCREEN},
    {title: "Quiz yourself", body: "Every card ends with QUIZ ME: a few questions, checked as you answer. 80% means you know it.", target: ".menu-list > .compact-menu-row:first-child", tryIt: "Open a dish, read its card and take its quiz."},
    {title: "Allergy check", body: "Pick a guest's allergies to see what to avoid and what to confirm with the kitchen. HEAT never calls a dish safe: the kitchen always confirms.", view: "allergy", target: ".allergy-picker", tryIt: "Pick Shellfish and Gluten, like a guest with both."},
    {title: "The binder", body: "The restaurant's story, its standards and the words to know, in one place you can search.", view: "binder", target: SCREEN},
    {title: "Files", body: "Recipes, manuals and other papers your managers share with you.", view: "files", target: SCREEN, members: true},
    {title: "Practice with the tutor", body: "The tutor asks you about the menu like a guest or a manager would, and tells you kindly what was missing. It remembers what you got wrong and brings it back.", view: "tutor", target: SCREEN, tryIt: "Do the 2-minute round."},
    {title: "Your progress", body: "What you've covered, how accurate you are and what's worth another look.", view: "progress", target: SCREEN},
    replay,
    finish,
  ];

  const managers: TourStep[] = [
    welcome,
    {title: "Everything is here", body: "The menu follows your day: what's on today, then your team, then the menu and training. This tour goes through it in that order.", view: "home", target: "#workspace-navigation"},
    ...(access.includes("library") ? [] : [home]),
    {title: "Today at a glance", body: "Needs you lists everything waiting for you, with a button to go straight to it. Below: who's working, events, side work and last night's numbers. Notice sends an announcement to the whole team.", view: "dashboard", target: SCREEN, needs: ["library"], tryIt: "Open last night's report from here."},
    {title: "See how it's going", body: "This week compares hours, overtime, covers and sales with the week before. Training shows who knows the menu and who needs help.", view: "dashboard", target: ".workspace-main > section > section > .category-tabs > button:nth-child(n+2)", needs: ["library"], tryIt: "Open Training to see who is falling behind."},
    {title: "Pre-shift", body: "Before service, post what ran out, the dishes to push and a note. Send it to everyone, or only to who's working today: it reaches their phones.", view: "preshift", target: [".preshift .pb-card", SCREEN], needs: ["preshift"], tryIt: "Tap Edit, add a dish that ran out and post it again."},
    {title: "Side work", body: "Everyone on tonight, with their jobs before, during and after service. Tap + to give a job, tap a job to change it, or let HEAT fill them in. The team sees nothing until you post it.", view: "checklists", target: SCREEN, press: ".sw-navtabs button:nth-child(1)", needs: ["preshift"], tryIt: "Give one more job to someone on tonight."},
    {title: "Floor plan", body: "The second tab is your room. Tap a section to change its server or S.A., or tap free tables to make a new one. Each person sees their section on their phone.", view: "checklists", target: SCREEN, press: ".sw-navtabs button:nth-child(2)", needs: ["preshift"], tryIt: "Change who works a section."},
    {title: "Your side work jobs", body: "Setup is where the jobs are written once: who does them, on which days, by what time and step by step. History shows the past nights.", view: "checklists", target: SCREEN, press: ".sw-navtabs button:nth-child(3)", needs: ["preshift"]},
    {title: "Events", body: "Write a private dinner once: menu, times, room, staff and the guests' allergies. HEAT flags the dishes that clash and makes the sheet for the kitchen. It's a draft until you confirm it.", view: "events", target: SCREEN, members: true, needs: ["preshift"], tryIt: "Create a dinner for 20 with a shellfish allergy and add dishes to its menu."},
    {title: "Chat", body: "Groups for managers, front of house and kitchen, plus direct messages, photos and voice notes. Messages go after 30 days; pinned ones stay.", view: "chat", target: [".tc-list", SCREEN], members: true},
    {title: "Shift report", body: "After service, fill in the night: covers, sales, issues, what to order and a note for the next shift. HEAT adds the side work and who worked. It goes to the managers and stays in Past reports.", view: "reports", target: SCREEN, needs: ["preshift", "team"], tryIt: "Open Past reports and read one."},
    {title: "Build the week", body: "Click an empty box to add a shift, or drag one to another day or person. What needs fixing shows in red. Review and publish shows who gets told before it goes out.", view: "schedule", target: [".wkg", SCREEN], press: ".sched-tabs button:first-child", needs: SCHEDULE, tryIt: "Add a shift for tomorrow and publish it."},
    {title: "Requests and time off", body: "Requests holds what waits for your answer: swaps, covers, days off and availability, with overtime flagged before you approve.", view: "schedule", target: SCREEN, press: ".sched-tabs button:nth-child(2)", needs: SCHEDULE, tryIt: "See what's waiting for an answer."},
    {title: "Invite your team", body: "Open Invite and send the invitation by email, or copy a link for WhatsApp. Pick their position; whoever opens it joins this restaurant, ready to study.", view: "team", target: SCREEN, press: '[data-tour="invite"]', needs: ["team"], tryIt: "Invite someone you work with. They join this sandbox, not your real restaurant."},
    {title: "Each person", body: "Tap someone to see their results, give them something to study and choose what they can change: the menu, pre-shift, the team or the schedule. Someone new can only read.", view: "team", target: [".tm-roster", SCREEN], press: ".team-tabs button:first-child", needs: ["team"], tryIt: "Open the person you invited, then What they can change."},
    {title: "Ask the assistant", body: "Ask in your own words: who works tonight, who is close to overtime, what the last reports said. When it can change something for you, it shows you the change first and only does it when you confirm.", view: "assistant", target: SCREEN, tryIt: "Ask who is close to overtime this week."},
    {title: "Files", body: "Recipes, contracts and manuals in folders. You choose who sees each one: only managers, an area or the whole team.", view: "files", target: SCREEN, members: true, tryIt: "Upload a PDF and choose who sees it."},
    {title: "Add a dish", body: "Every dish, cocktail and wine lives in the library. Tap Add menu item: a name, ingredients, allergens and a photo is all it takes.", view: "library", target: '[data-tour="add-item"]', needs: ["library"]},
    {title: "Open any dish", body: "Tap a dish to see the card your team studies, with a QUIZ ME button at the end. The quiz writes itself from the card.", view: "library", target: ".menu-list > .compact-menu-row:first-child", tryIt: "Open a dish you know well and check its card: is anything wrong or missing?"},
    {title: "Allergy check", body: "Pick a guest's allergies to see what to avoid, what to confirm with the kitchen and what has no listed match. HEAT never calls a dish safe.", view: "allergy", target: ".allergy-picker", tryIt: "Pick Shellfish and Gluten, like a guest with both."},
    {title: "The binder", body: "The restaurant's story, its standards and the words to know, in one place you can search.", view: "binder", target: SCREEN},
    {title: "The tutor", body: "Your team practises here: it asks about every card, story and standard, corrects them kindly and practises selling. It only teaches allergens from the card.", view: "tutor", target: SCREEN, tryIt: "Do the 2-minute round, like a new server would."},
    {title: "Your progress", body: "Your own quizzes and practice. You learn the menu the same way your team does.", view: "progress", target: SCREEN},
    ...(access.includes("library") ? [{title: "See what your team sees", body: "Settings › Preview as a server shows HEAT the way a server has it. The bar at the top takes you back.", view: "home", target: '#workspace-navigation [aria-controls="settings-options"]'} as TourStep] : []),
    replay,
    finish,
  ];

  return (manager ? managers : team)
    .filter(step => (!step.needs || step.needs.some(area => access.includes(area))) && !(demo && step.members))
    .map(({tryIt, ...step}) => sandbox && tryIt ? {...step, tryIt} : step);
}
