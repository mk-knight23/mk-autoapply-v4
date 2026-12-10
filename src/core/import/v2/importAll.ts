/**
 * Full V2 → V4 data migration.
 *
 * Runs inside a single IndexedDB transaction per store group and is idempotent:
 * every record has a deterministic id, so re-running repairs rather than
 * duplicates. The dedupe ledger is written first — nothing else may run until
 * V4 knows which jobs already have an application.
 */
import type { AutoApplyDB } from '../../database/db';
import { setMeta } from '../../database/db';
import { parseCsvWithHeader } from '../csv';
import { importV2Applications } from './applications';
import { importV2Answers } from './answers';
import { importV2Profile, type V2Profile } from './profile';
import { importV2Queues, importV2QueueState } from './queue';

export interface V2RawInput {
  /** Contents of applications.csv. */
  applicationsCsv: string;
  /** Parsed answers.json. */
  answers: Record<string, unknown>;
  /** Parsed logs/unknown_questions.json. */
  unknownQuestions: Record<string, unknown>;
  /** Parsed queue_state.json. */
  queueState: Record<string, unknown>;
  /** Parsed profile.json. */
  profile: V2Profile;
  queues?: {
    wellfound?: string;
    atsOverflow?: string;
    browser?: string;
  };
}

export interface V2ImportReport {
  applications: number;
  submitted: number;
  overflow: number;
  ignored: number;
  events: number;
  answers: number;
  openQuestions: number;
  jobs: number;
  ledgerEntries: number;
  conflicts: number;
  durationMs: number;
}

export async function importV2IntoDatabase(
  db: AutoApplyDB,
  input: V2RawInput,
): Promise<V2ImportReport> {
  const started = Date.now();

  const apps = importV2Applications(parseCsvWithHeader(input.applicationsCsv));
  const answers = importV2Answers(input.answers, input.unknownQuestions);
  const queueState = importV2QueueState(input.queueState);
  const queues = importV2Queues(input.queues ?? {});
  const profile = importV2Profile(input.profile);

  await db.transaction(
    'rw',
    [
      db.applications,
      db.applicationEvents,
      db.answers,
      db.unknownQuestions,
      db.jobs,
      db.profiles,
      db.profileFacts,
      db.meta,
    ],
    async () => {
      await db.applications.bulkPut(apps.applications);
      await db.applicationEvents.bulkPut(apps.events);
      await db.answers.bulkPut(answers.answers);
      await db.unknownQuestions.bulkPut(answers.unknownQuestions);
      await db.jobs.bulkPut(queues.jobs);
      await db.profiles.put(profile.profile);
      await db.profileFacts.bulkPut(profile.facts);

      // Ledger snapshot: both sources, deduped. This is the file that stops
      // V4 from re-applying to anything V2 already submitted to.
      const ledger = new Map<string, { platform: string; platformJobId: string }>();
      for (const k of apps.submittedKeys) ledger.set(`${k.platform}|${k.platformJobId}`, k);
      for (const e of queueState.ledger) ledger.set(`${e.platform}|${e.platformJobId}`, e);

      const now = new Date().toISOString();
      await db.meta.bulkPut([
        { key: 'v2.importedAt', value: now, updatedAt: now },
        { key: 'v2.schema', value: '2', updatedAt: now },
        { key: 'v2.ledgerCount', value: String(ledger.size), updatedAt: now },
        { key: 'v2.ledger', value: JSON.stringify([...ledger.values()]), updatedAt: now },
        {
          key: 'v2.conflicts',
          value: JSON.stringify(profile.conflicts),
          updatedAt: now,
        },
      ]);
      await setMeta(db, 'v2.submittedCount', String(apps.submittedKeys.length));
    },
  );

  return {
    applications: apps.applications.length,
    submitted: apps.applications.filter((a) => a.state === 'SUBMITTED').length,
    overflow: apps.overflow.length,
    ignored: apps.counts.ignored ?? 0,
    events: apps.events.length,
    answers: answers.answers.length,
    openQuestions: answers.unknownQuestions.length,
    jobs: queues.jobs.length,
    ledgerEntries: queueState.ledger.length + apps.submittedKeys.length,
    conflicts: profile.conflicts.length,
    durationMs: Date.now() - started,
  };
}
