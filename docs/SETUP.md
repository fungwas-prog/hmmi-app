# One-time setup (owner)

These steps need the church's Google and GitHub accounts, so they are done by
hand. Until they are done, CI still runs every test and builds a debug APK; the
deploy steps skip themselves with a notice.

## Addresses (from 14 December 2026)

- **The church's app (Live):** https://hmmi-activity-book.web.app
- **Test copy, for trying things out:** https://hmmi-activity-book-trial.web.app (Test project; shows a notice that nothing there reaches the church's records).
- **Old addresses, now sending people to the live app:** https://hmmi-activity-book-test.web.app (the `redirect` hosting target, `redirect-site/`) and Version 55's GitHub Pages address (the `main` branch). Both also clear the old app from phones that had it installed. Version 55's code is in the `v55-archive` branch.

## 1. Firebase projects

Create two projects in the [Firebase console](https://console.firebase.google.com):

| Alias  | Suggested project id      | Used for                           |
| ------ | ------------------------- | ---------------------------------- |
| `test` | `hmmi-activity-book-test` | Preview links and the Test channel |
| `live` | `hmmi-activity-book`      | The church's real app and data     |

Project ids are global; if one is taken, put the id you got in `.firebaserc`
and in `.github/workflows/deploy.yml` (`projectId:`).

In **each** project:

1. **Firestore**: create the database (Standard edition, Native mode,
   database id `(default)`) in location **`africa-south1` (Johannesburg)**,
   the closest to Lusaka. It cannot be changed later. Cloud Functions are
   already set to the same region (`functions/src/index.ts`,
   `VITE_FUNCTIONS_REGION`). Start in production mode: the deploy replaces
   the rules with `firestore.rules`.
2. **Authentication**: enable the Google provider. Under Settings, Authorized
   domains, add the app's domain if you use a custom one.
3. **Upgrade to the Blaze plan** (needed for Cloud Functions) and, in Google
   Cloud Billing, create a **budget alert at USD 5**.
4. **Web app**: Project settings, Your apps, add a Web app. Copy its config.

## 2. App config files

Copy `.env.example` to `.env.hmmi-test` and `.env.hmmi-live`, fill each with
its project's web config, and commit both. These values are not secret;
access is controlled by the security rules.

## 3. Android (native Google sign-in)

Done for test builds: the Android app is registered in both projects, the
per-build `google-services.json` files are committed
(`android/app/src/debug` = Test, `android/app/src/release` = Live), and test
builds are signed with a fixed key in the repository (`android/debug.keystore`),
whose fingerprints the Test project knows. A test APK from CI signs in with
Google against the Test project.

Release builds: done. The SHA-1 and SHA-256 of `hmmi-release.jks` (alias `hmmi`,
SHA-1 `F7:82:7D:58:…:B2:CD`, SHA-256 `7E:C0:5D:…:24:57`) are registered with the
Android app in the Live project, and `android/app/src/release/google-services.json`
holds the Android sign-in client. The current Play bundle is version code 1, signed
with the same key, so 2.0 (version codes from 2,000,000) installs over it.

Still needed when the app goes on Google Play: with Play App Signing, Google signs
the installed app with its own key. Add that key's SHA-1 (Play Console > Test and
release > App integrity) to the Live project's Android app, then download
`google-services.json` again into `android/app/src/release/`.

### Play bundle (closed test and later releases)

The Play bundle talks to the **Live** project: Google allows each signing-key
fingerprint for this package in one Firebase project only, and the release key's
belongs to Live. So a Play build can sign in only against Live.

1. Build it unsigned: push `v2` to the `play-bundle` branch
   (`git push origin v2:play-bundle`). The "Play bundle" workflow attaches
   `hmmi-2.0.0-beta.N-unsigned.aab` to a draft release (visible only to people with
   access to the repository). Version codes start at 2,100,000.
2. Sign it with the upload key, off GitHub, so the key never leaves you:

   ```bash
   jarsigner -keystore hmmi-release.jks -sigalg SHA256withRSA -digestalg SHA-256 \
     hmmi-2.0.0-beta.N-unsigned.aab hmmi
   ```

3. Play Console > Test and release > Testing > Closed testing: create a release,
   upload the signed bundle, add the testers' email addresses, and roll out.
