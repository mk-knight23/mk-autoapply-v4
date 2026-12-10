# V4 Feature Completion Matrix

Status values: `NOT_STARTED` · `IN_PROGRESS` · `IMPLEMENTED` · `TESTED` · `VERIFIED_IN_PRODUCTION`

Last updated: 2026-12-10 (post-cleanup reassessment)

**Evidence for every `TESTED` row:** `npx vitest run` → 20 files, **309 tests passing**, 1 file skipped (opt-in live test). `npx tsc --noEmit` clean. `npx wxt build` → 526 kB MV3 bundle.

**Nothing in this matrix has submitted a real application through V4.** Only `VERIFIED_IN_PRODUCTION` would mean that, and nothing carries it yet.

---

## 0. Foundation

| Capability | Status | Notes |
|---|---|---|
| V2 snapshot backup | VERIFIED | 240 files, all data assets verified present |
| V4 repo + git | VERIFIED | initialised, Phase 1 committed |
| Node 22 pin (Volta) | VERIFIED | 22.20.0 activated for the project |
| TypeScript strict | VERIFIED | `tsc --noEmit` clean |
| WXT + React 19 + Tailwind 4 build | VERIFIED | `wxt build` produces working MV3 bundle |
| Vitest harness | VERIFIED | fake-indexeddb wired |

## 1. Data layer

