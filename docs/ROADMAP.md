# Implementation Roadmap

## Milestone 1: Foundation, Pure Logic & Tests
- [x] Create `js/config.js` and `database.rules.json`.
- [x] Implement `js/utils.js` (Arabic text normalization, full name validation, duplicate detection, smart bulk PDF topic parser, Latin timestamp formatter).
- [x] Implement `js/excel.js` (dynamic `.xlsx` generator supporting `teamSize` 1..6 and optional notes).
- [x] Write `tests/utils.test.mjs` and `tests/excel.test.mjs` and verify all pass via `node --test` (34 tests at Milestone 1 completion).

## Milestone 2: Data Layer (Firebase + Demo Mode)
- [x] Implement `js/firebase-service.js` with full Firebase SDK v10.13.1 integration (`app`, `auth`, `database`), lazy dynamic imports and atomic `runTransaction` booking.
- [x] Implement full `LocalStorage` Demo Adapter parity (multi-round + lock/archive + fake demo admin + first-boot Arabic seed + cross-tab `storage` event sync).
- [x] Write `tests/firebase-service.test.mjs` covering Demo Adapter seeding, subscriptions/unsubscribe, auth, admin guards, CRUD, atomic booking, array normalization, cross-tab sync and storage failures (full suite now 57/57 passing).
- [x] Permanent round deletion: `deleteRound(roundId)` with admin guard, `ROUND_NOT_FOUND`, metadata + bookings removal, active-round fallback (newest non-archived → any remaining → null), subscriber notifications, admin toolbar button + custom confirm warning, localStorage receipt cleanup, and zero-rounds empty-state recovery.

## Milestone 3: UI, Styling, Print A4 & Dynamic Admin Panel
- [x] Build `index.html` and `css/style.css` (Light/Dark themes, responsive Cards + Table views, mobile bottom-sheet modals at 92dvh with 16px inputs, A4 landscape formal print report).
- [x] Implement `js/app.js`:
  - [x] Round switcher / Archive selector with active vs archived marking and clean per-round bookings subscription switching.
  - [x] Student booking flow with Pre-Submit Confirmation screen, Receipt modal, persistent per-round My Booking banner and clear Arabic error mapping.
  - [x] Admin Login modal (with Demo-mode guidance) + Admin Round Creator with Smart Bulk Paste live preview + count.
  - [x] Admin controls: Lock/Unlock round, Archive/Unarchive round, Set Active, Edit/Cancel booking, Reset bookings with custom confirm, Export `.xlsx`, Print/PDF, Copy formatted list, Sign out.
- [x] Run `node --test` (52/52 passing), `node --check js/app.js`, and browser QA via local HTTP server.

## Milestone 4: Verification & Deployment Checklist
- [x] Run `node --test` after final edits (57/57 passing) and `node --check` on all JS files.
- [x] Serve locally and QA Student + Admin + Light/Dark + Mobile 360px + print report DOM/CSS + `.xlsx` download.
- [x] Write `README.md` with Firebase Auth, `database.rules.json`, `js/config.js`, and GitHub Pages deployment steps.
- [x] Final QA audit complete — **100% of project milestones completed**. Real deployment values (university names, public Firebase config, and the admin UID replacing `ADMIN_UID_HERE`) are intentionally left for the user and documented in `README.md`; no secrets are committed.