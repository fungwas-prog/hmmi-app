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
  /** A short captioned video (in public/help/), shown above the steps. */
  video?: { src: string; poster: string; title: string; length: string };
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
      'The dot at the top right shows whether your changes have reached the church’s records: green is sent, orange is waiting for the internet, red means something needs your attention. Tap it to see what is waiting.',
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
      'Under the greeting are shortcuts to up to four screens that are not in the bar at the foot of a phone.',
      'Home shows today: the service and who is on duty, today’s word (the reading and devotion), service notes, announcements and what is coming up.',
      'Read the study (on a service’s notes) opens the whole message as a page to read: jump between its parts, make the text bigger with A+, tap a Bible reference to read it, or Listen to have it read aloud. Back closes it.',
      'The magnifying glass at the top searches the whole app: a name, a hymn number or its words, a verse (John 3:16), a planner card, or a receipt or request number. Tap what you want and it opens. You only find what you may open.',
      'If something is waiting for you (a request to approve, a visit to make, news on your request), it is listed under “Waiting for you”. Tap a line to go there.',
      'Tap a Bible reading (on Home, in notes, devotions or a study) to read it in a panel over the page; Close takes you back to where you were. “Open in the Bible” gives the whole chapter, with Back to your page.',
      'Birthdays coming up are shown. If yours is not there, tell the app your birthday (day and month only).',
      'If you have made a pledge, Home shows what you promised and what the Treasury has received towards it. Only you can see it.',
    ],
  },
  {
    id: 'bible',
    icon: 'bible',
    title: 'Bible',
    for: 'everyone',
    steps: [
      'Reading mode (beside A− A+, also on a hymn): while you scroll down through the words the bars are put away, so the page is only text; scroll up a little and they come back. It stays as you set it on this phone.',
      'Choose the translation (KJV or BSB), then the book and chapter, or type a passage such as “John 3:16”.',
      'Tap or click verses to select them (several at once). Then Copy, Share (WhatsApp and others) or Read from there aloud. Tap a verse again to leave it out; Clear to start again.',
      'A A changes the text size. Read aloud stays at the foot of the screen as you scroll: it starts from the verse in view and goes on into the next chapter; Pause and Resume start the verse again.',
      'The book, chapter and arrows stay at the top of the screen as you read. On a touch screen, swipe left for the next chapter and right for the one before.',
      'Voices (beside Read aloud) chooses the voice for the Bible and for studies. On the web you can download a more natural voice (Cori or Northern English), once, on Wi-Fi: it then reads even with no signal. In the Android app, more voices can be added in the phone’s settings under Text-to-speech.',
      'Character voices (under Voices): the narrator, Jesus, God and each person who speaks are read in their own voice, in the KJV and the BSB. Download “Character voices” on the web for 109 natural voices.',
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
    icon: 'care',
    title: 'Care team: requests and visits',
    for: ['care', 'elder'],
    steps: [
      'Requests: take one (“I’ll handle it”), then mark it done with a short note.',
      'Visits & calls: “Who to visit” lists those who asked, were sick, are new or have missed weeks. Plan a visit with the day, time and who will go.',
      'A visit that needs money (transport, a funeral contribution, anything else, line by line) asks the Treasury in one request for money; things that are not money (a hamper, chairs, a tent) go to the Deacons.',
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
      'Documents also lists past events and projects from the Planner: tap one for its programme as it ran, and what was learned.',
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
    title: 'Planner: planning an event or project',
    for: 'everyone',
    video: {
      src: '/help/planner.mp4',
      poster: '/help/planner.jpg',
      title: 'How to use the Planner',
      length: 'about 3 minutes, with a voice and captions',
    },
    steps: [
      'Everything is a card, and cards sit inside other cards: an event, its Programme, each item in it. Tap a card to open it. The line at the top says how much is done and paid; the label on each card says the one thing that matters most: Overdue, what is missing, money owed, Ready or Done.',
      'An Elder starts an event or a project (+ New event or project) and names who leads it; the Treasury can start a project. Details on the event changes its date, venue, theme and team.',
      '+ Add to… (at the foot of an open card): type a name and the type is guessed (a programme item, a person, a hire, a purchase, building work, a speaker, refreshments, a permit). Change it before adding if it is wrong. “Bulbs ×10” fills in the quantity.',
      'Tap a card to answer what it is missing there and then: who, how much, when, is this person coming. Details has the rest: payment, a money request, reminders, notes, photos and the team. Tick a card when it is done.',
      'Move (on an open card, beside Details): Up and Down change its place among the cards beside it; “Move into…” puts it inside another card, or at the top level, with everything in it. For those who keep the event or project.',
      'To sort out gathers everything missing, one job at a time (who needs someone, who is still to confirm, what needs a price), with the box to fill in beside each. Overdue / Reminders lists the dates, with a WhatsApp or SMS message ready. Options has the Programme, Transport, Approvals and View as.',
      'Team and access (on a card’s Details): whoever keeps the event’s team can set up a team on any card. Its lead sees and changes everything in that item; each member sees and edits only their own cards or everything, with or without money. “View as” shows the planner as that person sees it.',
      'Who is coming? (at the top of the Planner) lists everyone asked to be there, with all their jobs. Ask in the app tells those who have it on their phone; Ask on WhatsApp opens one message to the others. When they reply, tap Said yes or Said no once: it goes on all their cards. Home reminds each person of their own jobs.',
      'Give each programme item a start time: it ends when the next one starts, and an item with no time starts when the one before it ends. Programme lays out the programme items in time order to print. On the night it shows a countdown for the item running; tick each item off and add notes as you go.',
      'Want someone’s answer before counting on them? On the card’s Details, tick “Ask them first”: they are asked “Can you take this on?” under My jobs, and a No shows on the card as Declined.',
      'Options has more: Budget (each part’s cost, what is paid, what is left), Check on jobs (one WhatsApp message to each person asking “On track, or stuck?”) and Programme. On the night the Programme shows the item now, the next one, a countdown, and when the night will end at this rate; each item keeps how long it took.',
      'After the event, its Details asks three questions: what worked, what did not, what to do differently. “Use this again” copies the event for a new date with the same cards and people, nothing ticked or paid, its dates moved, and what was learned shown at the top.',
      'To write a programme quickly: Options, Programme, then “Write the programme”. Type or paste it one item a line, the way it is on paper: “19:00 - 20:00 Opening remarks - Br. Phiri”, or “Praise and worship until 20:30 - Ruth, Prudence”, or “First speaker (40 min)”. You see what will be added, with the times running on, before you add it.',
      'On a programme item, “+ Add the next item” adds the item that follows it. Items sit one after another under “Order of service”, never inside each other: that is what lets each start when the one before ends.',
      'After an event, the Planner asks whoever keeps it to close it: write what was learned, copy it for next time if it will be held again, then mark it done. Its papers are kept in the Library.',
    ],
  },
  {
    id: 'planner-jobs',
    icon: 'planner',
    title: 'Planner: your own jobs',
    for: 'everyone',
    steps: [
      'Helping rather than running it? The Planner opens on My jobs: your own cards, with large buttons to say you are coming and to mark a job done. If someone on a card cannot see it, whoever keeps the event’s team taps “Let them see their own cards” on the event’s Details.',
      'My jobs puts what needs you first: Overdue, Today, This week, Later. If you are asked “Can you take this on?”, answer “Yes, I’ll do it” or “No, I can’t”. In the way of something? Tap More, then “I’m stuck”, and say what; whoever keeps the event sees it under To sort out. On Mondays the morning reminder asks whether your jobs further off are still on track. A card that is yours takes new cards from there too (+ Add to…); Enter adds one and waits for the next.',
      'Help wanted (under My jobs): a card can ask for more people (People needed in all, on its Details). Anyone who can see it taps “Take a place”. Share on WhatsApp passes the request round. Changed your mind? More, then “Give up my place”, and it is open again.',
      'A list inside a card (Details, List): things to pack or steps to take, ticked as they are done, without a card for each. Type several separated by commas.',
      'Going to be away? (at the foot of My jobs, and under Options) Give the first and last day; a second trip can be added beside the first. Whoever plans an event on those days is told, on the event’s page and beside your name.',
      'WhatsApp messages sent from the Planner (a reminder, “are you coming?”, “how is it going?”, “we need people”) end with a link. Tapped, it opens the app at that card or event, once the person is signed in.',
    ],
  },
  {
    id: 'checkin',
    icon: 'checkin',
    title: 'Check-In (ushers)',
    for: ['usher', 'deacon'],
    steps: [
      'Choose the meeting, search the name and tap to check them in (or swipe the row to the right). Tap again within 10 seconds to undo.',
      'Something not in the list (a brick piling, a clean-up)? Choose “+ Add an activity…”, give its name and times, and take attendance for it. Planner events appear on their day by themselves.',
      'Phone numbers: “… numbers missing” at the top lists who still needs one, with those here now first. Ask, type it and tap Save.',
      'On a day with no service, Check-In shows the next service and the last one, with how many came. If a programme from the Planner is on that day, it is chosen for you (an overnight also the morning after). If nothing is scheduled, the page asks for the programme’s name; or tap a department that is meeting today.',
      'Someone with no number on the roll? After you check them in, tap “Add number” in the message at the bottom and type it.',
      'Family: after one person, tap Family to check in the rest of the household.',
      'Away: mark someone away with the reason (sick, travelling, funeral…).',
      '+ Member / Visitor adds someone new, with their details. If they may be on the roll already, the app shows who: tap Check in beside the name instead of adding them again. “Known as” keeps how the church addresses them (Bana Ruth, Bashi Joel, Sr Mirriam) beside their own name, and search finds either. Untick “Check them in…” when you are only adding names.',
      'The line under a name, and the message after a check-in, say what the rest of the app knows: a birthday today, that they said they would be away, or that they have not been seen for five weeks or more, so that you can greet them.',
      'At a Planner event, the line under a name also says what job they have (“Job: Sound desk”). It comes from the Planner, from two weeks before the event, and is brought up to date whenever whoever keeps the event has the Planner open. Only the names of jobs reach Check-In, never costs.',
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
      'The chart shows how many came each week and the trend (on a phone, tap Chart to open it). By family groups the household together.',
      '“Missed the last 3 weeks”: tap Ask visitation team to send a visit request.',
      'Print or save as PDF for a paper copy.',
      'A week someone said beforehand they would be away (I’m away, in the Planner) shows a faint travel mark, and they are left out of “Missed the last 3 weeks”.',
    ],
  },
  {
    id: 'people',
    icon: 'people',
    title: 'People and families',
    for: ['usher', 'deacon', 'elder'],
    steps: [
      'On a phone, a page’s main “+” button (+ Member / Visitor, + Receipt, + Raise a request, + Add item) floats at the bottom right.',
      '+ Member / Visitor adds someone new. If the name or number is on the roll already, the app shows who it may be: tap Open to use that record instead.',
      'Open a person to edit their details, photo and status. History shows every change.',
      'Names to check: a title alone (“Bana”), one name only (“Kalenga”) or “Bana / Bashi X” (the mother or father of X), each with who it might be. Open it and give the full name; if it is someone already on the roll, merge the two (Same person?). Ushers and Elders merge: the ushers keep the register.',
      'Families to suggest: people with no family yet who share a surname, or are linked in the family tree. Tick those who are one family and add them; tap “Not one family” to stop it being suggested on this phone.',
      'Families: create a family, add its members and their roles (head, spouse, child…).',
      '🌳 Family tree: add father, mother, husband or wife and children, across households. “Fill in the family tree from these roles” links a household in one tap.',
      'Elders: 📱 App access on a person gives them the app: their Google email and roles. Then tap Invite on WhatsApp to send them the link and the steps.',
      'No phone number: this choice above the list shows everyone who still needs one.',
      'A person’s page opens with “In the app”: where they serve, how often they have come lately, when they are away, their birthday, and (for Elders) their Planner jobs and the date of their last care visit. Giving is never shown there.',
    ],
  },
  {
    id: 'finance',
    icon: 'finance',
    title: 'Finance (Treasury)',
    for: ['treasurer'],
    video: {
      src: '/help/finance.mp4',
      poster: '/help/finance.jpg',
      title: 'Receipts, approvals and payments',
      length: 'about 2 minutes, with a voice and captions',
    },
    steps: [
      'Finance has four views: Overview, Receipts, Payments and Pledges. Overview shows what came in, what is still promised, what was paid out, cash in hand and what is free to approve.',
      'Receipts: record each gift (member or giver, fund, amount, method). The app numbers receipts; send one on WhatsApp. Record the service collection by fund, with who counted and who checked it: choose both names from the list.',
      'Every amount is confirmed by someone who did not record it: a second Treasurer here, or an Elder or either person named on the collection (Approvals › Money received, to confirm). Entries from other weeks that still wait are listed at the top of Receipts. If you enter an amount that is already recorded, the app stops you: approve the other Treasurer’s entry instead. Two Treasurers who each entered the same collection with no signal are paired when the phones are back online: the second entry counts as the approval, and the amount is counted once.',
      'The service follows the date you enter; on a day with no service it is the programme scheduled for that day, and if there is none you are asked for its name. If you choose one that is not held that day, the app says so and offers the right one.',
      'Payments: requests that are approved and waiting to be paid. Pay one only when the cash is there, with the method and reference. You never pay your own request.',
      'Pledges: + Pledge records a promise to give. A receipt recorded “Towards a pledge” counts against it once the receipt is confirmed.',
      'A gift for a project: choose it under “For a project”, or start a new one there (with its Project lead). Once the gift is confirmed, the project shows it.',
      'Entered something wrong? While your entry is still waiting to be confirmed, tap “Void my entry…” on it, give the reason, and enter it again correctly. Once it is confirmed it stays; a voided entry is kept on record but not counted.',
    ],
  },
  {
    id: 'expenses',
    icon: 'expenses',
    title: 'Approvals: asking for money',
    for: 'everyone',
    video: {
      src: '/help/finance.mp4',
      poster: '/help/finance.jpg',
      title: 'Receipts, approvals and payments',
      length: 'about 2 minutes, with a voice and captions',
    },
    steps: [
      'Approvals shows your own money requests and where each has got to. Elders and Treasurers see them all. For an event or project, ask from its card in the Planner (Details → Money request).',
      'Church workers also raise requests here. Approvals → + Raise a request: what it is for, the amount, the kind of expense and when it is needed. Type what it is for first: “fuel” chooses the kind of expense, and your department is filled in; change either if it is wrong. Add a photo of the quotation.',
      'The app says who must approve before you send it. A small amount (K500 or less, unless the Admin changed the limit) or a routine expense (fuel, transport refund, cleaning materials, airtime and data, stationery) goes straight to the Treasury. Raised by a Treasurer: another Treasurer approves. Anything else: the Elders (two, unless changed).',
      'Money received, to confirm: Elders, and anyone the Treasurer named as counting or verifying a collection, check the amount and tap Confirm. Who gave is not shown. If the amount is wrong, leave it and tell a Treasurer.',
      'No one approves their own request. An approval or payment waits until the cash in hand covers it. Home shows what is waiting, and the app notifies you.',
      'Once approved, the Treasurer pays it in Finance › Payments. Then add the receipt and a photo of what was bought.',
      'Declined one by mistake? For ten minutes afterwards, whoever declined sees “Undo the decline” on it: it goes back to waiting, exactly as it was.',
    ],
    tips: ['The Admin can change the limit, the routine list and the number of Elders (Approvals → Approval rules).'],
  },
  {
    id: 'cells',
    icon: 'cells',
    title: 'Cell meetings',
    for: 'everyone',
    steps: [
      'A cell is a small group for an area. It meets on its own day, at the homes of its families in turn. Under Cells you see your own cell: when it meets next and at whose home.',
      'An Elder sets up each cell: its name, the area it covers, its day and time, and a moderator and assistant. The Elder places people and whole families in it from the church roll. A person belongs to one cell.',
      'The moderator and assistant keep the cell. “Host homes” is the list of homes it meets at, in turn: after each meeting the app offers the next one. “Say where the next meeting is” tells the cell the date, the home and how to find it.',
      '“Take attendance” opens the meeting: tap each person who came, add any visitors by name, and write the prayer requests. Each tap is saved, with or without a signal. “Send the week’s report” passes it to the Elders.',
      'Who came, and the prayer requests, are seen only by the cell’s moderator and assistant and by the Elders. A member who has missed the last three meetings is marked in the Members list.',
      'The week’s lesson is at the top of Cells. An Elder posts it with “+ Post a lesson”: the title, the readings, the study, questions to talk over, prayer points, and notes for the moderators. Moderators see it as soon as it is posted, and the weeks ahead, to prepare; everyone else sees it from the Sunday its week begins. “Open the study” shows it in the reader, which can read it aloud.',
      'Elders see “The cells this week”: which cells have met and sent their report, how many came, and each cell’s prayer requests. A cell with nothing recorded in two weeks is marked.',
    ],
  },
  {
    id: 'deacons',
    icon: 'deacons',
    title: 'Deacons: the church’s things, and practical help',
    for: ['deacon', 'elder', 'treasurer'],
    steps: [
      'The asset register: everything the church owns, where it is and its condition, with photos. + Add item adds one.',
      '“Needs attention” lists what is broken or worn. Plan repair / replacement with what it will cost; Turn into money request sends it to the Treasury (it then goes through Approvals); mark it Repaired or Replaced when done.',
      'Help requests come to the Deacons in Care: a member asking for practical help, or what a care visit needs that is not money (a hamper, chairs, a tent). Take one, then mark it done.',
      'In the Planner, a Deacon is often on a card (water, toilets, candles): they fill in its details and tick it off, and can ask the Treasury for it from the card.',
      'An Elder can put a planned repair or replacement on a project in the Planner (Add to a project…): it becomes a card there with its cost and date. When something is to be hired or bought in the Planner, the card says what the church already has like it, from this list.',
    ],
  },
  {
    id: 'messages',
    icon: 'messages',
    title: 'Messages after a service',
    for: ['elder'],
    steps: [
      'It opens on the last service with attendance. Choose another date or service if you need to, then “Thank those who came” or “Check on members who missed”.',
      'Edit the message; {name} becomes each person’s first name, and {day} “today” or “on Saturday”.',
      'Tap WhatsApp beside each name: it opens with the message ready. A ✓ shows who has had it.',
      'Birthdays this week lists whose birthday falls in the next seven days, with a greeting ready to send on WhatsApp.',
      'With “Fit each message to the person and the gathering” ticked, each thank-you is written for that person: a first-time visitor is welcomed, someone back after a while is told they were missed, someone who had a job is thanked for it, and each is invited to the next meeting. A night of prayer and a day of work at church are thanked as what they were. Untick it to write your own words for everyone.',
      'Ushers can be let in to send the thank-you messages for a time: an Admin sets the end date in Admin, under Access. They see only “Thank those who came”.',
    ],
  },
  {
    id: 'elders',
    icon: 'roles',
    title: 'Elders: notes, roles and the roster',
    for: ['elder'],
    steps: [
      'Home: + Service notes after each service; + Announcement; set who is on duty for the next service. A new rota opens with names suggested from the department lists and earlier rotas, whoever served longest ago first: check them, change any, then save.',
      'After a service, Home lists what is left to do: write the notes, thank those who came, check on members who missed. Tap a line to do it; the list goes when all is done, or tap Hide this list.',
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
      'Invite, beside anyone who has not signed in yet: WhatsApp opens with the link and the steps, for you to send.',
      'View as: see the app as a role sees it.',
      'On the test copy only: 🧪 Sign in as someone, to test as them (e.g. how the Treasurer approves).',
      'Error log: problems on members’ phones. Meetings and finance categories are set here. Untick Check-In beside a meeting that has no attendance (the radio programme and counselling have none already).',
      'The theme for the year is shown to everyone at the top of Home. An Admin sets it there: “Set the theme…”, or “Change” beside it. A scripture can go with it. Under it is the theme for the month, which an Elder sets there, for this month or any of the eleven ahead; it is the same theme shown in Library, under Devotions.',
    ],
  },
  {
    id: 'account',
    icon: 'account',
    title: 'Notifications, sign-out and a lost phone',
    for: 'everyone',
    steps: [
      'More → Look: choose how the app looks on this phone (Classic, Light and airy, Warm and reverent, Bold and joyful). It changes at once and stays when you sign out.',
      'More → Notifications → Turn on: announcements and anything waiting for you. If something is still waiting at 07:00, you get one reminder that morning.',
      'Sign out: before giving your phone to someone else.',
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
  cells: ['cells'],
  roles: ['elders', 'admin'],
  library: ['library', 'writing'],
  admin: ['admin'],
  planner: ['planner-jobs', 'planner'],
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
  // The Planner's topic only while the Planner is on.
  const found = GUIDE.filter(match);
  return { mine: found.filter(isMine), other: found.filter((t) => !isMine(t)) };
}