| Capability | Status | Notes |
|---|---|---|
| Zod schemas for all 14 stores | TESTED | profiles, profileFacts, resumes, resumeVersions, answers, unknownQuestions, jobs, queue, applications, applicationEvents, platforms, settings, executionSessions, errorRecords |
| Dexie stores + indexes | TESTED | indexed on the queries the engine actually makes |
| V2 import: applications.csv | TESTED | 10,017 rows → 1,918 SUBMITTED, 933 overflow, 26 ignored, every row accounted |
| V2 import: answers.json | TESTED | 204 entries → 201 unique rules, 3 collisions reported not hidden |
| V2 import: unknown_questions.json | TESTED | 258 OPEN triage items |
| V2 import: queue_state.json | TESTED | 2,066 processed ids into the ledger |
| V2 import: queue/*.jsonl | TESTED | 6,000+ job records with valid fingerprints |
| V2 import: profile.json | TESTED | imported unverified, contradictions preserved |
| Import idempotency | TESTED | re-run leaves store counts identical |
| Export CSV / JSON / snapshot | NOT_STARTED | Phase 9 |
| Backup + restore | NOT_STARTED | Phase 9 |

## 2. Intelligence

| Capability | Status | Notes |
|---|---|---|
| 5-layer deduplication | TESTED | platform+id, canonical URL, company+title, fingerprint, ledger |
| ATS board discovery (Greenhouse/Lever/Ashby) | TESTED | live-verified: 480 jobs, 100% dated, 0 errors |
| Posting-date capture | TESTED | the input the recency ranking needs; V2 had 0% |
| Per-board failure isolation | TESTED | one dead slug cannot empty a run |
| Profile with per-fact provenance | TESTED | every fact `verified: false` until confirmed |
| V2 contradiction detection | TESTED | location, salary, work-auth, experience conflicts surfaced |
| Profile confirmation gate | TESTED | unverified facts unreadable by the answer engine |
| Anti-automation honeypot detector | TESTED | 2 real traps caught, 0 false positives across 848 real questions |
| Answer engine Tier 1 (exact/normalized) | TESTED | 204 corpus matches |
| Answer engine Tier 2 (fuzzy >0.85) | TESTED | 6 matches — published manuals are stricter than they look |
| Answer engine Tier 3 (semantic taxonomy) | TESTED | +78 answers once facts confirmed |
| Skill-specific experience guard | TESTED | refuses "years with Rust" without a per-skill fact |
| Answer engine Tier 4 (grounded AI) | NOT_STARTED | Phase 3b — must stay suggest-only |
| Confidence levels HIGH/MEDIUM/LOW/UNKNOWN | TESTED | enforced per tier |
| Sensitive-question handling | TESTED | derived answers blocked; explicit banked answers allowed |
| Resume library + scored selector | TESTED | category weighting, deterministic tie-break |
| Eligibility gate + hard blockers | TESTED | queue-eligible kept separate from live-blocked |
| Job priority (recency × source × fit) | TESTED | research-driven ordering; explains every score |

## 3. Orchestration

| Capability | Status | Notes |
|---|---|---|
| Application state machine (22 states) | TESTED | illegal edges rejected; SUBMITTED unreachable without confirmation check |
| Transition guard + audit event | TESTED | record + event written in one transaction, monotonic `seq` |
| Durable queue in IndexedDB | TESTED | transactional claim; no double-claim; priority then FIFO |
| Independent platform workers | TESTED | one worker per platform; failure isolated to one application |
| Per-worker throttle + quotas | TESTED | hourly/daily windows, per-platform, seedable from ledger |
| Exponential backoff + jitter | TESTED | bounded, monotonic, never zero |
| Retry policy | TESTED | CAPTCHA and UNKNOWN_RESULT never auto-retried |
| Cancel-safe dry run | TESTED | a dry-run worker cannot reach SUBMITTED |
| Crash recovery | TESTED | pre-submit requeued; post-submit UNKNOWN_RESULT |
| Chrome alarms recovery | IMPLEMENTED | wired in the service worker on a 5-minute alarm |
| Global PANIC STOP | TESTED | durable in `meta`, survives eviction, blocks before first claim |
| Analytics from the ledger | TESTED | discovered/eligible/attempted/submitted/confirmed kept distinct |
| Login-status detection | NOT_STARTED | Phase 5, per platform |

## 4. Platform adapters

| Platform | Target class | Status |
|---|---|---|
| ZipRecruiter | FULL_AUTO | NOT_STARTED (Phase 5, first) |
| MyGreenhouse | FULL_AUTO | NOT_STARTED |
| Greenhouse (direct) | FULL_AUTO | NOT_STARTED |
| Workable (direct) | FULL_AUTO | NOT_STARTED |
| ATS overflow router | — | IMPLEMENTED (1,157 employer links imported and typed; 831 on a supported ATS) |
| Wellfound | FULL_AUTO (quota-guarded) | NOT_STARTED (Phase 5, after first four) |
| Lever (direct) | ASSISTED | NOT_STARTED |
| Ashby (direct) | ASSISTED | NOT_STARTED |
| Indeed | ASSISTED | NOT_STARTED |
| Dice | DISCOVERY_ONLY | NOT_STARTED |
| Built In | DISCOVERY_ONLY | NOT_STARTED |
| LinkedIn | DISCOVERY_ONLY | NOT_STARTED |
| Upwork / Freelancer | BLOCKED (paid) | NOT_STARTED |
| Platform registry + capability classes | IMPLEMENTED | schema + enum; registry table in Phase 5 |

## 5. Application engine

| Capability | Status |
|---|---|
| Field discovery + label extraction | NOT_STARTED (Phase 6) |
| Text/email/tel/number/date/textarea | NOT_STARTED |
| Native select + React-Select | NOT_STARTED |
| Custom dropdown / combobox | NOT_STARTED |
| Radio / checkbox / fieldset multi | NOT_STARTED |
| File upload + verification | NOT_STARTED |
| Multi-step + conditional forms | NOT_STARTED |
| Pre-submit validation | NOT_STARTED |
| Confirmation proof (SUBMITTED vs UNKNOWN_RESULT) | IMPLEMENTED (state machine enforces it) |

## 6. Interface

| Capability | Status |
|---|---|
| Side panel shell reading live DB counts | IMPLEMENTED |
| Side panel Mission Control (full) | NOT_STARTED (Phase 7) |
| Dashboard: 15 sections | NOT_STARTED (Phase 7) |
| Profile Review screen (blocks live until confirmed) | NOT_STARTED (Phase 7) |

## 7. Quality gates

| Capability | Status |
|---|---|
| Unit test suite | TESTED (102) |
| Golden regression vs real V2 data | TESTED |
| Integration: V2 data → IndexedDB → dedupe blocks re-apply | TESTED |
| Integration tests per adapter | NOT_STARTED |
| E2E: dry-run never submits | NOT_STARTED |
| E2E: restart recovery | NOT_STARTED |
| E2E: analytics match database | NOT_STARTED |
| Platform verification matrix | NOT_STARTED |
| Production build | VERIFIED (builds; not yet load-tested in Chrome) |
| Documentation | IN_PROGRESS |
