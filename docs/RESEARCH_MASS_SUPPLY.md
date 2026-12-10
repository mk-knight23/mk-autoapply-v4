# Mass Supply — what the research actually says

**Scope:** getting the most *interview conversations* out of a system that applies for AI roles at volume.
Not "most applications sent". Most applications is a means; the funnel is what pays.

Researched 2026-12-10. Every number below is labelled by evidence quality, because
this category is full of confident numbers with no source.

---

## 1. The funnel is a multiplication, not an addition

Four gates, in order. A weak gate zeroes everything downstream of it.

```
postings available  ×  applications you actually submit  ×  ATS/recruiter pass  ×  human read
```

- Postings available: effectively unlimited (Greenhouse/Lever/Ashby publish every open
  role as free JSON — 2,700+ live AI jobs across a handful of boards).
- Applications submitted: this is the only gate your engine currently controls.
- ATS pass: decided by **fit and keyword coverage**, not by volume.
- Human read: decided by **evidence of fit**, not by enthusiasm.

Your V2 measured only the second gate (1,918 submitted). The other three are unmeasured.
That is the single biggest gap in the whole project.

## 2. The numbers that matter

| Claim | Value | Evidence quality |
|---|---|---|
| Average applications per corporate posting | ~250 | Industry benchmark, widely repeated |
| Applications for a **senior/specialist** role | <100 | Same benchmark, seniority is the strongest driver |
| Applications for entry-level / remote | 400–500+ | Same benchmark |
| Applicants who reach interview | 4–6 per posting | Employer-side benchmark |
| Overall tech response rate (2 weeks) | 22% | Vendor study, 500 tracked applications |
| Response: internal referral | **67%** | Same study |
| Response: direct company career site | **31%** | Same study |
| Response: LinkedIn Easy Apply | 21% | Same study |
| Response: Indeed / job board | **14%** | Same study |
| Response: applied within 3 days of posting | **29%** | Same study |
| Response: applied after day 7 | 17% | Same study |
| Response: ATS-optimised resume | **34%** vs 14% unoptimised | Same study |
| Response: with a targeted note to recruiter/HM | 31% vs generic | Same study |
| Referred applications reaching interview | ~40% | 38M applications, ATS vendor data |
| Cold applications converting | ~0.2% vs 6.4% referred | Aggregated 2026 data |
| Candidates who click "Apply" but never finish | ~92% drop-off | Appcast, via multiple sources |
| Best weekday to submit | **Tue 12.4% / Wed 12.1%** vs Fri 10.2% | 502,847 applications, vendor study |
| Best time of day (company local) | **08:00–10:00 → 12.6%** | Same study |
| Recruiter first resume glance | ~7 seconds | Eye-tracking study (2018, still replicated) |

Read that table in one direction: **the difference between 14% and 31% is the same
number of applications sent, just through a different door.**

## 3. What actually beats volume, in order of measured lift

1. **Apply through the employer's own ATS, not an aggregator.** 31% vs 14%. Your V2
   already discovered 933 such listings and *threw them away* as `unavailable_offsite_ats`.
   Reclaiming those is the cheapest 2× in the entire project.
2. **Apply within 72 hours of the posting.** 29% vs 17%. Recency beats polish. A job
   discovered late is worth roughly half a job discovered early.
3. **Get a referral where one is available.** 67% vs 22%. Not automatable end to end,
   but *detectable*: the system can flag "you have a 2nd-degree connection here" and
   surface it before spending an application.
4. **Cover the posting's actual requirements truthfully.** 34% vs 14%. Coverage, not
   density — repeated keywords beyond coverage add noise. And tailoring must be *your
   real work in your own words*, not synonyms sprinkled on a generic resume.
5. **One column, plain layout.** Real-world test (204 live applications): human-written
   single-column 31%, two-column 12%, generic AI resume 10%, AI-tailored 18%.
   Simple documents get read, by both parsers and people.
