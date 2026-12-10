# V4 Feature Completion Matrix

Status values: `NOT_STARTED` · `IN_PROGRESS` · `IMPLEMENTED` · `TESTED` · `VERIFIED_IN_PRODUCTION`

Last updated: 2026-12-10 (Phase 1 close)

---

## 0. Foundation

| Capability | Status | Notes |
|---|---|---|
| V2 snapshot backup | VERIFIED | 240 files, all data assets verified present |
| V4 repo + git | IN_PROGRESS | git init + initial commit |
| TypeScript strict / WXT / React 19 build | NOT_STARTED | Phase 2 |
| Node 22 pin (Volta) | NOT_STARTED | Phase 2 |

## 1. Data layer

| Capability | Status |
|---|---|
| Zod schemas for all 14 stores | NOT_STARTED |
| Dexie stores + migrations | NOT_STARTED |
| V2 import: applications.csv (9,941 rows) | NOT_STARTED |
| V2 import: answers.json (204) | NOT_STARTED |
| V2 import: unknown_questions.json (431) | NOT_STARTED |
| V2 import: queue_state.json (1,904 ids) | NOT_STARTED |
| V2 import: queue/*.jsonl (6,885 lines) | NOT_STARTED |
| Export CSV / JSON / snapshot | NOT_STARTED |
| Backup + restore | NOT_STARTED |

## 2. Intelligence

| Capability | Status |
|---|---|
| Profile with per-fact provenance | NOT_STARTED |
| Resume library + scored selector | NOT_STARTED |
| Answer engine Tier 1 (exact/normalized) | NOT_STARTED |
| Answer engine Tier 2 (fuzzy >0.85) | NOT_STARTED |
| Answer engine Tier 3 (semantic taxonomy) | NOT_STARTED |
| Answer engine Tier 4 (grounded AI) | NOT_STARTED |
| Confidence levels HIGH/MEDIUM/LOW/UNKNOWN | NOT_STARTED |
| Anti-automation honeypot detector | NOT_STARTED |
| Eligibility gate + hard blockers | NOT_STARTED |
| 5-layer deduplication | NOT_STARTED |

## 3. Orchestration

| Capability | Status |
|---|---|
| Application state machine (16 states) | NOT_STARTED |
| Durable queue in IndexedDB | NOT_STARTED |
| Independent platform workers | NOT_STARTED |
| Per-worker throttle + quotas | NOT_STARTED |
| Exponential backoff + jitter | NOT_STARTED |
| Chrome alarms recovery | NOT_STARTED |
| Global PANIC STOP | NOT_STARTED |
| Login-status detection | NOT_STARTED |

## 4. Platform adapters

| Platform | Target class | Status |
|---|---|---|
| ZipRecruiter | FULL_AUTO | NOT_STARTED |
| MyGreenhouse | FULL_AUTO | NOT_STARTED |
| Wellfound | FULL_AUTO (quota-guarded) | NOT_STARTED |
| Greenhouse (direct) | FULL_AUTO | NOT_STARTED |
| Workable (direct) | FULL_AUTO | NOT_STARTED |
| Lever (direct) | ASSISTED | NOT_STARTED |
| Ashby (direct) | ASSISTED | NOT_STARTED |
| ATS overflow router | — | NOT_STARTED |
| Public ATS JSON boards | — | NOT_STARTED |
| Indeed | ASSISTED | NOT_STARTED |
| Dice | DISCOVERY_ONLY | NOT_STARTED |
| Built In | DISCOVERY_ONLY | NOT_STARTED |
| LinkedIn | DISCOVERY_ONLY | NOT_STARTED |
| Upwork / Freelancer | BLOCKED (paid) | NOT_STARTED |
| Platform registry + capability classes | — | NOT_STARTED |

## 5. Application engine

| Capability | Status |
|---|---|
| Field discovery + label extraction | NOT_STARTED |
| Text/email/tel/number/date/textarea | NOT_STARTED |
| Native select + React-Select | NOT_STARTED |
| Custom dropdown / combobox | NOT_STARTED |
| Radio / checkbox / fieldset multi | NOT_STARTED |
| File upload + verification | NOT_STARTED |
| Multi-step + conditional forms | NOT_STARTED |
| Pre-submit validation | NOT_STARTED |
| Confirmation proof (SUBMITTED vs UNKNOWN_RESULT) | NOT_STARTED |

## 6. Interface

| Capability | Status |
|---|---|
| Side panel Mission Control | NOT_STARTED |
| Dashboard: Overview | NOT_STARTED |
| Dashboard: Platform Manager | NOT_STARTED |
| Dashboard: Discovery / Queue / Ledger | NOT_STARTED |
| Dashboard: Profile / Resumes / Answers / Unknown | NOT_STARTED |
| Dashboard: Settings / AI providers / Analytics / Logs / Import-Export | NOT_STARTED |

## 7. Quality gates

| Capability | Status |
|---|---|
| Unit test suite | NOT_STARTED |
| Integration tests per adapter | NOT_STARTED |
| E2E: dry-run never submits | NOT_STARTED |
| E2E: restart recovery | NOT_STARTED |
| E2E: analytics match database | NOT_STARTED |
| Platform verification matrix | NOT_STARTED |
| Production build | NOT_STARTED |
| Documentation | NOT_STARTED |
