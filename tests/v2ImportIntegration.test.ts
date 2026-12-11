/**
 * End-to-end: real V2 data → IndexedDB → dedupe protection.
 *
 * This is the parity gate for Phase 9 (V2 migration), pulled forward because it
 * is cheap once the importers exist and it proves the one thing that must never
 * break: V4 must not re-apply to a job V2 already submitted.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createDb, getMeta, storeCounts, type AutoApplyDB } from '@/core/database/db';
import { importV2IntoDatabase, type V2RawInput } from '@/core/import/v2/importAll';
import { findDuplicate } from '@/core/dedupe/dedupe';
import type { V2Profile } from '@/core/import/v2/profile';

const FIX = join(import.meta.dirname, 'fixtures', 'v2');

// The fixtures are a snapshot of a real V2 ledger and contain personal data, so
// they are deliberately not committed (see fixtures/v2/README.md). Skip this
// suite when the snapshot is absent — CI has no copy — instead of failing.
const FIXTURES_PRESENT = existsSync(join(FIX, 'applications.csv'));
const describeWithFixtures = FIXTURES_PRESENT ? describe : describe.skip;
const read = (rel: string) => readFileSync(join(FIX, rel), 'utf8');
const readJson = (rel: string) => JSON.parse(read(rel));

const input = (): V2RawInput => ({
  applicationsCsv: read('applications.csv'),
  answers: readJson('answers.json'),
  unknownQuestions: readJson('unknown_questions.json'),
  queueState: readJson('queue_state.json'),
  profile: readJson('profile.json') as V2Profile,
  queues: {
    wellfound: read('queue/wellfound.jsonl'),
    atsOverflow: read('queue/ats_overflow.jsonl'),
    browser: read('queue/browser.jsonl'),
  },
});

let db: AutoApplyDB;

beforeEach(async () => {
  db = createDb(`test-import-${Math.random().toString(36).slice(2)}`);
  await db.open();
});

afterEach(async () => {
  await db.delete();
});

describeWithFixtures('V2 → IndexedDB migration', () => {
  it('lands the whole ledger and reports honest counts', async () => {
    const report = await importV2IntoDatabase(db, input());

    expect(report.submitted).toBe(1918);
    expect(report.overflow).toBe(933);
    expect(report.ignored).toBe(26);
    expect(report.answers + 3).toBe(204);
    expect(report.openQuestions).toBe(258);
    expect(report.jobs).toBeGreaterThan(6000);
    expect(report.conflicts).toBeGreaterThanOrEqual(3);

    // The report must match what is actually in the database.
    expect(await db.applications.count()).toBe(report.applications);
    expect(await db.applicationEvents.count()).toBe(report.events);
    expect(await db.answers.count()).toBe(report.answers);
    expect(await db.unknownQuestions.count()).toBe(report.openQuestions);
    expect(await db.profiles.count()).toBe(1);
  });

  it('marks every confirmed submission as SUBMITTED in the store', async () => {
    await importV2IntoDatabase(db, input());
    const submitted = await db.applications.where('state').equals('SUBMITTED').count();
    expect(submitted).toBe(1918);
  });

  it('blocks re-application to a job V2 already submitted to', async () => {
    await importV2IntoDatabase(db, input());

    const one = await db.applications.where('state').equals('SUBMITTED').first();
    expect(one).toBeDefined();

    const verdict = await findDuplicate(db, {
      platform: one!.platform,
      platformJobId: one!.platformJobId,
    });
    expect(verdict).toMatchObject({ duplicate: true, permanent: true });
  });

  it('blocks by canonical URL even when the platform id is unseen', async () => {
    await importV2IntoDatabase(db, input());
    const one = await db.applications.where('state').equals('SUBMITTED').first();
    const verdict = await findDuplicate(db, {
      platform: 'another-board',
      platformJobId: 'brand-new-id',
      applyUrl: one!.url,
    });
    expect(verdict).toMatchObject({ duplicate: true });
  });

  it('is idempotent: re-running the import does not duplicate anything', async () => {
    const first = await importV2IntoDatabase(db, input());
    const before = await storeCounts(db);
    const second = await importV2IntoDatabase(db, input());
    const after = await storeCounts(db);

    expect(second.applications).toBe(first.applications);
    expect(after).toEqual(before);
  });

  it('records the dedupe ledger in meta so the UI can show it survived', async () => {
    await importV2IntoDatabase(db, input());
    expect(await getMeta(db, 'v2.submittedCount')).toBe('1918');
    const ledger = JSON.parse((await getMeta(db, 'v2.ledger')) ?? '[]');
    expect(ledger.length).toBe(2066);
  });

  it('persists the profile as unconfirmed so live mode stays blocked', async () => {
    await importV2IntoDatabase(db, input());
    const profile = await db.profiles.get('profile:primary');
    expect(profile?.factsConfirmed).toBe(false);
    const facts = await db.profileFacts.where('profileId').equals('profile:primary').count();
    expect(facts).toBeGreaterThan(5);
  });

  it('keeps overflow jobs as dispatchable records, not dead skips', async () => {
    await importV2IntoDatabase(db, input());
    const overflow = await db.jobs.where('platform').equals('ats_overflow').count();
    expect(overflow).toBeGreaterThan(0);
  });
});