6. **Timing.** Tue/Wed, 8–10am in the *company's* local time. Lowest: Friday, weekends,
   evenings. Effect is real but small (~2 points) — worth scheduling, not worth waiting for.

### The uncomfortable finding

In that same 204-application test, **30 of 36 positive responses came from jobs that were
a strong match**. A better resume does not rescue a bad fit. Mass-supplying roles you
don't fit produces the classic "500 applications, zero interviews" post — and there are
thousands of those posts, with the applicant blaming the resume.

So: volume is necessary but *saturates*. Past roughly the fit boundary, extra
applications return almost nothing and cost platform risk.

## 4. How the existing players are actually built

Worth knowing before building more, because the most popular open-source bot has
already made the same architectural decisions you're about to encounter.

| Tool | Model | What it tells us |
|---|---|---|
| **AIHawk** (32.8k★, MIT, Python) | Scores postings 1–5 against your resume from 38 public sources, you approve, it fills the **company's own form** in Firefox, stores a **screenshot per application** | The largest OSS effort **moved off LinkedIn** onto employer ATS forms. It also keeps visual proof of every submission — the same conclusion V4 reached about evidence. |
| **LazyApply** ($99–999/yr) | 15–1,500 applications/day caps, annual plans only, refund closes after 100 applications | Sells raw volume. Trustpilot 2.1/110. People buy it, then complain it doesn't convert. |
| **Massive** (usemassive.com) | Black-box auto-apply, subscription | Reddit sentiment: worked well ~1.5 years ago, "kind of gone to shit". Black box = no diagnosis when it stops working. |
| **Simplify** (free extension) | Autofill + tracker, 2M+ jobs | Autofill is commoditised. The durable value is *tracking*, not filling. |
| **Jobright / LoopCV** | Matching + auto-apply + AI tailoring | Reviews consistently split: matching is useful, auto-apply is the oversold part. |

**The pattern:** every successful tool applies on the *company's* form, keeps a record,
and scores fit before spending an application. The tools that only count submissions
have the worst reviews.

## 5. Platform rules that shape the design

| Platform | Rule | Consequence |
|---|---|---|
| **LinkedIn** | Official daily Easy Apply limit; a **speed limit** pauses Easy Apply on rapid submission; limits are *lowered* for what it calls inauthentic activity | LIVE auto-apply here is account risk with a 21% ceiling. Discovery-only. |
| **Wellfound** | Maximum **active** applications at once; warning issued on hitting it; "apply selectively" | Hard cap ≈ your V2 ceiling of ~257. Volume saturates; harvest offsite links instead. |
| **Greenhouse / Lever / Ashby** | Public, unauthenticated JSON job feeds | Unlimited discovery, zero ban risk. **This is the side of the market to over-invest in.** |
| **Workday** | ~92% of clicks never become completed applications | Multi-page, login-gated. Hardest to automate, but least competition per completed application. |
| **ZipRecruiter** | Split-pane SPA, quick-apply, upsell modals | Your best verified channel (1,517). Keep. |

## 6. What your own data can and cannot say

From the frozen V2 ledger (1,918 confirmed submissions):

**Can say:**
- ZipRecruiter converted 22.3% of attempts into submissions; Wellfound 11.8%; MyGreenhouse 14.9%; direct ATS 7.9%.
- 933 attempts died as `unavailable_offsite_ats` — but those rows record the *board* URL (467 wellfound.com, 466 ziprecruiter.com), so the employer links are not in the ledger at all. The real employer URLs sit in a separate file, `queue/ats_overflow.jsonl` (1,157 rows), and **831 of them are on a supported ATS**: Greenhouse 385, Ashby 378, Lever 68. Another 176 are company career portals (Databricks 81, Stripe 36, CoreWeave 22, Airbnb 20, Coinbase 17), most of which redirect into one of those same ATSs. 113 are LinkedIn links, which are discovery-only and not reclaimable.
- 5,113 attempts died on unanswered screening questions — a fixable engineering problem, not a market problem.
- **Not one discovered job has a posting date.** 0 of 6,885. The single strongest response-rate lever in the research (29% vs 17%) is completely blind in the current pipeline, because `posted_at` was in the schema but never populated.

