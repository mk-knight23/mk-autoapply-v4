![mk-autoapply-v4 — project banner](assets/banner.svg)

# MK AutoApply V4

Chrome-native job discovery and application system. Manifest V3, TypeScript, React 19,
IndexedDB. No Python, Selenium or Playwright in the runtime.

**Status: foundation complete, no platform drivers yet.** Everything below is verified by
test; nothing has submitted a real application through V4, and this README will not claim
otherwise until it has.

```
npx vitest run    → 21 files, 309 passing, 1 skipped (live smoke test)
npx tsc --noEmit  → clean
npx wxt build     → .output/chrome-mv3, ~526 kB
```

## What works

| Area | State |
|---|---|
| IndexedDB schema (14 stores) + migrations | tested |
| V2 migration: 1,918 submissions, 2,066 ledger ids, 258 open questions | tested, idempotent |
| Five-layer dedupe | tested against the real ledger |
| Application state machine (22 states) | tested; SUBMITTED unreachable without confirmation |
| Durable queue, worker loop, backoff, recovery, PANIC STOP | tested |
| ATS discovery with real posting dates (Greenhouse/Lever/Ashby) | tested + live-verified |
| Answer engine tiers 1–3 | tested; 24.8% → 34.0% corpus coverage |
| Anti-automation trap detection | tested; 2 real honeypots, 0 false positives |
| Resume selector, eligibility gate, job priority, analytics | tested |
| MV3 side panel shell | builds; renders live DB metrics |

## What does not exist yet

- **No platform drivers.** V4 cannot fill or submit a form. That is Phase 5.
- **No tier-4 answers.** Essay questions ("why us", "how would you contribute") are
  unanswerable today; this is the single largest gap to volume.
- **No full UI.** Side panel shows counts; the 15-section dashboard is not built.
- **No response tracking.** Nothing records whether an application got a reply.

The working engine remains V2 at `/Users/mkazi/Dec AutoApply`. Read its README before
touching either project — it documents the operational rules that came from real incidents.

## Design decisions worth knowing

- **V2 is not migrated, it is ported.** Python/Playwright cannot run inside MV3; what
  transfers is logic and data, not code. See `docs/MIGRATION_REPORT.md`.
- **`updated_at` is never used as a posting date.** It is an edit time; using it makes a
  three-year-old requisition look fresh. See `docs/RESEARCH_MASS_SUPPLY.md`.
- **An ambiguous submit is never retried.** It becomes `UNKNOWN_RESULT` and waits for
  reconciliation. Duplicates are worse than misses.
- **A generic years-of-experience fact never answers a technology-specific question.**
  "3 years" must not answer "years of Rust".

## Documents

| File | What it is |
|---|---|
| `docs/MIGRATION_REPORT.md` | Phase 1 audit of V2: what exists, what migrates, migration matrix, platform classes, phase plan |
| `docs/RESEARCH_MASS_SUPPLY.md` | Funnel research: response rates by channel, recency, timing, live form analysis, operating parameters |
| `docs/ANSWER_COVERAGE.md` | Measured answer coverage on 848 real questions |
| `docs/FEATURE_MATRIX.md` | Capability-by-capability status with the evidence for each |

## Non-negotiables

- DRY_RUN is the default; live submission requires explicit activation.
- Never fabricate profile facts, credentials or submission results.
- Never solve, bypass or outsource CAPTCHA — detect and hand off.
- Never auto-answer an anti-automation honeypot.
- Unknown answers are recorded, never invented.

## Toolchain

Node 22 (pinned via Volta), npm, TypeScript strict, WXT + Vite, React 19, Tailwind 4,
Dexie, Zod, Vitest with `fake-indexeddb`.

```bash
npm install && npx wxt prepare
npx vitest run                 # unit + golden regression
npx tsc --noEmit
npx wxt build                  # load .output/chrome-mv3 unpacked
LIVE=1 npx vitest run tests/live.discovery.test.ts   # hits real ATS feeds
```

## Reference snapshot

`backups/v2-snapshot-2026-12-10.tar.gz` (gitignored) holds V2's ledger, answer bank,
queues, profile and resumes. `tests/fixtures/v2/` is the frozen copy the golden tests
assert against — recompute expectations independently before refreshing it.
