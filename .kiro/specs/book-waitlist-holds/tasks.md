# Implementation Plan: Book Waitlist & Pickup Reservation (Provider / RFC-2026-023)

Scoped to books-api. Provider/owner of holds. Provider ships before loans-api consumer.

- [x] 1. Holds library (`src/books/holds/holds-lib.ts`)
  - `listHolds`, `popHeadHold` (conditional delete of FIFO head), `assignOrRelease`
    (pop → HOLD_PENDING_PICKUP(heldFor, now+ttl) | AVAILABLE, version bump), `isExpired`,
    `maybeLazyExpire`. Shared by release, get-one, update-status.
  - _Requirements: 2.2, 2.3, 3.1, 3.2_

- [x] 2. Unit-test holds-lib
  - assignOrRelease head-present/empty; isExpired boundary; position math.
  - _Requirements: 2.2, 3.1_

- [x] 3. Join handler (`src/books/holds/join.ts`) — POST /books/{id}/holds
  - authz/id; 404 missing; lazy-expire; 409 if status != CHECKED_OUT; idempotent membership;
    PutItem hold; 201 { bookId, userId, position }.
  - _Requirements: 1.1–1.6, 3.1_

- [x] 4. Release handler (`src/books/holds/release.ts`) — POST /books/{id}/release
  - GetItem; 404; `assignOrRelease`; 200 { id, status, heldFor?, holdExpiresAt?, version }.
  - _Requirements: 2.1–2.5_

- [x] 5. Extend get-one + update-status
  - get-one: `maybeLazyExpire` then DTO with holdsCount and heldFor/holdExpiresAt when
    HOLD_PENDING_PICKUP.
  - update-status: add HOLD_PENDING_PICKUP to VALID; claim transition conditional on
    `status=HOLD_PENDING_PICKUP AND heldFor=:claimant` → CHECKED_OUT, clear hold fields.
  - _Requirements: 3.1, 4.1, 4.2, 4.3, 5.1, 5.2, 5.3, 5.4_

- [x] 6. Unit tests (join/release/get-one/update-status)
  - Per design Testing Strategy; existing update-status/get-one tests still pass.
  - _Requirements: 1–5_

- [x] 7. Wire template.yml
  - HoldsTable (PK bookId, SK createdAt); JoinHold + ReleaseBook functions & routes under
    /books/{id}; add HOLDS_TABLE + HOLD_TTL_HOURS env to the hold-aware functions;
    least-privilege policies.
  - _Requirements: 6.3, 6.4_

- [x] 8. Verify
  - new/changed packages: npm ci && test && build && audit; repo `sam build`.
  - _Requirements: 6.1_

- [ ] 9. (Optional, requires approval) Deploy provider + smoke test
  - checkout a book; join holds as two users; release → HOLD_PENDING_PICKUP for first;
    GET shows heldFor; simulate expiry → next read advances.
  - _Requirements: RFC §7_