**Cannot say:**
- Whether any of it produced a recruiter reply, an interview, or an offer.

There is no outcome data. Not one row. Which means "1,918 applications" is a volume
number, and volume is the *cheapest* thing to produce and the *least* informative.

**Therefore the highest-value addition to the system is not more applications. It is
outcome tracking.** Reply / screen / interview / rejection, even if entered by hand.
Without it you cannot tell a working engine from a busy one.

## 7. The simple plan (five rules)

1. **Chase the employer's form.** Direct ATS > every board. Reclaim the 933.
2. **Recency over quantity.** Discover continuously; apply to anything under 72 hours
   old before anything else. A stale job is half a job.
3. **Fit gate, honestly applied.** A senior AI role sees <100 applicants; an entry-level
   remote role sees 500+. Targeting well is worth more than applying harder.
4. **Track outcomes.** Otherwise the whole system is unmeasurable.
5. **Two channels, not eleven.** ZipRecruiter + direct ATS carries ~80% of your verified
   volume. Depth beats breadth.

Rule 5 is also the cheapest to follow. The build order after this research is:
**discovery (done) → Greenhouse driver → Ashby driver → Lever → ZipRecruiter →
MyGreenhouse → Wellfound**, with Workable dropped until it has more than one job.

## 8. Operating parameters (measured 2026-12-10, live boards)

Six real boards, full inventory, counted directly:

| Board | Open roles | Posted ≤3 days | 4–7 days | >14 days |
|---|---|---|---|---|
| greenhouse/anthropic | 690 | 53 | 45 | 569 |
| greenhouse/databricks | 818 | 18 | 16 | 749 |
| greenhouse/stripe | 739 | 38 | 17 | 660 |
| ashby/openai | 881 | 41 | 57 | 757 |
| ashby/cohere | 110 | 6 | 2 | 95 |
| lever/palantir | 309 | 3 | 0 | 303 |
| **Total** | **3,547** | **159 (4.5%)** | **137** | **3,133 (88%)** |

That is the shape of the market, and it is the most useful number in this document:

- **The fresh pool is small.** ~159 roles across 6 boards in a 3-day window — about
  **53 per day**. Across the 27 configured boards, expect roughly 150–250 fresh roles
  per day, before any title filtering.
- **88% of inventory is older than two weeks**, i.e. in the 17%-response band. Most
  auto-apply tools spend their effort there, because it is the easy majority.
- **Freshness decays in hours, not days.** Polling once a day loses roughly half the
  window. Poll every 3–6 hours; that is exactly why AIHawk rebuilds its database
  every five hours.

This reframes "mass supply": the mass is not in *applications*, it is in *inventory
scanned*. 3,500 open roles per six boards, of which ~50/day are worth applying to first.
Scanning everything cheaply is what makes the freshness possible; applying to everything
is what makes it worthless.

## 9. What changed in the code because of this

- `src/core/discovery/atsBoards.ts` — normalises Greenhouse, Lever and Ashby public
  feeds into the unified job record, **capturing real posting dates** (Greenhouse
  `first_published`, Lever `createdAt`, Ashby `publishedAt`). Verified live: 480 jobs,
  **100% dated**, 0 board errors. V2 managed 0% .
  - `updated_at` is deliberately *not* used as a posting date: it is an edit time and
    would make a three-year-old requisition look freshly posted.
  - Per-board failure isolation: one dead or rate-limited slug records an error and the
    run continues.
  - Results are sorted newest-first, so the queue naturally takes the freshest work.
- `src/core/intelligence/priority.ts` — ranking by **recency × source quality × fit**,
  with a reason string per score.
