# Component Test Run Results — 2026-021 (aws-serverless-books-api-sample)

| Field | Value |
|---|---|
| **Epic** | `2026-021` — Book Availability & Reservation Locking |
| **Repository** | `ajanardhanan/aws-serverless-books-api-sample` |
| **Source Modified** | `src/books/create/isbn.ts` |
| **Component Test File** | `src/books/create/tests/2026-021.component.test.ts` |
| **DryDock Sandbox** | `2026-021` (https://drydock-deploy-platform-421581751516.us-central1.run.app) |
| **Executed At** | 2026-12-27T01:20:41.283Z |
| **Result** | **4 Passed / 0 Failed** (233ms) |

## Executed Test Cases
| Suite | Test Case | Status | Duration |
|---|---|---|---|
| Component Test (node --test) | R-BOOKS-01: should return null for invalid status | **PASS** | 1ms |
| Component Test (node --test) | R-BOOKS-02: should return null for negative version | **PASS** | 0ms |
| Component Test (node --test) | R-BOOKS-03: should return valid BookStatus for AVAILABLE status | **PASS** | 1ms |
| Component Test (node --test) | R-BOOKS-04: should return valid BookStatus for CHECKED_OUT status | **PASS** | 0ms |

## Raw `node --test` Runner Output
```text
(node:3489) [MODULE_TYPELESS_PACKAGE_JSON] Warning: Module type of file:///tmp/sdd-repo-aws-serverless-books-api-sample-1798334441284-68d5/src/books/create/tests/2026-021.component.test.ts is not specified and it doesn't parse as CommonJS.
Reparsing as ES module because module syntax was detected. This incurs a performance overhead.
To eliminate this warning, add "type": "module" to /tmp/sdd-repo-aws-serverless-books-api-sample-1798334441284-68d5/src/books/create/package.json.
(Use `node --trace-warnings ...` to show where the warning was created)
▶ R-BOOKS-01: validateBookStatus function
  ✔ R-BOOKS-01: should return null for invalid status (0.710512ms)
  ✔ R-BOOKS-02: should return null for negative version (0.126194ms)
  ✔ R-BOOKS-03: should return valid BookStatus for AVAILABLE status (0.64397ms)
  ✔ R-BOOKS-04: should return valid BookStatus for CHECKED_OUT status (0.146748ms)
✔ R-BOOKS-01: validateBookStatus function (2.949944ms)
ℹ tests 4
ℹ suites 1
ℹ pass 4
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 172.201961
```