4. After the first upload: Play Console > Test and release > App integrity >
   App signing key certificate: add its SHA-1 to the Live project's Android app
   (Firebase console > Project settings > Your apps), or Google sign-in fails on
   phones that installed from Play.

2.0 needs Android 8.0 or newer (Capacitor 9). The current app (version code 1)
runs on Android 7.0 and up: phones on Android 7.x keep it and do not get 2.0.

## 4. GitHub

Repository **secrets** (Settings, Secrets and variables, Actions):

| Secret                          | Value                                                           |
| ------------------------------- | --------------------------------------------------------------- |
| `FIREBASE_SERVICE_ACCOUNT_TEST` | JSON key of a service account in the Test project (roles below) |
| `FIREBASE_SERVICE_ACCOUNT_LIVE` | The same, for the Live project                                  |
| `HMMI_KEYSTORE_BASE64`          | `base64 -w0 hmmi-release.jks`                                   |
| `HMMI_KEYSTORE_PASSWORD`        | The keystore password                                           |
| `HMMI_KEY_ALIAS`                | The key alias inside it                                         |
| `HMMI_KEY_PASSWORD`             | The key password                                                |

Service account roles: Firebase Admin, Cloud Functions Admin, Service Account
User, Artifact Registry Administrator, Cloud Build Editor (needed to deploy
functions).

Live releases are blocked from Friday 18:00 to Saturday 21:00, Lusaka time
(`Africa/Lusaka`, taken from Version 55). To use another zone, set the
repository variable `CHURCH_TZ`.

**Environments**: create `test` and `live`; give `live` required reviewers so
a release to Live needs a second person's approval.

**Branch protection** on `v2`: require the CI checks to pass.

**Branches.** Until cut-over, 2.0 lives on the `v2` branch. `main` keeps
serving Version 55 on GitHub Pages and must not be changed. At cut-over
(Phase 5), `v2` becomes the default branch and Pages is redirected.

## 5. The first Admin

Nobody can grant roles until there is an Admin. After the first deploy:

1. Sign in to the Live app once with your Google account.
2. In the Firestore console, create `people/<your-person-id>` with `name` and
   `kind: "member"` (the migration in Phase 3 brings everyone else).
3. With a service account key for the Live project:

```bash
npm --prefix functions run build
GOOGLE_APPLICATION_CREDENTIALS=/path/to/key.json GCLOUD_PROJECT=hmmi-activity-book node functions/scripts/grant-admin.mjs you@example.com <your-person-id>
```

4. Sign out and in again. From then on, roles are granted in the app.

## Releasing and rolling back

- Every pull request gets a 7-day preview link (Test project).
- Pushing or merging to `v2` deploys to Test.
- Live: after each Test deploy from `v2`, the Deploy workflow's Live job waits for
  a reviewer of the `live` environment. Approve it in the run's page (Review
  deployments) to release rules, functions and the web app to Live; leave it to skip.
  It refuses during the Sabbath freeze (Friday 18:00 to Saturday 21:00, church time).
- Roll back the web app: in the Firebase console, Hosting, Release history,
  choose the previous release and Rollback. From a terminal, one command
  re-releases an earlier version (its id is in the release history):

```bash
npx firebase hosting:clone hmmi-activity-book@<previous-version-id> hmmi-activity-book:live
```

## Shadow Sabbaths (Phase 5)

Live holds the church's data (copied from the Sheet on 12 December 2026, every
total checked). On two Sabbaths, two or three ushers record attendance in 2.0
while the usual ushers use Version 55. After each Sabbath:

1. Download the Sheet again (File > Download > Microsoft Excel).
2. Compare the day's rolls:

   ```bash
   npm --prefix functions run build
   GCLOUD_PROJECT=hmmi-activity-book node functions/scripts/compare-roll.mjs <export.xlsx> <YYYY-MM-DD>
   ```

   It lists, service by service, anyone only in Version 55, only in 2.0, or present in
   one and away in the other. The gate is two Sabbaths that match.

Do not run `migrate-sheet.mjs` on Live during the shadow weeks: it would write
Version 55's marks over the ones the ushers made in 2.0.

## Before 2.0 ships (from the blueprint)

- Rotate the Version 55 signing secret now; it is readable in script versions 1–48.
- Move `hmmi-release.jks` to safe storage, with one offline copy.
