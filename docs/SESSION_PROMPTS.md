# OpenCode Agent Session Prompts

Use these prompts sequentially in OpenCode so each session builds cleanly and updates `docs/STATUS.md`.

---

## Session 1 — Foundation, Pure Logic & Automated Tests (Milestone 1)
> Read `docs/PRODUCT.md`, `docs/ARCHITECTURE.md`, `docs/DECISIONS.md`, and `docs/ROADMAP.md`.
> Implement Milestone 1:
> 1. Create `database.rules.json` matching the exact schema and security rules in `docs/ARCHITECTURE.md`.
> 2. Create `js/config.js` with university/department metadata (Arabic) and empty placeholder `FIREBASE` config ready to fill.
> 3. Create `js/utils.js` (DOM-free ES module) implementing:
>    - `normalizeArabic(text)` (whitespace collapse, `أإآ -> ا`, `ى -> ي`, `ة -> ه`, lowercase)
>    - `cleanName(text)` and `isValidFullName(name)` (>= 2 words, >= 5 chars)
>    - `parseBulkTopics(rawText)` (splits lines, removes empty lines, strips leading numbering/bullets like `1.`, `12 -`, `•`, `*`, `١.` while preserving internal text)
>    - `validateBookingPayload({ students, note, teamSize, allowNote, noteRequired, existingBookings, editingTopicId })` returning `{ valid, error }`
>    - `formatTimeLatin(iso)`
> 4. Create `js/excel.js` (DOM-free ES module) implementing `generateExcelBlob({ roundMeta, bookings })` using uncompressed ZIP (STORE) + CRC32 + OOXML styles (`rightToLeft="1"`, frozen header, dynamic columns for `teamSize` 1..6 and optional `allowNote`).
> 5. Create comprehensive tests in `tests/utils.test.mjs` and `tests/excel.test.mjs` using `node:test` and `node:assert/strict`.
> 6. Run `node --test` and fix any issues until 100% pass. Update `docs/ROADMAP.md` and `docs/STATUS.md`.

---

## Session 2 — Data Layer: Firebase + Local Demo Parity (Milestone 2)
> Read `docs/ARCHITECTURE.md` and `docs/STATUS.md`.
> Implement `js/firebase-service.js` exporting `createStorageService(firebaseConfig)`:
> - Detects whether `firebaseConfig.apiKey` and `databaseURL` are configured; if not, uses a full `LocalStorage` Demo Adapter supporting multi-rounds, `activeRoundId`, locking, archiving, and demo admin sign-in.
> - When configured, dynamically imports Firebase JS SDK `10.13.1` (`firebase-app.js`, `firebase-auth.js`, `firebase-database.js`).
> - Implements atomic `runTransaction` for `bookTopic` checking emptiness and error handling cleanly.
> - Ensure zero hardcoded secrets/passwords anywhere.
> Update `docs/ROADMAP.md` and `docs/STATUS.md`.

---

## Session 3 — UI, Styling, Print A4 & Dynamic App Logic (Milestone 3)
> Read `docs/PRODUCT.md`, `docs/ARCHITECTURE.md`, and `docs/STATUS.md`.
> Implement `index.html`, `css/style.css`, and `js/app.js`:
> 1. `css/style.css`: Clean modern RTL design, CSS custom properties for Light & Dark modes (`[data-theme="dark"]`), Card Grid view + Compact Table view, mobile bottom-friendly modals, and `@media print` A4 formal academic report layout (landscape or clean portrait hiding all interactive buttons/banners).
> 2. `index.html`: Semantic Arabic RTL layout with:
>    - Top status/lock/my-booking banners, Round Switcher dropdown (Active + Archived rounds), Theme toggle, View mode toggle (Cards / Table), Admin Login trigger.
>    - Modals: Booking Modal (dynamic `teamSize` inputs + Pre-submit Review step), Receipt Modal, Admin Auth Modal (Email/Password), New Round Modal (with Smart Bulk Paste + live topic count preview), Confirm Modal.
> 3. `js/app.js`: Wire everything cleanly with XSS-safe DOM creation (`textContent`, zero unsafe `innerHTML` with user data), live search/filtering, `.xlsx` download, `window.print()` official PDF trigger, and Toast notifications.
> 4. Run `node --test` to ensure tests still pass, and inspect for any syntax/import errors. Update `docs/ROADMAP.md` and `docs/STATUS.md`.

---

## Session 4 — QA Audit & Polish (Milestone 4)
> Perform a strict QA audit across all files in the project:
> - Verify all DOM IDs in `index.html` match `js/app.js` 100%.
> - Verify `TEAM_SIZE` edge cases (`1`, `2`, `3`, `5`) in both UI and `excel.js`.
> - Verify XSS safety (no user-supplied strings passed to `innerHTML`).
> - Verify `parseBulkTopics` handles mixed Arabic/English titles like `11. التكامل بين AutoCAD و Civil 3D` without stripping `3D` or breaking English words.
> - Run `node --test` and start a local static server to verify zero console errors or 404s.
> - Update `docs/STATUS.md` and `README.md` with clear deployment instructions.