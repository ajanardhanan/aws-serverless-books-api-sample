# Design: ISBN Validation & Duplicate Prevention (POST /books)

## Overview

This design adds two behaviors to the `CreateBook` Lambda (`src/books/create/index.ts`):

1. **ISBN validation** — a required, well-formed `isbn` (ISBN-10 or ISBN-13, check-digit
   verified), normalized to a canonical form before storage.
2. **Duplicate prevention** — a conditional `PutItem` that fails when a book with the same
   `isbn` already exists, mapped to an HTTP `409`.

The change is scoped to the `src/books/create` package and its tests. No change is needed
to `template.yml`, other Lambda packages, or the pipeline.

### Baseline recap (from code)

Current `handler` (simplified):

```ts
const book = JSON.parse(event.body);           // throws on bad JSON -> caught -> 500
const { isbn, title, year, author, publisher, rating, pages } = book;
const params = { TableName, Item: { isbn:{S:isbn}, ... year:{N: year.toString()} ... } };
await client.send(new PutItemCommand(params)); // unconditional: overwrites on duplicate
return { statusCode: 201, headers: {'Content-Type':'application/json'}, body: '' };
```

Problems: no validation (bad input incidentally 500s when `.toString()` hits `undefined`),
and unconditional write silently overwrites on duplicate ISBN.

## Architecture

No new components or services. The data flow stays: API Gateway → `CreateBook` Lambda →
DynamoDB (`${Stage}-books`, hash key `isbn`). The Lambda gains an input-validation step
and a conditional write.

```
event.body ──► parse JSON ──► validate isbn ──► build Item ──► PutItem (conditional)
                   │                │                               │
                  400              400                           201 / 409 / 500
             (invalid JSON)   (missing/malformed)        (ok / duplicate / other error)
```

## Components and Interfaces

### 1. ISBN validator (new local module)

A small, dependency-free module `src/books/create/isbn.ts`. Local validator chosen over an
npm package to satisfy Requirement 2.4 (no unjustified dependency) and keep the esbuild
bundle small.

```ts
// Returns the canonical normalized ISBN, or null if invalid.
export function normalizeIsbn(raw: unknown): string | null;
```

Behavior:
- Reject if `raw` is not a `string` (covers Req 1.2).
- Strip spaces and hyphens. Reject if the result is empty (covers Req 1.3).
- If 10 chars: validate ISBN-10 (first 9 digits, last char digit or `X`/`x`), verify the
  mod-11 check digit. Canonical form uppercases a trailing `x`.
- If 13 chars: validate ISBN-13 (all digits), verify the mod-10 check digit.
- Any other length / illegal characters / failing check digit → return `null`.
- On success, return the normalized string (digits only, `X` uppercased) — this canonical
  form is what gets stored and what duplicate detection keys on (Req 2.3).

Check-digit algorithms (standard):
- **ISBN-10:** sum(d[i] * (10 - i)) for i in 0..9 ≡ 0 (mod 11), where `X` = 10 in the last position.
- **ISBN-13:** sum(d[i] * (1 if i even else 3)) for i in 0..12 ≡ 0 (mod 10).

### 2. Handler changes (`index.ts`)

Insert validation and switch to a conditional write. Pseudocode:

```ts
async function handler(event: any): Promise<APIGatewayProxyResult> {
  // parse
  let book;
  try { book = JSON.parse(event.body); }
  catch { return badRequest('Request body is not valid JSON'); }   // Req 1.5

  // validate isbn
  const isbn = normalizeIsbn(book?.isbn);
  if (!isbn) return badRequest('A valid ISBN-10 or ISBN-13 "isbn" field is required'); // Req 1,2

  // build Item using the *normalized* isbn (Req 2.3); other fields unchanged
  const params = {
    TableName: process.env.TABLE || 'books',
    Item: { isbn: {S: isbn}, title: {S: title}, year: {N: year.toString()}, ... },
    ConditionExpression: 'attribute_not_exists(isbn)',             // Req 3.3
  };

  try {
    await client.send(new PutItemCommand(params));
    return { statusCode: 201, headers: {'Content-Type':'application/json'}, body: '' }; // Req 3.1 / 4.3
  } catch (e) {
    if (e instanceof ConditionalCheckFailedException) return conflict('A book with this ISBN already exists'); // Req 3.2/3.4
    return { statusCode: 500, headers: {}, body: '' };             // unchanged 500 (Req 3.4)
  }
}
```

Helpers:

```ts
function jsonError(statusCode: number, message: string): APIGatewayProxyResult {
  return { statusCode, headers: {'Content-Type':'application/json'}, body: JSON.stringify({ message }) };
}
const badRequest = (m: string) => jsonError(400, m);
const conflict   = (m: string) => jsonError(409, m);
```

