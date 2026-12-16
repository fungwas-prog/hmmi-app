/**
 * The user guide (More → Guide): how to use each part of the app, step by step.
 * Topics carry the roles they are for, so each person sees theirs first.
 */
import type { IconName } from './icons.js';
import type { Role, Tab } from './roles.js';

export interface GuideTopic {
  id: string;
  icon: IconName;
  title: string;
  /** Who it is for: everyone, or these roles (Admins see all). */
  for: 'everyone' | Role[];
  steps: string[];
  tips?: string[];
}

export const GUIDE: GuideTopic[] = [
  {
    id: 'start',
    icon: 'hand',
    title: 'Getting started',
    for: 'everyone',
    steps: [
      'Open the app and tap “Sign in with Google”. Use the Gmail address the church has for you.',
      'The first time, the app links your account to your name on the church roll. If it says you are not linked yet, ask an Elder to give you app access.',
      'The tabs at the bottom (on a computer, on the left) open each part of the app. Everything else is under More.',
      'The dot at the top right shows whether your changes have reached the church’s records: green is sent, orange is waiting for the internet. Tap it to see what is waiting.',
    ],
    tips: [
      'The app works without the internet. What you do is kept on the phone and sent when you are online again.',
      'To add the app to your phone’s home screen, use the browser’s menu: “Add to Home screen” (Android) or Share → “Add to Home Screen” (iPhone).',
    ],
  },
  {
    id: 'home',
    icon: 'home',
    title: 'Home',
    for: 'everyone',
    steps: [
      'Home shows today: the service and who is on duty, today’s word (the reading and devotion), service notes, announcements and what is coming up.',
      'Read the study (on a service’s notes) opens the whole message as a page to read: jump between its parts, make the text bigger with A+, tap a Bible reference to read it, or Listen to have it read aloud. Back closes it.',
      'If something is waiting for you (an expense to approve, a visit to make, news on your request), it is listed under “Waiting for you”. Tap a line to go there.',
      'Tap a Bible reading (on Home, in notes, devotions or a study) to read it in a panel over the page; Close takes you back to where you were. “Open in the Bible” gives the whole chapter, with Back to your page.',
      'Birthdays coming up are shown. If yours is not there, tell the app your birthday (day and month only).',
    ],
  },
  {
    id: 'bible',
    icon: 'bible',
    title: 'Bible',
    for: 'everyone',
    steps: [
      'Choose the translation (KJV or BSB), then the book and chapter, or type a passage such as “John 3:16”.',
      'Tap or click verses to select them (several at once). Then Copy, Share (WhatsApp and others) or Read from there aloud. Tap a verse again to leave it out; Clear to start again.',
      'A A changes the text size. Read aloud reads verse by verse, into the next chapter; Pause and Resume start the verse again.',
      'Reading voice (at the bottom of the Bible) chooses the voice for the Bible and for studies. On the web you can download a more natural voice (Cori or Northern English), once, on Wi-Fi: it then reads even with no signal. In the Android app, more voices can be added in the phone’s settings under Text-to-speech.',
      'Character voices (Reading voice): the narrator, Jesus, God and each person who speaks are read in their own voice, in the KJV and the BSB. Download “Character voices” on the web for 109 natural voices.',
      'Save the Bible on your phone once (on Wi-Fi) to read it with no internet. On Wi-Fi the app does this by itself.',
    ],
  },
  {
    id: 'hymns',
    icon: 'hymns',
    title: 'Hymns',
    for: 'everyone',
    steps: [
      'Choose the hymn book, then type the number on the keypad and tap Open, or search by title or words.',
      '★ keeps a hymn in your favourites. Topics lists hymns by subject.',
      '▶ plays the tune; Present shows the words large for a projector.',
      'Save the music on the phone (Music on this phone) to play tunes with no internet.',
    ],
  },
  {
    id: 'care',
    icon: 'care',
    title: 'Care: prayer, help and visits',
    for: 'everyone',
    steps: [
      'Ask for prayer, practical help or a visit. Write a few words and send.',
      'Tick “Confidential” on a prayer request to share it with the Elders only.',
      'You see your requests and what the team has done about them.',
    ],
  },
  {
    id: 'care-team',
    icon: 'home',
    title: 'Care team: requests and visits',
    for: ['care', 'elder'],
    steps: [
      'Requests: take one (“I’ll handle it”), then mark it done with a short note.',
      'Visits & calls: “Who to visit” lists those who asked, were sick, are new or have missed weeks. Plan a visit with the day, time and who will go.',
      'A visit that needs money (transport, a funeral contribution, anything else, line by line) asks the Treasury in one expense request; things that are not money (a hamper, chairs, a tent) go to the Deacons.',
      'After the visit, tap Done and write how it went. Home reminds you the day before, and of visits not yet recorded.',
    ],
  },
  {
    id: 'library',
    icon: 'library',
    title: 'Library',
    for: 'everyone',
    steps: [
      'Notes: past sermon notes, readings and prayer points; search them.',
      'Devotions: the theme for the month and each day’s reading and devotion.',
      'Recordings, Videos and Documents: listen, watch and read what the Elders share.',
    ],
  },
  {
    id: 'writing',
    icon: 'writing',
    title: 'Your writing (and publishing devotions)',
    for: 'everyone',
    steps: [
      'Library → My writing → + New. Choose what you are writing (a devotional, a study…); it starts with an outline.',
      'Write as in a word processor: headings, bold, lists, quotes. 📖 Insert scripture puts in the verses for you.',
      'It saves as you type. It is yours alone until you tick “Share with the Elders”.',
      'Elders: open it in Workspace and tap 📢 Publish to make it a day’s devotion or the month’s theme. Everyone then sees it, with the writer’s name.',
    ],
    tips: ['Versions keeps earlier wording; bring any back. Print / PDF and ⬇ Word give a copy to keep.'],
  },
  {
    id: 'planner',
    icon: 'planner',
    title: 'Planner: events and funded projects',
    for: 'everyone',
    steps: [
      'An Elder starts an event or a project (+ New plan) from a template, or as a copy of an earlier plan, and names the Project lead. Any member on the roll can lead, with or without a church role.',
      'The Treasury can also start a project: + New project in the Planner, or “+ A new project…” when recording a gift in Finance (that gift is then the project’s first).',
      'The Project lead opens Team and adds people with a role: Moderator (the programme), Secretary (tasks), Budget officer (the whole budget), Budget contributor (adds and prices their own lines, e.g. the electricals), Project manager (the team and tasks), or any role with chosen rights.',
      'The lead decides who sees the plan: the team only, or the whole church, part by part (programme, tasks, budget).',
      'Moderators keep the run sheet: before the day, mark each item ✓ Ready once whoever leads it has confirmed; on the day, tick each item as it happens (the time is kept), add notes and add items as they come.',
      'Tasks are a tree: a task (Make programme, Advertise) with its items under it (Opening prayer, Radio), each with its resources (who), budget, time and a Confirmed tick; ＋ adds an item under one. The plan shows its % done from the completed tasks, and each task the % of its items.',
      'Tasks: tick yours when done. Budget: each line has an estimate, a quote (where the price is from; attach the quotation’s photo) and who buys it; Elders approve once it has both; the buyer taps Bought and adds the receipt and a photo.',
      'Send reminders gives each person on the app their list, and a message to copy for those who are not. Programme sheet prints the programme with the church’s logo; Elders publish it to Home.',
      'Projects (a roof, a borehole): the Budget shows gifts confirmed, waiting, paid out and still needed. The lead, Elders and the Treasury see each gift (never who gave).',
      'Ask Treasury on an approved budget line asks for money against it, up to the line. Follow your requests and add receipts under More → Expenses; Home tells you when one moves on.',
    ],
  },
  {
    id: 'checkin',
    icon: 'checkin',
    title: 'Check-In (ushers)',
    for: ['usher', 'deacon', 'elder'],
    steps: [
      'Choose the meeting, search the name and tap to check them in. Tap again within 10 seconds to undo.',
      'Something not in the list (a brick piling, a clean-up)? Choose “+ Add an activity…”, give its name and times, and take attendance for it. Planner events appear on their day by themselves.',
      'Family: after one person, tap Family to check in the rest of the household.',
      'Away: mark someone away with the reason (sick, travelling, funeral…).',
      '+ Member / Visitor adds someone new, with their details. “Known as” keeps how the church addresses them (Bana Ruth, Bashi Joel, Sr Mirriam) beside their own name, and search finds either. Untick “Check them in…” when you are only adding names.',
    ],
    tips: ['Check-In works with no internet; the dot turns green once everything has been sent.'],
  },
  {
    id: 'register',
    icon: 'register',
    title: 'Register',
    for: ['usher', 'deacon', 'elder'],
    steps: [
      'Each column is a week; ✓ came, an icon means away with a reason. Choose the meeting and how many weeks.',
      'The chart shows how many came each week and the trend. By family groups the household together.',
      '“Missed the last 3 weeks”: tap Ask visitation team to send a visit request.',
      'Print or save as PDF for a paper copy.',
    ],
  },
  {
    id: 'people',
    icon: 'people',
    title: 'People and families',
    for: ['usher', 'deacon', 'elder'],
    steps: [
      'Open a person to edit their details, photo and status. History shows every change.',
      'Names to check: a title alone (“Bana”), one name only (“Kalenga”) or “Bana / Bashi X” (the mother or father of X), each with who it might be. Open it and give the full name; if it is someone already on the roll, merge the two (Same person?). Ushers and Elders merge: the ushers keep the register.',
      'Families: create a family, add its members and their roles (head, spouse, child…).',
      '🌳 Family tree: add father, mother, husband or wife and children, across households. “Fill in the family tree from these roles” links a household in one tap.',
      'Elders: 📱 App access on a person gives them the app: their Google email and roles.',
    ],
  },
  {
    id: 'finance',
    icon: 'finance',
    title: 'Finance (Treasury)',
    for: ['treasurer'],
    steps: [
      'Record each gift as a receipt (member or giver, fund, amount, method). The app numbers receipts; send one on WhatsApp.',
      'Record the service collection by fund, with who counted and who checked it.',
      'The week shows what came in, what was paid out and the balance; the year view gives each member’s giving.',
      'A gift for a project: choose it under “For a project”, or start a new one there (with its Project lead). Once a second Treasurer approves the gift, the project shows it confirmed.',
    ],
  },
  {
    id: 'expenses',
    icon: 'expenses',
    title: 'Expense requests',
    for: ['usher', 'deacon', 'care', 'treasurer', 'elder'],
    steps: [
      'Expenses → + New request: what it is for, the amount and when it is needed. Add a photo of the quotation.',
      'The Treasurer recommends (or turns it down with a reason). Then an Elder approves (not the one who recommended). Then the Treasurer pays and marks it paid.',
      'You never review your own request. Home shows each step, and the app notifies you.',
      'Once paid: add the receipt and a photo of what was bought.',
    ],
    tips: [
      'A Project lead or Budget officer (with or without a church role) asks against an approved Planner budget line, and follows the request here.',
    ],
  },
  {
    id: 'deacons',
    icon: 'deacons',
    title: 'Deacons: the church’s things, and practical help',
    for: ['deacon', 'elder', 'treasurer'],
    steps: [
      'The asset register: everything the church owns, where it is and its condition, with photos. + Add item adds one.',
      '“Needs attention” lists what is broken or worn. Plan repair / replacement with what it will cost; Turn into cash request sends it to the Treasury; mark it Repaired or Replaced when done.',
      'Help requests come to the Deacons in Care: a member asking for practical help, or what a care visit needs that is not money (a hamper, chairs, a tent). Take one, then mark it done.',
      'In the Planner, a Deacon is often a Budget contributor: adds and prices their own budget lines (water, toilets, candles) for the Elders to approve.',
    ],
  },
  {
    id: 'messages',
    icon: 'messages',
    title: 'Messages after a service',
    for: ['elder'],
    steps: [
      'Choose the service and “Thank those who came” or “Check on members who missed”.',
      'Edit the message; {name} becomes each person’s first name.',
      'Tap WhatsApp beside each name: it opens with the message ready. A ✓ shows who has had it.',
    ],
  },
  {
    id: 'elders',
    icon: 'roles',
    title: 'Elders: notes, roles and the roster',
    for: ['elder'],
    steps: [
      'Home: + Service notes after each service; + Announcement; set who is on duty for the next service.',
      'In service notes, the big idea and key takeaways are optional. Programme and notes can be pasted as they are: headings, lists, quotes, times and Bible references are set out for reading.',
      'Roles: who serves in which department, and when their term ends. Where the app access a role needs is missing, tap “Give … access”.',
      'Devotions: set the theme for the month and plan the readings, one line per day.',
    ],
  },
  {
    id: 'admin',
    icon: 'admin',
    title: 'Admin',
    for: ['admin'],
    steps: [
      'Who has access: everyone with the app and their roles. Sign out phones: for a lost phone.',
      'View as: see the app as a role sees it.',
      'On the test copy only: 🧪 Sign in as someone, to test as them (e.g. how the Treasurer approves).',
      'Error log: problems on members’ phones. Meetings and finance categories are set here.',
    ],
  },
  {
    id: 'account',
    icon: 'account',
    title: 'Notifications, sign-out and a lost phone',
    for: 'everyone',
    steps: [
      'More → 🔔 Notifications → Turn on: announcements and anything waiting for you.',
      'Sign out and remove my data: before giving your phone to someone else.',
      'Lost your phone? Sign in on another and tap “Sign out on all my phones”: the lost one removes your data when it next goes online.',
    ],
  },
];

