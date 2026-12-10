# Documentation index

Four documents, each answering one question. Read them in this order.

| Order | File | Question it answers |
|---|---|---|
| 1 | [`MIGRATION_REPORT.md`](MIGRATION_REPORT.md) | **What exists today?** Audit of V2: code inventory, verified metrics, migration matrix, platform capability classes, data assets, gaps |
| 2 | [`RESEARCH_MASS_SUPPLY.md`](RESEARCH_MASS_SUPPLY.md) | **What actually produces interviews?** Response rates by channel and recency, timing data, live form analysis, measured market shape, operating parameters |
| 3 | [`ANSWER_COVERAGE.md`](ANSWER_COVERAGE.md) | **How many questions can the engine answer?** Measured coverage on 848 real screening questions, and where the remaining volume is |
| 4 | [`FEATURE_MATRIX.md`](FEATURE_MATRIX.md) | **Where is the build?** Capability-by-capability status with the evidence for each row |

## The one-paragraph summary

A real application is not a data-entry problem, it is an attestation problem: every
high-quality employer asks at least one question whose answer is personal ("why us",
"describe your remote practice", "have you read this book"). Volume alone saturates, and
the platforms cap it themselves. What moves the number is channel (employer form 31% vs
job board 14%), freshness (29% inside 72 hours vs 17% after a week), and fit. The engine
is therefore built around a durable queue ordered by recency, a grounded answer bank with
a human approval step for anything personal, and a permanent ledger that makes duplicate
applications impossible.

## Reading the numbers

Every figure in these documents was recounted from data, not copied from a previous
document. Where a number is a vendor claim or an estimate, it is labelled. Where a
capability has not been proven in production, `FEATURE_MATRIX.md` says so.

The V2 README at `/Users/mkazi/Dec AutoApply/README.md` is the operations manual for the
engine that is actually running, including the incident log and the four rules that exist
to prevent duplicate applications.