- `DEFAULT_BOARDS` — the 27 board slugs from V2's config, carried forward.

### This changes the Phase 5 build order

The audit listed Workable in the first release. The data says Workable is **1 job**.
The overflow queue is Greenhouse 385, Ashby 378, Lever 68. So the driver order is:

1. Greenhouse — 385 queued + company portals that redirect into it
2. Ashby — 378 queued
3. Lever — 68 queued
4. Workable — 1 job; not worth a driver yet

That is a correction to my own earlier plan, made on evidence rather than intuition.

## 9. What the forms actually demand (opened live, 2026-12-10)

Three real application forms, read field by field. This is the constraint that decides
whether "mass apply" is a data-entry problem or an attestation problem.

| Form | Required fields | Blocking for automation |
|---|---|---|
| **Anthropic — Applied AI Architect** (Greenhouse) | 30 fields incl. *"Why Anthropic?"*, *"AI Policy for Application"*, *"Have you read Machines of Loving Grace?"*, visa sponsorship, relocation, office attendance 25% | Three personal essays/attestations + CAPTCHA. Not fillable truthfully without the applicant's own words. |
| **Palantir — American Tech Fellowship** (Lever) | name, email, phone, location, LinkedIn/GitHub/portfolio, office/language checkboxes | Clean and factual — but a US fellowship, so not viable from India. |
| **Supabase — AI Platform Engineer, Remote Global** (Ashby) | name, email, resume, passport country, country of residence, GitHub, LinkedIn, **"Tell us about your experience working in an async and/or remote environment"** | Genuinely global-eligible and no visa needed — but one required personal essay, plus **Ashby caps a candidate at 3 applications per 60 days per company**. |

### Three conclusions

1. **The bottleneck is essays and attestations, not form fields.** Every high-quality
   employer asks at least one question whose answer is personal: why us, describe your
   remote practice, have you read this, declare your AI policy. No crawler fills those.
2. **Platforms cap mass application themselves.** Ashby: 3 per 60 days per company.
   LinkedIn: daily Easy Apply limit plus a speed limit. Wellfound: max active
   applications. A realistic ceiling is tens per day across all platforms — not hundreds.
   "100 applications right now" is not a thing the market permits.
3. **A US-centric feed is mostly not viable from India.** Of the roles sampled, most are
   onsite or region-locked (AMER/EMEA). The viable subset is small: explicitly global
   remote, or employers who sponsor. Filtering for that is worth more than tenfold volume.

### So the system needs a Tier-4 draft-and-approve loop, not a bigger sprayer

The correct architecture for this is what the audit already called for: generate a
grounded draft answer from verified profile facts, surface it for one-click approval,
then let the filler use it. That converts an unanswerable required field into a
ten-second human decision — which is the only honest way to reach volume at high-quality
employers.

## Sources

- QuietHire, *Only 22% of Tech Job Applications Get a Response* (500 applications, Jun 2026)
- Kickresume 204-application resume-format test, via IAWP (Apr–Jun 2026)
- ApplicantAide, *Does tailoring your resume work?* (Sep 2026) — the sceptical read, with sources
- Klearskill, *How many applications per posting in 2026* (Oct 2026)
- JobPilot, *Best Time to Submit* (502,847 applications, Feb 2026)
- AIHawk README (32.8k★, 2026) — architecture and the LinkedIn → employer-form pivot
- Dreamwork, *LazyApply Review 2026* — pricing, caps, refund terms
- LinkedIn Help, *Easy Apply limits*; Wellfound Help, *Application limits*
- Ashby referral dataset (38M applications) as reported by Refer/RecruiterInYourPocket
- Appcast application drop-off (92%) as reported by Simplify/NextMantra
- Reddit r/jobs, r/jobsearchhacks, r/recruitinghell threads — anecdotal, used only for
  sentiment and failure modes, never for rates
