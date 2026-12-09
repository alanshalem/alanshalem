import { useEffect, useState } from 'react';
import { api } from '../api/client.ts';
import type { ReadsReport } from '../api/types.ts';
import { DEFAULT_READS_RANGE, type ReadsRange } from './reads.ts';

export interface Reads {
  readonly range: ReadsRange;
  readonly report: ReadsReport | null;
  readonly loadFailed: boolean;
  showRange(range: ReadsRange): void;
  reload(): void;
}

/** The reads report for the chosen period. `onError` returns true when it handled the failure (an expired session). */
export function useReads(onError: (caught: unknown) => boolean): Reads {
  const [range, setRange] = useState<ReadsRange>(DEFAULT_READS_RANGE);
  const [report, setReport] = useState<ReadsReport | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [reloads, setReloads] = useState(0);

  useEffect(() => {
    let active = true;
    setLoadFailed(false);
    api.reads
      .report(range)
      .then((result) => {
        if (active) setReport(result);
      })
      .catch((caught: unknown) => {
        if (active && !onError(caught)) setLoadFailed(true);
      });
    return () => {
      active = false;
    };
  }, [range, reloads, onError]);

  return { range, report, loadFailed, showRange: setRange, reload: () => setReloads((count) => count + 1) };
}
