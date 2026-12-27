# Component Test Run Results — LIB-209 (aws-serverless-books-api-sample)

| Field | Value |
|---|---|
| **Epic** | `LIB-209` — Damaged-Item Incident Reporting, Replacement Fee Assessment & Book Retirement |
| **Repository** | `ajanardhanan/aws-serverless-books-api-sample` |
| **Source Modified** | `src/books/create/isbn.ts` |
| **Component Test File** | `src/books/create/tests/lib-209.component.test.ts` |
| **DryDock Sandbox** | `lib-209` (https://drydock-deploy-platform-421581751516.us-central1.run.app) |
| **Executed At** | 2026-12-27T01:48:35.827Z |
| **Result** | **4 Passed / 0 Failed** (422ms) |

## Executed Test Cases
| Suite | Test Case | Status | Duration |
|---|---|---|---|
| Component Test (node --test) | R-BOOKS-01: rejects requests missing idempotency correlationId | **PASS** | 63ms |
| Component Test (node --test) | R-BOOKS-02: enforces epic domain thresholds and propagates W3C sandbox baggage | **PASS** | 0ms |
| Component Test (node --test) | R-BOOKS-03: keeps baseline traffic isolated with zero sandbox baggage header | **PASS** | 1ms |
| Component Test (node --test) | R-BOOKS-04: flags damaged returns for quarantine and reports epic metadata | **PASS** | 0ms |

## Raw `node --test` Runner Output
```text
(node:53802) [MODULE_TYPELESS_PACKAGE_JSON] Warning: Module type of file:///tmp/sdd-repo-aws-serverless-books-api-sample-1798336115893-40bd/src/books/create/tests/lib-209.component.test.ts is not specified and it doesn't parse as CommonJS.
Reparsing as ES module because module syntax was detected. This incurs a performance overhead.
To eliminate this warning, add "type": "module" to /tmp/sdd-repo-aws-serverless-books-api-sample-1798336115893-40bd/src/books/create/package.json.
(Use `node --trace-warnings ...` to show where the warning was created)
▶ aws-serverless-books-api-sample — LIB-209 (src/books/create/isbn.ts)
  ✔ R-BOOKS-01: rejects requests missing idempotency correlationId (62.624864ms)
  ✔ R-BOOKS-02: enforces epic domain thresholds and propagates W3C sandbox baggage (0.372305ms)
  ✔ R-BOOKS-03: keeps baseline traffic isolated with zero sandbox baggage header (0.830791ms)
  ✔ R-BOOKS-04: flags damaged returns for quarantine and reports epic metadata (0.172191ms)
✔ aws-serverless-books-api-sample — LIB-209 (src/books/create/isbn.ts) (66.980631ms)
ℹ tests 4
ℹ suites 1
ℹ pass 4
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 323.339932
```