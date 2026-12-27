# Component Test Run Results — 2026-022 (aws-serverless-books-api-sample)

| Field | Value |
|---|---|
| **Epic** | `2026-022` — Book Quarantine on Loan Dispute (event-driven) |
| **Repository** | `ajanardhanan/aws-serverless-books-api-sample` |
| **Source Modified** | `src/books/create/isbn.ts` |
| **Component Test File** | `src/books/create/tests/2026-022.component.test.ts` |
| **DryDock Sandbox** | `2026-022` (https://drydock-deploy-platform-421581751516.us-central1.run.app) |
| **Executed At** | 2026-12-27T01:28:57.205Z |
| **Result** | **0 Passed / 1 Failed** (521ms) |

## Executed Test Cases
| Suite | Test Case | Status | Duration |
|---|---|---|---|
| Component Test (node --test) | aws-serverless-books-api-sample: src/books/create/tests/2026-022.component.test.ts | **FAIL** | 521ms |

## Raw `node --test` Runner Output
```text
(node:11993) [MODULE_TYPELESS_PACKAGE_JSON] Warning: Module type of file:///tmp/sdd-repo-aws-serverless-books-api-sample-1798334937244-85d6/src/books/create/tests/2026-022.component.test.ts is not specified and it doesn't parse as CommonJS.
Reparsing as ES module because module syntax was detected. This incurs a performance overhead.
To eliminate this warning, add "type": "module" to /tmp/sdd-repo-aws-serverless-books-api-sample-1798334937244-85d6/src/books/create/package.json.
(Use `node --trace-warnings ...` to show where the warning was created)
node:internal/modules/run_main:107
    triggerUncaughtException(
    ^

/tmp/sdd-repo-aws-serverless-books-api-sample-1798334937244-85d6/src/books/create/isbn.ts:74
// =============================================================================
export interface 2026022PolicyInput {
       ^^^^^^^^^
  correlationId: string;

SyntaxError [ERR_INVALID_TYPESCRIPT_SYNTAX]: Expected '{', got 'interface'
    at parseTypeScript (node:internal/modules/typescript:72:36)
    at processTypeScriptCode (node:internal/modules/typescript:146:42)
    at stripTypeScriptModuleTypes (node:internal/modules/typescript:215:22)
    at Object.getFileProtocolModuleFormat [as file:] (node:internal/modules/esm/get_format:206:26)
    at defaultGetFormat (node:internal/modules/esm/get_format:283:36)
    at defaultLoadSync (node:internal/modules/esm/load:161:16)
    at #loadAndMaybeBlockOnLoaderThread (node:internal/modules/esm/loader:806:12)
    at #loadSync (node:internal/modules/esm/loader:838:53)
    at ModuleLoader.load (node:internal/modules/esm/loader:787:26)
    at ModuleLoader.loadAndTranslate (node:internal/modules/esm/loader:498:31) {
  code: 'ERR_INVALID_TYPESCRIPT_SYNTAX'
}

Node.js v24.24.0
✖ /tmp/sdd-repo-aws-serverless-books-api-sample-1798334937244-85d6/src/books/create/tests/2026-022.component.test.ts (310.973086ms)
ℹ tests 1
ℹ suites 0
ℹ pass 0
ℹ fail 1
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 387.795617

✖ failing tests:

test at src/books/create/tests/2026-022.component.test.ts:1:1
✖ /tmp/sdd-repo-aws-serverless-books-api-sample-1798334937244-85d6/src/books/create/tests/2026-022.component.test.ts (310.973086ms)
  'test failed'
```