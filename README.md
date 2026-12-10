# MK AutoApply V4

Universal job discovery and mass-application operating system. Chrome-native (Manifest V3),
TypeScript, React 19, IndexedDB. No Python, Selenium, or Playwright in the production runtime.

**Current phase:** Phase 3 complete — intelligence layer verified by 203 tests.

## Verified so far

```
npx vitest run    → 14 files, 203 tests passing
npx tsc --noEmit  → clean
npx wxt build     → .output/chrome-mv3, 332 kB
```

The V2 ledger imports losslessly: **1,918 confirmed submissions**, 2,066 processed ids in the
dedupe ledger, 933 offsite-ATS listings reclaimed as dispatchable jobs, 258 unresolved
screening questions promoted to a triage queue — and zero duplicate records on re-import.

The answer engine covers **24.8%** of the real 848-question corpus from the imported bank,
rising to **34.0%** once profile facts are confirmed. The trap detector catches both
anti-automation honeypots in that corpus with **zero false positives**. See
[`docs/ANSWER_COVERAGE.md`](docs/ANSWER_COVERAGE.md).

## Documents

- [`docs/MIGRATION_REPORT.md`](docs/MIGRATION_REPORT.md) — Phase 1 audit of V2, migration matrix, platform classification, data inventory, gap analysis, phase plan, open decisions.
- [`docs/FEATURE_MATRIX.md`](docs/FEATURE_MATRIX.md) — live implementation status of every V4 capability.

## Reference implementation

V2 (`/Users/mkazi/Dec AutoApply`) is frozen as the behavioural reference and regression oracle.
A full snapshot including the application ledger, answer bank, queues, and resumes lives at
`backups/v2-snapshot-2026-12-10.tar.gz` (gitignored).

V4 does not import V2 code. It ports V2 *logic* and imports V2 *data*.

## Non-negotiables

- DRY_RUN is the default; live submission requires explicit activation.
- Never fabricate profile facts, credentials, or submission results.
- Never solve, bypass, or outsource CAPTCHA. Detect and hand off.
- Never auto-answer anti-bot honeypot questions.
- Unknown answers are recorded, never invented.

## Toolchain

Node 22 LTS (pinned via Volta), pnpm, TypeScript strict, WXT + Vite, React 19, Tailwind,
Dexie, Zod, Vitest.