Notes:
- The `year/rating/pages` `.toString()` calls remain on the non-isbn fields. Because those
  fields are out of scope (Req 5.1), a payload missing e.g. `publisher` still falls through
  to the existing `500` path (the `.toString()` on a missing numeric, or `{S: undefined}`
  marshalling, throws and is caught). This keeps the E2E "missing publisher → 500" test
  valid (Req 5.2). Field order: isbn validation happens first, so a request that is BOTH
  missing `isbn` AND missing `publisher` returns `400` (isbn checked first).
- `ConditionalCheckFailedException` is imported from `@aws-sdk/client-dynamodb` (SDK v3
  models it as a typed error class), satisfying the SDK-v3-only rule.

### 3. DynamoDB conditional write

`ConditionExpression: 'attribute_not_exists(isbn)'` makes the `PutItem` succeed only when
no item with that partition key exists. This is atomic server-side (Req 3.3), so two
concurrent creates of the same ISBN cannot both succeed — the loser gets
`ConditionalCheckFailedException`.

## Data Models

Book item in DynamoDB is unchanged except the `isbn` attribute now stores the **canonical
normalized** value:

| Attribute | Type | Notes |
|-----------|------|-------|
| isbn      | S    | **normalized** (digits only, `X` uppercased); partition key |
| title     | S    | unchanged |
| year      | N    | unchanged |
| author    | S    | unchanged |
| publisher | S    | unchanged |
| rating    | N    | unchanged |
| pages     | N    | unchanged |

Note on `GET /books`: `get-all` returns stored items as-is, so previously stored
non-normalized ISBNs (if any) are returned unchanged. Normalization applies going forward;
no data migration is in scope.

## Error Handling

| Condition | HTTP | Body | Calls PutItem? |
|-----------|------|------|----------------|
| Body not valid JSON | 400 | `{"message":"..."}` | no |
| `isbn` missing / non-string / empty / malformed / bad check digit | 400 | `{"message":"..."}` | no |
| Valid isbn, not existing | 201 | `""` | yes (succeeds) |
| Valid isbn, already exists | 409 | `{"message":"..."}` | yes (condition fails) |
| Other DynamoDB / runtime error | 500 | `""` | maybe |

This changes the baseline where bad input returned `500`; validation failures now return
`400`. The `500`-for-missing-non-isbn-field behavior is preserved.

## IAM / Infrastructure impact

None. A conditional `PutItem` uses the same `dynamodb:PutItem` action already granted by
the `DynamoDBWritePolicy` on `CreateBook` in `template.yml`. No new permissions, no
template change (Req 4.4). `AWS_SAM_LOCAL` endpoint switch and X-Ray capture are untouched
(Req 4.2).

## Testing Strategy

Unit tests (`src/books/create/tests/index.spec.ts`) extended, using `aws-sdk-client-mock`
+ mocha/chai to match existing style (Req 4.5):

1. **Existing "put a book" test** — update `buildBook()` to use a valid ISBN-13 (e.g.
   `9780262033848`) instead of `'1'`, and assert the stored `isbn` is the normalized value.
   (The current `'1'` would now be rejected — expected per strict validation.)
2. Valid ISBN, no existing item → `201`, `PutItemCommand` called once with
   `ConditionExpression: 'attribute_not_exists(isbn)'` and normalized isbn.
3. Missing `isbn` → `400`, `PutItemCommand` not called.
4. `isbn` not a string (number/null) → `400`, not called.
5. Empty/whitespace `isbn` → `400`, not called.
6. Malformed ISBN (wrong length / bad check digit, e.g. `9780262033849`) → `400`, not called.
7. Hyphenated/spaced valid ISBN (e.g. `978-0-262-03384-8`) → `201`, stored isbn normalized
   to `9780262033848`.
8. Duplicate ISBN: mock `PutItemCommand` to reject with `ConditionalCheckFailedException`
   → `409`.
9. Other DynamoDB error → `500` (preserve existing behavior).
10. Invalid JSON body → `400`.

A dedicated `isbn.spec.ts` may unit-test `normalizeIsbn` directly for edge cases (ISBN-10
with `X`, lowercase `x`, boundary lengths).

Verification commands (from `src/books/create`): `npm ci && npm test && npm run build && npm audit`.
Repo-level: `sam validate && sam build`. No pipeline/CDK change, so `cdk synth` only as a
regression sanity check (optional).

## Decisions & trade-offs

- **Local validator vs library:** chosen local to avoid a new runtime dependency and keep
  the bundle small; ISBN check-digit math is small and well-defined.
- **Conditional write vs read-then-write:** conditional write chosen for atomicity
  (Req 3.3); read-then-write has a TOCTOU race and costs an extra RCU.
- **Normalizing before store:** prevents `978-0-262-...` and `9780262...` from being
  treated as different books, which would defeat duplicate prevention (Req 2.3).
- **400 vs keeping 500:** returning `400` for client input errors is correct REST
  semantics and is an intentional, documented contract change from the baseline.
```