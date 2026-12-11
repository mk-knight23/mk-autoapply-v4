# V2 fixture — NOT COMMITTED

`tests/v2Golden.test.ts` replays a real V2 ledger to prove that migration is
idempotent and that dedupe holds against actual data. That ledger contains
personal information, so **it is not in this repository**.

## Why these files are absent

| File | Contains |
|---|---|
| `applications.csv` | ~3 MB of real application history — one row per submission, with company, URL, timestamp and outcome |
| `answers.json` | Personal answer bank used to fill ATS forms |
| `profile.json` | Contact profile: name, email, three phone numbers, city, LinkedIn, resume paths |
| `queue_state.json`, `unknown_questions.json`, `queue/` | In-flight queue state and unresolved questions from real runs |

Publishing any of these would disclose a job search, an answer bank and direct
contact details. They are gitignored deliberately. `src/` never reads them —
only the golden test does.

## Bringing your own fixture

Create the directory and supply files with the same names and shapes:

```bash
mkdir -p tests/fixtures/v2
cp /path/to/your/applications.csv tests/fixtures/v2/
cp /path/to/your/answers.json     tests/fixtures/v2/
cp /path/to/your/profile.json     tests/fixtures/v2/
```

Then run the golden test:

```bash
npx vitest run tests/v2Golden.test.ts
```

## Without the fixture

Every other suite runs on synthetic data:

```bash
npx vitest run --exclude tests/v2Golden.test.ts
```

The golden test is **opt-in**. That is a deliberate trade: the repository
proves its logic in public, and proves it *against real data* only on a machine
that holds that data.

## Shape of `applications.csv`

```csv
timestamp,platform,job_id,title,company,url,status,reason,application_id
2026-12-06T00:10:19,wellfound,5137127,Software Engineer,Example Co,https://example.com/job/1,failed,GraphQL HTTP 404,
```

Required columns: `timestamp`, `platform`, `job_id`, `title`, `company`, `url`,
`status`, `reason`, `application_id`.
