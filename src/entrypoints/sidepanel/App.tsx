import { useEffect, useState } from 'react';
import { getDb, storeCounts } from '@/core/database/db';

/**
 * Phase 2 shell of Mission Control. Deliberately shows real database state
 * rather than placeholder numbers: if the panel renders counts, the storage
 * layer is genuinely working.
 */
export function App() {
  const [counts, setCounts] = useState<Record<string, number> | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const db = getDb();
        await db.open();
        const c = await storeCounts(db);
        setCounts(c);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      }
    })();
  }, []);

  return (
    <div className="min-h-screen bg-neutral-950 p-4 text-neutral-100">
      <header className="flex items-baseline justify-between">
        <h1 className="text-sm font-semibold tracking-tight">MK AutoApply V4</h1>
        <span className="rounded bg-amber-500/15 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider text-amber-400">
          Dry run
        </span>
      </header>

      <p className="mt-1 text-[11px] text-neutral-500">Phase 2 · data layer online</p>

      {error && (
        <div className="mt-3 rounded border border-red-500/40 bg-red-500/10 p-2 text-[11px] text-red-300">
          {error}
        </div>
      )}

      <section className="mt-4">
        <h2 className="text-[10px] font-semibold uppercase tracking-wider text-neutral-500">
          Stores
        </h2>
        <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-[11px]">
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
