# Implementation Plan: Book Availability & Status (Provider / RFC-2026-021)

Scoped to books-api. Additive and backward compatible. Provider ships before the
loans-api consumer relies on it (RFC §4, Phase 1).

- [x] 1. Set availability defaults on book creation
  - In `src/books/create/index.ts`, add `status: {S:'AVAILABLE'}` and `version: {N:'0'}`
    to the `PutItem` Item. Change nothing else.
  - Update `tests/index.spec.ts` assertions to expect the two new attributes on the stored
    Item; confirm all existing create tests still pass.
  - _Requirements: 1.1, 1.2, 4.1_

- [x] 2. Add GET /books/{id} function
  - New package `src/books/get-one/` (package.json, tsconfig matching repo style).
  - `index.ts`: `GetItem` by `isbn = {id}`; 404 if absent; else 200 with
    `{ id, title, author, status, version }` applying read-time defaults
    (status→AVAILABLE, version→0).
  - Unit tests: existing (incl. a row missing status/version) → 200 + defaults; missing → 404.
  - _Requirements: 1.3, 2.1, 2.2, 2.3, 4.2, 4.4_

- [x] 3. Add PATCH /books/{id}/status function
  - New package `src/books/update-status/`.
  - `index.ts`: validate body `{status, expectedStatus}` (enum → else 400); conditional
    `UpdateItem` (`attribute_exists(isbn) AND (#s = :expected OR (attribute_not_exists(#s)
    AND :expected = :available)))`, `SET #s = :newStatus ADD #v :one`, `ReturnValues
    ALL_NEW`; on `ConditionalCheckFailedException` do a follow-up `GetItem` to return
    409 (exists) vs 404 (missing); other errors → 500.
  - Unit tests: happy path → 200 + asserts conditional expr and version increment;
    mismatch → 409; missing → 404; bad body/enum → 400; other error → 500.
  - _Requirements: 3.1–3.7, 1.3, 4.2, 4.3, 4.4_

- [x] 4. Wire both functions into template.yml
  - Add `GetBook` (public) → `GET /books/{id}` with `DynamoDBReadPolicy`.
  - Add `UpdateBookStatus` (CognitoAuth) → `PATCH /books/{id}/status` with
    `DynamoDBCrudPolicy` on `BooksTable`. Reuse existing `BooksApi` + `BooksTable`.
  - Keep esbuild `Metadata` blocks consistent with existing functions.
  - _Requirements: 3.1, 4.1, 4.3_

- [x] 5. Verify
  - Each new package: `npm ci && npm test && npm run build && npm audit`.
  - `create` package tests (updated) green.
  - Repo root: `sam build` succeeds.
  - _Requirements: 4.1, 4.2, 4.4_

- [ ] 6. (Optional, requires approval) Deploy provider to staging and smoke-test
  - `sam deploy` to `books-api-staging`; then: create a book → GET shows AVAILABLE;
    PATCH AVAILABLE→CHECKED_OUT → 200; repeat PATCH expected=AVAILABLE → 409; GET missing
    id → 404.
  - _Requirements: 2.1, 2.2, 3.3, 3.5, 3.7_
