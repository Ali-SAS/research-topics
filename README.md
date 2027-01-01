# Class Research & Report Booking Portal

A lightweight, mobile-first Arabic (RTL) portal for managing weekly and semesterly research/report topic bookings for a Computer Techniques Engineering cohort. It runs with **zero build tools** on **GitHub Pages** and uses **Firebase Authentication + Realtime Database** for live data, with a complete **LocalStorage Demo mode** for offline testing.

## Highlights

- Student booking without an account: card/table views, live search, available/booked filters, pre-submit review, atomic slot booking, copyable receipt, and a persistent per-round "My Booking" banner.
- Admin dashboard (Firebase Email/Password): dynamic round creation with smart bulk topic paste, lock/unlock, archive/unarchive, set active round, booking edit/cancel, reset bookings, permanent round deletion with active-round fallback, `.xlsx` export, and A4 print/PDF report.
- Light & Dark themes, Cairo typography, responsive layout, and a sanitized DOM (`textContent` only — no unsafe `innerHTML`).
- Public read / admin write security rules under an isolated `/platform` database path.

## Project Structure

```text
research-portal-v2/
├── index.html                 # Semantic RTL entry point, modals, print-only report
├── database.rules.json        # Firebase RTDB security rules (/platform)
├── css/
│   └── style.css              # Themes, card/table views, modals, A4 print report
├── js/
│   ├── config.js              # University metadata + public Firebase config
│   ├── utils.js               # Arabic normalization, bulk parser, validators
│   ├── excel.js               # OOXML .xlsx generator (STORE ZIP + CRC32)
│   ├── firebase-service.js    # Unified storage adapter (live Firebase / Demo)
│   └── app.js                 # State, DOM rendering, booking & admin workflows
├── tests/
│   ├── utils.test.mjs
│   ├── excel.test.mjs
│   └── firebase-service.test.mjs
└── docs/                      # Product, architecture, ADRs, roadmap, status
```

## Run Locally

Serve the project root with any static server (ES modules do not load from `file://` in most browsers):

```powershell
python -m http.server 8080
# or: npx serve .
```

Open `http://localhost:8080/`.

With the empty Firebase config, the portal starts in **Demo mode** automatically:

- First boot seeds one Arabic sample round (`teamSize: 3`, 5 topics, 1 booking) in `localStorage`.
- Demo admin login accepts **any valid email + any non-empty password** (offline simulation only; no secrets are stored in code).
- Data lives in this browser only. Clear site data / `localStorage` to reset the demo.
- The header mode badge shows `وضع تجريبي محلي` in Demo mode or `متصل بـ Firebase` in live mode.

## Automated Tests

```powershell
node --test
node --check js/app.js
node --check js/config.js
node --check js/utils.js
node --check js/excel.js
node --check js/firebase-service.js
```

The 57-test suite covers Arabic utilities, OOXML `.xlsx` generation for `teamSize` 1–6 with optional notes, and the full Demo Adapter (seeding, subscriptions/unsubscribe, auth, round CRUD, permanent round deletion with active-round fallback, atomic booking, array normalization, cross-tab sync, storage failures, admin override).

## Deployment

### 1. Create the Firebase project and Realtime Database

