# One-time setup (owner)

These steps need the church's Google and GitHub accounts, so they are done by
hand. Until they are done, CI still runs every test and builds a debug APK; the
deploy steps skip themselves with a notice.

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

In each project, add an Android app with package `io.github.fungwasprog.hmmi`
and these SHA-1 fingerprints:

- the release key: `keytool -list -v -keystore hmmi-release.jks`
- Google Play's app signing key (Play Console, App integrity), once the app is on Play.

Download its `google-services.json` (from the Live project) and store its
whole contents as the GitHub secret `GOOGLE_SERVICES_JSON`. It is never
committed.

## 4. GitHub

Repository **secrets** (Settings, Secrets and variables, Actions):

| Secret                          | Value                                                           |
| ------------------------------- | --------------------------------------------------------------- |
| `FIREBASE_SERVICE_ACCOUNT_TEST` | JSON key of a service account in the Test project (roles below) |
| `FIREBASE_SERVICE_ACCOUNT_LIVE` | The same, for the Live project                                  |
| `GOOGLE_SERVICES_JSON`          | Step 3                                                          |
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
- Live: Actions, Deploy, Run workflow (from `v2`).
- Roll back the web app: in the Firebase console, Hosting, Release history,
  choose the previous release and Rollback. From a terminal, one command
  re-releases an earlier version (its id is in the release history):

```bash
npx firebase hosting:clone hmmi-activity-book@<previous-version-id> hmmi-activity-book:live
```

## Before 2.0 ships (from the blueprint)

- Rotate the Version 55 signing secret now; it is readable in script versions 1–48.
- Move `hmmi-release.jks` to safe storage, with one offline copy.
