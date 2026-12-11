# Implementation Plan: ISBN Validation & Duplicate Prevention (POST /books)

Scope is limited to `src/books/create` and its tests. No changes to `get-all`,
`create-pre-traffic`, `pipeline`, or `template.yml`.

- [x] 1. Add the ISBN validator module
  - Create `src/books/create/isbn.ts` exporting `normalizeIsbn(raw: unknown): string | null`.
  - Reject non-string input; strip spaces and hyphens; reject empty/whitespace-only.
  - Validate ISBN-10 (9 digits + digit-or-`X` check char, mod-11 check) and ISBN-13
    (13 digits, mod-10 check); reject any other length / illegal chars / failing check digit.
  - On success return the canonical normalized form (digits only, trailing `x` uppercased to `X`).
  - _Requirements: 1.2, 1.3, 2.1, 2.2, 2.3, 2.4_

- [x] 2. Unit-test the validator directly
  - Create `src/books/create/tests/isbn.spec.ts` (mocha/chai) covering: valid ISBN-13,
    valid ISBN-10 with digit check, valid ISBN-10 with `X` and lowercase `x`, hyphenated
    and spaced inputs (assert normalized output), and invalid cases (empty, non-string,
    wrong length, bad check digit).
  - _Requirements: 2.1, 2.2, 2.3_

- [x] 3. Add JSON error helpers and wire ISBN validation into the handler
  - In `src/books/create/index.ts` add `jsonError(statusCode, message)` plus `badRequest`
    and `conflict` helpers (body `{ "message": ... }`, `Content-Type: application/json`).
  - Wrap `JSON.parse(event.body)` so invalid JSON returns `400` (not `500`).
  - After parse, call `normalizeIsbn(book?.isbn)`; on `null` return `400` and do NOT call
    `PutItemCommand`. Use the normalized ISBN when building the `Item`.
  - Keep non-isbn fields and their current handling unchanged.
  - _Requirements: 1.1, 1.2, 1.3, 1.5, 1.6, 2.3, 5.1_

- [x] 4. Make the write conditional and map duplicates to 409
  - Add `ConditionExpression: 'attribute_not_exists(isbn)'` to the `PutItemCommand` params.
  - Import `ConditionalCheckFailedException` from `@aws-sdk/client-dynamodb`; in the catch
    block return `409` when that specific error is caught, otherwise keep the existing `500`.
  - Preserve the `201` success response byte-for-byte.
  - _Requirements: 3.1, 3.2, 3.3, 3.4, 4.3_

- [x] 5. Update and extend the handler unit tests
  - In `src/books/create/tests/index.spec.ts`, update `buildBook()` to a valid ISBN-13
    (`9780262033848`) and assert the stored `isbn` is the normalized value and that
    `ConditionExpression: 'attribute_not_exists(isbn)'` is present on the call.
  - Add cases: missing isbn → 400 (no PutItem); non-string isbn → 400; empty/whitespace
    isbn → 400; malformed isbn / bad check digit → 400; hyphenated valid isbn → 201 with
    normalized stored value; duplicate (mock reject with `ConditionalCheckFailedException`)
    → 409; other DynamoDB error → 500; invalid JSON body → 400.
  - _Requirements: 1.1, 1.2, 1.3, 1.5, 2.2, 2.3, 3.1, 3.2, 3.4, 4.5_

- [x] 6. Verify the package and SAM build
  - From `src/books/create`: `npm ci && npm test && npm run build && npm audit`.
  - From repo root: `sam validate` and `sam build`.
  - Confirm no `template.yml` / IAM change was needed (conditional PutItem uses existing
    `dynamodb:PutItem`), consistent with the design.
  - _Requirements: 4.1, 4.2, 4.4_

- [x] 7. (Optional, requires approval) Validate against the deployed staging stack
  - Only if you want a live check against `books-api-staging`: deploy the updated function
    and exercise `POST /books` for a new ISBN (201), a duplicate (409), and a malformed
    ISBN (400) using the existing Cognito test user flow.
  - _Requirements: 3.1, 3.2, 1.2_