1. Create a project in the [Firebase Console](https://console.firebase.google.com/).
2. Go to **Build → Realtime Database → Create Database**, choose a region, and start in **locked mode**.
3. Copy the database URL shown (for example `https://<project-id>-default-rtdb.<region>.firebasedatabase.app`).

### 2. Enable Firebase Authentication for the Admin

1. Go to **Build → Authentication → Get started → Sign-in method** and enable **Email/Password**.
2. Under **Users**, create the class representative / admin account with an email and a strong password.
3. Copy that user's **UID** from the Users table — it replaces the rules placeholder in step 3.
4. Later, add your GitHub Pages domain (`<username>.github.io`) under **Authentication → Settings → Authorized domains**.

> Do **not** put the admin email/password in JS. Authentication is handled by Firebase and access is enforced by security rules.

### 3. Configure and Publish `database.rules.json`

1. Open `database.rules.json` and replace **every** occurrence of `ADMIN_UID_HERE` with the real Firebase Auth UID from step 2.
2. In the Firebase Console open **Realtime Database → Rules**, paste the updated JSON, and click **Publish**.
3. Or, if you use the Firebase CLI from the project root after selecting your Firebase project, add a `firebase.json` with a Realtime Database rule entry pointing to `database.rules.json`, then deploy:

```powershell
firebase deploy --only database
```

Rules summary:

- All reads/writes are denied by default outside the explicit rules below.
- `/platform/activeRoundId`, `/platform/roundsMeta`: public read, admin-only write.
- `/platform/roundBookings/$roundId`: public read, admin full write.
- `/platform/roundBookings/$roundId/$topicId`: students may write only when the slot is empty, the round exists, is neither locked nor archived, `students` is non-empty, and `bookedAt` is a string.
- Admin (`auth.uid === ADMIN_UID`) has full edit/delete/reset control.

### 4. Fill in `js/config.js`

Open `js/config.js` and update:

- `UNIVERSITY_INFO`: review the pre-filled Arabic metadata (university name, college name, department, academic year, and report title) and adjust it for your institution.
- `FIREBASE`: in the Firebase Console go to **Project settings → General → Your apps → Web app**, register/copy the web app config, and fill `apiKey`, `authDomain`, `databaseURL`, `projectId`, `storageBucket`, `messagingSenderId`, and `appId` (all placeholders are currently empty).

The web `apiKey` is a public project identifier, not a secret; security depends on Firebase Auth and the database rules. **Live mode activates only when both `apiKey` and `databaseURL` are non-empty.** If either is left empty, the portal stays in Demo mode.

### 5. Publish on GitHub Pages

1. Push these files to a GitHub repository (root of the `main` branch, or a `/docs` folder if you prefer).
2. In the repository go to **Settings → Pages**.
3. Under **Build and deployment** choose **Deploy from a branch**, select `main` and `/ (root)`, and save.
4. Wait for the workflow to finish, then open `https://<username>.github.io/<repository>/`.
5. Add `<username>.github.io` (and any custom domain) to Firebase **Authentication → Authorized domains**.
6. Confirm the header badge shows `متصل بـ Firebase`, then sign in as admin and run the smoke test below.

No build step, bundler, or `npm install` is required. All asset paths are relative so the portal works from a GitHub Pages subpath. Cairo is loaded from Google Fonts with `system-ui` fallback if offline.

## Post-Deployment Smoke Test

- [ ] Header shows the configured university/college and `متصل بـ Firebase` badge.
- [ ] Student: open an available topic, enter team names, review, confirm, and see the receipt + "My Booking" banner after reload.
- [ ] Student cannot book a second time on the same topic; locked/archived/non-active rounds are read-only.
- [ ] Admin: sign in via Firebase Email/Password, create a round with bulk-pasted topics (preview count matches), and set it active.
- [ ] Admin: lock/unlock, archive/unarchive, edit/cancel a booking, reset round bookings, and permanently delete a disposable test round (verify active-round fallback and the zero-rounds empty state).
- [ ] Admin: export `.xlsx` (opens in Excel with RTL layout), and print/save the official A4 report as PDF.
- [ ] In Firebase Console, confirm anonymous users cannot write to `/platform/roundsMeta` or overwrite an existing booking.

## Notes

- **Demo mode** is for local/offline evaluation only; use a configured Firebase project for real bookings.
- **Print/PDF** uses the browser print dialog (A4 landscape report with forced white paper/black text); enable "Background graphics" only if you want colored screen styles (the report is already black-and-white).
- **Clipboard** copy actions require a user gesture and browser clipboard permission; manual selection fallback is provided for the receipt.
- Live Firebase paths require your own project credentials and are therefore not exercised by the automated tests; the Demo Adapter mirrors the same interface.
- See `docs/STATUS.md`, `docs/ARCHITECTURE.md`, and `docs/DECISIONS.md` for implementation details and known manual checks.