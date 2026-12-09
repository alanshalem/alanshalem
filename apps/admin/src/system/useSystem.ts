import { useEffect, useState } from 'react';
import { api } from '../api/client.ts';
import type { BackupStatus, SystemHealth } from '../api/types.ts';
import type { ErrorFilter } from './system.ts';

export interface System {
  readonly filter: ErrorFilter;
  readonly backup: BackupStatus | null;
  readonly backupFailed: boolean;
  readonly health: SystemHealth | null;
  readonly healthFailed: boolean;
  /** When the data was read: the ages on the screen count from here, so the screen does not change by itself. */
  readonly readAtMs: number;
  showFilter(filter: ErrorFilter): void;
  reload(): void;
}

/**
 * The system screen's data: the backup card and the health (recent errors and jobs) are read apart, so a failing one
 * never hides the other. `onError` returns true when it handled the failure (an expired session).
 */
export function useSystem(onError: (caught: unknown) => boolean): System {
  const [filter, setFilter] = useState<ErrorFilter>('all');
  const [backup, setBackup] = useState<BackupStatus | null>(null);
  const [backupFailed, setBackupFailed] = useState(false);
  const [health, setHealth] = useState<SystemHealth | null>(null);
  const [healthFailed, setHealthFailed] = useState(false);
  const [readAtMs, setReadAtMs] = useState(() => Date.now());
  const [reloads, setReloads] = useState(0);

  useEffect(() => {
    let active = true;
    setBackupFailed(false);
    api.system
      .backup()
      .then((result) => {
        if (!active) return;
        setBackup(result);
        setReadAtMs(Date.now());
      })
      .catch((caught: unknown) => {
        if (active && !onError(caught)) setBackupFailed(true);
      });
    return () => {
      active = false;
    };
  }, [reloads, onError]);

  useEffect(() => {
    let active = true;
    setHealthFailed(false);
    api.system
      .health(filter)
      .then((result) => {
        if (!active) return;
        setHealth(result);
        setReadAtMs(Date.now());
      })
      .catch((caught: unknown) => {
        if (active && !onError(caught)) setHealthFailed(true);
      });
    return () => {
      active = false;
    };
  }, [filter, reloads, onError]);

  return {
    filter,
    backup,
    backupFailed,
    health,
    healthFailed,
    readAtMs,
    showFilter: setFilter,
    reload: () => setReloads((count) => count + 1),
  };
}
