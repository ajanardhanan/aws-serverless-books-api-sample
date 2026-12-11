# Implementation Plan: Book Quarantine (Consumer / RFC-2026-022)

Scoped to books-api. Consumer of `BookQuarantineRequested`; owns the bus + rule. Deploy
before the loans-api producer emits (RFC §4 consumer-first).

- [x] 1. Accept QUARANTINED in update-status
  - Add `QUARANTINED` to the `VALID` set in `src/books/update-status/index.ts`.
  - Add a unit test: `QUARANTINED` accepted (200) via conditional update; invalid value
    still 400. Existing update-status tests unchanged.
  - _Requirements: 1.1, 1.2, 1.3, 1.4_

- [x] 2. Quarantine event handler (`src/books/quarantine/`)
  - New package (package.json, tsconfig matching repo style).
  - `events.ts`: injectable EventBridge wrapper emitting `BookQuarantined` (source books.api).
  - `index.ts`: EventBridge-triggered handler — dedup PutItem on `eventId`
    (`attribute_not_exists`) → on duplicate return no-op; else set book `QUARANTINED`
    (tolerate missing book), then emit `BookQuarantined`.
  - _Requirements: 2.3, 3.1–3.5, 4.1, 4.2, 5.1_

- [x] 3. Unit tests for the handler
  - first event (audit + quarantine + emit once); duplicate (no update, no emit); missing
    book (no throw); transient audit error (throws for retry). `aws-sdk-client-mock`.
  - _Requirements: 3.1, 3.3, 3.4, 4.2, 5.3_

- [x] 4. Wire template.yml
  - `QuarantineBus` (EventBus; output Name + Arn), `QuarantineAuditTable` (PK eventId),
    `QuarantineBook` function with EventBridge rule event source
    (`source: loans.api`, `detail-type: BookQuarantineRequested`) on the bus.
  - Least-privilege policies: BooksTable CRUD, AuditTable write, scoped PutEvents to the bus.
  - _Requirements: 2.1, 2.2, 5.2_

- [x] 5. Verify
  - quarantine + update-status packages: `npm ci && npm test && npm run build && npm audit`.
  - Repo root: `sam build`.
  - _Requirements: 5.1, 5.3_

- [ ] 6. (Optional, requires approval) Deploy consumer first, then end-to-end
  - Deploy books-api (bus/rule live) before enabling the loans-api producer; damaged return
    → book QUARANTINED within seconds; redelivery is a no-op; a subsequent POST /loans for
    that book → 409.
  - _Requirements: RFC §7_
