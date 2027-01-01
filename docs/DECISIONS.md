# Architecture Decision Records (ADRs)

## ADR-001: Zero-Build Vanilla ES Modules for Frontend
- **Decision:** Use native browser ES Modules (`<script type="module">`) and plain CSS without React, Vite, or Webpack.
- **Reason:** Guarantees zero build failures, trivial deployment to GitHub Pages subpaths, instant load on slow mobile connections, and easy inspection.

## ADR-002: Firebase Auth + Granular RTDB Rules instead of Client PIN
- **Decision:** Remove all hardcoded passwords/PINs from JS. Authenticate the Admin via Firebase Email/Password Auth and enforce permissions in `database.rules.json`.
- **Reason:** Any string inside frontend JS is visible via DevTools Network/Sources. `firebaseConfig.apiKey` is a public project identifier; security rests on Google-verified JWT tokens and server rules.

## ADR-003: Separate `roundsMeta` and `roundBookings` Nodes
- **Decision:** Store round definitions separately from bookings per `roundId`.
- **Reason:** Prevents downloading 4 years of historical bookings on page load; allows locking/archiving rounds cleanly via rules; prevents students from tampering with topic lists or `teamSize`.

## ADR-004: Pure JS OOXML (`.xlsx`) Generator (ZIP Store) over CSV
- **Decision:** Generate real `.xlsx` files client-side using uncompressed ZIP (method 0) + CRC32 + OOXML XML sheets.
- **Reason:** Arabic Windows Excel uses `;` as CSV list separator, breaking comma-separated CSVs into a single column. Native `.xlsx` guarantees RTL direction, frozen headers, styled status cells, and exact column widths everywhere.

## ADR-005: `node --test` for Zero-Dependency Automated Testing
- **Decision:** Isolate pure logic (`utils.js`, `excel.js`) from DOM APIs and test using Node.js built-in test runner (`node --test tests/*.test.mjs`).
- **Reason:** Allows AI agents and developers to verify Arabic normalization, bulk parsing, and binary `.xlsx` generation deterministically without installing external packages.