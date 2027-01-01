# System Architecture

## 1. Repository & Directory Structure
```text
research-topics/
├── index.html                 # Main semantic entry point + modals + print header
├── database.rules.json        # Version-controlled Firebase RTDB security rules
├── css/
│   └── style.css              # CSS variables, Light/Dark themes, responsive grid/table, @media print A4
├── js/
│   ├── config.js              # University header info & Firebase public project config
│   ├── utils.js               # Pure logic: Arabic normalization, bulk topic parser, validators (DOM-free)
│   ├── excel.js               # Pure OOXML .xlsx + ZIP Store + CRC32 generator (DOM-free)
│   ├── firebase-service.js    # Firebase Auth + RTDB subscriptions + atomic transactions
│   └── app.js                 # State store, DOM rendering, event handlers, Admin & Student workflows
├── tests/
│   ├── utils.test.mjs         # Unit tests via `node --test`
│   └── excel.test.mjs         # Binary .xlsx structure & XML validity tests via `node --test`
└── docs/                      # Engineering documentation & OpenCode session guides
```

## 2. Firebase Realtime Database Schema (`/platform`)
Isolated under `/platform` to avoid colliding with legacy `/bookings`.

```json
{
  "platform": {
    "activeRoundId": "r_2026_w02",
    "roundsMeta": {
      "r_2026_w02": {
        "id": "r_2026_w02",
        "title": "عنوان البحث",
        "course": "اسم المادة",
        "teamSize": 3,
        "allowNote": true,
        "noteRequired": false,
        "locked": false,
        "archived": false,
        "createdAt": "2026-12-31T18:00:00.000Z",
        "topics": ["Topic 1", "Topic 2"]
      }
    },
    "roundBookings": {
      "r_2026_w02": {
        "topic_1": {
          "students": ["Name 1", "Name 2", "Name 3"],
          "note": "شعبة أ",
          "bookedAt": "2026-12-31T18:05:00.000Z"
        }
      }
    }
  }
}
```

## 3. Security Model (`database.rules.json`)
- Replace `ADMIN_UID_HERE` with the real Firebase Auth UID before deploying rules.
- `activeRoundId` & `roundsMeta`: Public read, Admin-only write.
- `roundBookings/$roundId`: Public read, Admin full write.
- `roundBookings/$roundId/$topicId`:
  - Students may write **only if**:
    1. `!data.exists()` (slot is empty — prevents overwriting).
    2. `newData.exists()` (prevents deletion).
    3. Target round is neither `locked` nor `archived`.
    4. Payload contains `students` and `bookedAt`.
  - Admin (`auth.uid === ADMIN_UID`) has full edit/delete/reset control.

## 4. Storage Adapter Pattern (Offline Demo vs Live Firebase)
`firebase-service.js` exposes a unified adapter interface:
- `onAuthChange(cb)`
- `signInAdmin(email, password)` / `signOutAdmin()`
- `subscribeRoundsMeta(cb)` / `subscribeRoundBookings(roundId, cb)`
- `createRound(roundMeta, setAsActive)` / `setActiveRound(roundId)` / `updateRoundMeta(roundId, patch)` / `deleteRound(roundId)` (admin-only permanent removal of round metadata + bookings, with active-round fallback)
- `bookTopic(roundId, topicId, payload)` (atomic `runTransaction`)
- `updateBooking(roundId, topicId, payload)` / `cancelBooking(roundId, topicId)` / `resetRoundBookings(roundId)`

When `CONFIG.FIREBASE.apiKey` or `databaseURL` is empty, automatically activates `LocalStorage` Demo Adapter with identical behavior for offline testing.