/**
 * IndexedDB schema (Dexie) — the system of record (spec §15).
 *
 * Every store declared here is required by the spec. `meta` is the single
 * addition: internal bookkeeping for schema version and import ledger, so
 * re-running a V2 import is idempotent.
 *
 * Indexes are chosen for the queries the engine actually makes:
 *  - dedupe by (platform, platformJobId) and by fingerprint
 *  - queue pickup by (state, notBefore)
 *  - analytics by (state, platform) and submittedAt
 */
import Dexie, { type EntityTable } from 'dexie';
import type { Profile, ProfileFact } from '../schemas/profile';
import type { Resume, ResumeVersion, Answer, UnknownQuestion } from '../schemas/resume';
import type { Job, Platform } from '../schemas/platform';
import type { Application, ApplicationEvent, QueueItem } from '../schemas/application';
import type { Settings, ExecutionSession, ErrorRecord } from '../schemas/settings';

export interface MetaRecord {
  key: string;
  value: string;
  updatedAt: string;
}

export type AutoApplyDB = Dexie & {
  profiles: EntityTable<Profile, 'id'>;
  profileFacts: EntityTable<ProfileFact, 'id'>;
  resumes: EntityTable<Resume, 'id'>;
  resumeVersions: EntityTable<ResumeVersion, 'id'>;
  answers: EntityTable<Answer, 'id'>;
  unknownQuestions: EntityTable<UnknownQuestion, 'id'>;
  jobs: EntityTable<Job, 'id'>;
  queue: EntityTable<QueueItem, 'id'>;
  applications: EntityTable<Application, 'id'>;
  applicationEvents: EntityTable<ApplicationEvent, 'id'>;
  platforms: EntityTable<Platform, 'id'>;
  settings: EntityTable<Settings, 'id'>;
  executionSessions: EntityTable<ExecutionSession, 'id'>;
  errorRecords: EntityTable<ErrorRecord, 'id'>;
  meta: EntityTable<MetaRecord, 'key'>;
};

export const DB_NAME = 'mk-autoapply-v4';

/** Bump this and add a `version(n).stores(...).upgrade(...)` block together. */
export const DB_VERSION = 1;

export function createDb(name: string = DB_NAME): AutoApplyDB {
  const db = new Dexie(name) as AutoApplyDB;

  db.version(1).stores({
    // Primary identity + lookup indexes.
    profiles: 'id',
    profileFacts: 'id, profileId, key, [profileId+key]',
    resumes: 'id, category, name',
    resumeVersions: 'id, resumeId, [resumeId+version]',
    answers: 'id, questionNorm, intent, sensitive',
    unknownQuestions: 'id, questionNorm, status, platform, [status+lastSeenAt]',
    jobs: 'id, platform, fingerprint, applyUrl, discoveredAt, companyNorm, [platform+platformJobId]',
    queue: 'id, applicationId, platform, state, notBefore, [state+notBefore]',
    applications:
      'id, jobId, platform, state, fingerprint, submittedAt, dryRun, url, applyUrl, companyNorm, titleNorm, [platform+platformJobId], [state+platform]',
    applicationEvents: 'id, applicationId, at, to, seq, [applicationId+at], [applicationId+seq]',
    platforms: 'id, kind, capability, status, enabled',
    settings: 'id',
    executionSessions: 'id, startedAt',
    errorRecords: 'id, at, platform, recoverable',
    meta: 'key',
  });

  return db;
}

/** Convenience singleton for app code. Tests use `createDb(uniqueName)` instead. */
let singleton: AutoApplyDB | null = null;
export function getDb(): AutoApplyDB {
  if (!singleton) singleton = createDb();
  return singleton;
}

export async function getMeta(db: AutoApplyDB, key: string): Promise<string | null> {
  const row = await db.meta.get(key);
  return row ? row.value : null;
}

export async function setMeta(db: AutoApplyDB, key: string, value: string): Promise<void> {
  await db.meta.put({ key, value, updatedAt: new Date().toISOString() });
}

/** Counts every store — used by the analytics parity test. */
export async function storeCounts(db: AutoApplyDB): Promise<Record<string, number>> {
  const names = [
    'profiles', 'profileFacts', 'resumes', 'resumeVersions', 'answers',
    'unknownQuestions', 'jobs', 'queue', 'applications', 'applicationEvents',
    'platforms', 'settings', 'executionSessions', 'errorRecords',
  ] as const;
  const out: Record<string, number> = {};
  for (const n of names) out[n] = await (db[n] as Dexie.Table).count();
  return out;
}