/** The help behind each page's “?”: the topics about that page, in order. */
export const PAGE_HELP: Record<Tab, string[]> = {
  home: ['home', 'start'],
  checkin: ['checkin'],
  register: ['register'],
  finance: ['finance'],
  expenses: ['expenses'],
  care: ['care', 'care-team'],
  people: ['people'],
  hymns: ['hymns'],
  bible: ['bible'],
  messages: ['messages'],
  deacons: ['deacons'],
  roles: ['elders', 'admin'],
  library: ['library', 'writing'],
  admin: ['admin'],
  planner: ['planner'],
  guide: ['start'],
  more: ['account', 'start'],
};

/** A page's help topics: those for this person first (a care-team topic only for the team). */
export function pageHelp(tab: Tab, roles: readonly Role[]): GuideTopic[] {
  const mine = (t: GuideTopic) =>
    t.for === 'everyone' || roles.includes('admin') || t.for.some((r) => roles.includes(r));
  const topics = (PAGE_HELP[tab] ?? ['start'])
    .map((id) => GUIDE.find((t) => t.id === id))
    .filter((t): t is GuideTopic => !!t);
  const shown = topics.filter(mine);
  return shown.length ? shown : topics.slice(0, 1);
}

/** Topics for this person: theirs first (by role), then the rest; filtered by a search. */
export function guideFor(roles: readonly Role[], q = ''): { mine: GuideTopic[]; other: GuideTopic[] } {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const match = (t: GuideTopic) => {
    const hay = [t.title, ...t.steps, ...(t.tips ?? [])].join(' ').toLowerCase();
    return words.every((w) => hay.includes(w));
  };
  const isMine = (t: GuideTopic) =>
    t.for === 'everyone' || roles.includes('admin') || t.for.some((r) => roles.includes(r));
  const found = GUIDE.filter(match);
  return { mine: found.filter(isMine), other: found.filter((t) => !isMine(t)) };
}
