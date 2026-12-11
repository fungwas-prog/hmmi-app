# HMMI Activity Book 2.0

The church's check-in, register, finance, care, hymns and Bible app, rebuilt on
Firebase with a Svelte + TypeScript web app and a Capacitor Android app built
from the same code.

**Status: Phase 0 (Foundations).** Sign-in with roles, security rules, Cloud
Functions, the Android project and CI are in place. The screens themselves
arrive from Phase 1 (Check-In) onwards. See the
[Upgrade Blueprint](https://claude.ai/artifact/HrnTTdvbKf6NeGwiqoniwt).

This is the `v2` branch. `main` still holds Version 55, which GitHub Pages
serves to the church; nothing here changes it until cut-over.

## Layout

| Path                 | What it is                                                                  |
| -------------------- | --------------------------------------------------------------------------- |
| `src/`               | The web app (Svelte 5). `src/lib/` holds Firebase, sign-in and session code |
| `shared/roles.ts`    | Roles and what each unlocks, used by both the app and Cloud Functions       |
| `firestore.rules`    | Who may read and write what, enforced by the database                       |
| `functions/`         | Cloud Functions (TypeScript). `setAccess` links accounts and sets roles     |
| `android/`           | The Capacitor Android project (package `io.github.fungwasprog.hmmi`)        |
| `tests/unit/`        | Logic tests (Vitest)                                                        |
| `tests/rules/`       | Security rules tests (Firestore emulator)                                   |
| `tests/functions/`   | Sign-in with roles, end to end (Auth, Firestore and Functions emulators)    |
| `tests/e2e/`         | The real app in a browser (Playwright, against the emulators)               |
| `scripts/`           | The Sabbath freeze check for Live releases                                  |
| `.github/workflows/` | CI (every change) and Deploy (preview, Test, Live)                          |
| `docs/SETUP.md`      | One-time setup the owner does in Firebase, Google Cloud and GitHub          |

## Working on it

Needs Node 24 and Java 21 (for the Firestore emulator).

```bash
npm ci && npm ci --prefix functions
npm run emulators      # Auth, Firestore, Functions and the emulator UI on :4000
npm run dev            # the app on :5173, talking to the emulators
```

In development the app talks only to the emulators (project `demo-hmmi`), so
nothing touches real church data. To give yourself a role locally, sign in once
in the app, add a person in the emulator UI (`people/p-me` with a `name` and
`kind: "member"`), then:

```bash
FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 GCLOUD_PROJECT=demo-hmmi node functions/scripts/grant-admin.mjs you@example.com p-me
```

## Tests

```bash
npm test               # unit tests
npm run test:rules     # security rules on the Firestore emulator
npm run test:functions # setAccess on the Auth, Firestore and Functions emulators
npm run test:e2e       # the app in Chromium against the emulators
npm run lint && npm run check
```

## Roles

| Role           | Reads                                                                | Writes                                                                            |
| -------------- | -------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Member         | Own record, details and family; own attendance; published notices    | Own phone, email, address; own care requests                                      |
| Usher / Deacon | The roll, personal details, portraits, families, attendance          | Check-ins, away marks, people, details, families; requests passed on for visitors |
| Care team      | Care notes assigned to them; care requests that are not confidential | Care notes (append-only)                                                          |
| Treasurer      | Contributions; the roll (name, family, phone) and family names only  | Pending entries; approves others' entries                                         |
| Elder          | Everything except finance, including change history                  | Announcements, services, conflicts; grants Usher/Deacon/Care                      |
| Admin          | Everything                                                           | Settings, all roles                                                               |

The Treasury never sees personal details (contact, birth date, where people
come from, baptism, portraits), attendance or care requests. Ushers and
deacons never see finance.

Roles live on the sign-in token and are set only by the `setAccess` function.
Member sessions end after 30 days; Treasurer and Admin sessions after 7.
Approving money needs a sign-in within the last 10 minutes, by a different
Treasurer from the one who entered it.
