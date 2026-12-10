import { useEffect, useState } from 'react';
import { getDb, storeCounts } from '@/core/database/db';
import { computeMetrics, type Metrics } from '@/core/orchestration/analytics';
import { getPanic, type PanicRecord } from '@/core/orchestration/session';

/**
 * Phase 4 shell of Mission Control. Every number is a query result: if it
 * renders, it came out of IndexedDB, not out of a constant in this file.
 */
export function App() {
  const [metrics, setMetrics] = useState<Metrics | null>(null);
  const [counts, setCounts] = useState<Record<string, number> | null>(null);
  const [panic, setPanic] = useState<PanicRecord | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const db = getDb();
        await db.open();
        setMetrics(await computeMetrics(db));
        setCounts(await storeCounts(db));
        setPanic(await getPanic(db));
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      }
    })();
  }, []);

  const stat = (label: string, value: number | undefined, tone = 'text-neutral-200') => (
    <div className="border-b border-neutral-800/60 py-1">
      <dt className="text-neutral-500">{label}</dt>
      <dd className={`font-mono ${tone}`}>{value ?? '—'}</dd>
    </div>
  );

  return (
    <div className="min-h-screen bg-neutral-950 p-4 text-neutral-100">
      <header className="flex items-baseline justify-between">
        <h1 className="text-sm font-semibold tracking-tight">MK AutoApply V4</h1>
        <span className="rounded bg-amber-500/15 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider text-amber-400">
          Dry run
        </span>
      </header>

      <p className="mt-1 text-[11px] text-neutral-500">Phase 4 · orchestration online</p>

      {error && (
        <div className="mt-3 rounded border border-red-500/40 bg-red-500/10 p-2 text-[11px] text-red-300">
          {error}
        </div>
      )}

      {panic && (
        <div className="mt-3 rounded border border-red-500/60 bg-red-500/15 p-2 text-[11px] text-red-200">
          PANIC STOP engaged — {panic.reason}
        </div>
      )}

      <section className="mt-4">
        <h2 className="text-[10px] font-semibold uppercase tracking-wider text-neutral-500">Ledger</h2>
        <dl className="mt-2 grid grid-cols-2 gap-x-4 text-[11px]">
          {stat('discovered', metrics?.discovered)}
          {stat('eligible', metrics?.eligible)}
          {stat('attempted', metrics?.attempted)}
          {stat('submitted', metrics?.submitted, 'text-emerald-300')}
          {stat('confirmed', metrics?.confirmed, 'text-emerald-300')}
          {stat('unknown result', metrics?.unknownResult, 'text-amber-300')}
          {stat('needs user', metrics?.needsUser, 'text-amber-300')}
          {stat('failed', metrics?.failed, 'text-red-300')}
        </dl>
        {metrics && (
          <p className="mt-2 text-[10px] text-neutral-600">
            conversion {((metrics.conversion.submittedPerAttempt || 0) * 100).toFixed(1)}% submitted per
            attempt · {((metrics.conversion.confirmedPerSubmitted || 0) * 100).toFixed(1)}% confirmed
          </p>
        )}
      </section>

      <section className="mt-4">
        <h2 className="text-[10px] font-semibold uppercase tracking-wider text-neutral-500">Stores</h2>
        <dl className="mt-2 grid grid-cols-2 gap-x-4 text-[11px]">
          {counts
            ? Object.entries(counts).map(([name, n]) => (
                <div key={name} className="flex justify-between border-b border-neutral-800/60 py-0.5">
                  <dt className="text-neutral-400">{name}</dt>
                  <dd className="font-mono text-neutral-200">{n}</dd>
                </div>
              ))
            : !error && <span className="text-neutral-600">opening database…</span>}
        </dl>
      </section>

      <footer className="mt-4 border-t border-neutral-800 pt-3 text-[10px] leading-relaxed text-neutral-600">
        Live submission requires explicit activation. Unconfirmed profile facts block it.
      </footer>
    </div>
  );
}
