# MK AutoApply V4

Universal job discovery and mass-application operating system. Chrome-native (Manifest V3),
TypeScript, React 19, IndexedDB. No Python, Selenium, or Playwright in the production runtime.

**Current phase:** Phase 1 — Audit complete, awaiting plan approval before Phase 2.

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
