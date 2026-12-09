import type { BackupRun, OffsiteCopy } from '../api/types.ts';
import { labelFor, type I18n, type Translate } from '../i18n/i18n.ts';

/*
 * The system screen: the backup card's verdicts, how old a thing is and the filter of the recent errors. Pure:
 * no React, no DOM, `now` always comes in as a parameter.
 */

/** The host's backups run once a day: a good one older than this means the next one did not happen. */
export const BACKUP_STALE_HOURS = 36;

export type BackupHealth = 'ok' | 'failed' | 'stale';

const HOUR = 3_600_000;

/**
 * Whether a backup (or a copy sent off the server) can be trusted: it worked and it is recent. One that failed is failed
 * however recent; one without a date cannot be called ok.
 */
export function backupHealth(run: Pick<BackupRun | OffsiteCopy, 'at' | 'ok'>, nowMs: number): BackupHealth {
  if (!run.ok) return 'failed';
  const at = run.at === null ? Number.NaN : Date.parse(run.at);
  return Number.isNaN(at) || nowMs - at > BACKUP_STALE_HOURS * HOUR ? 'stale' : 'ok';
}

/** "hace 5 h" / "5 h ago": minutes under an hour, hours under two days, days after. A date in the future is "0 min". */
export function ageText(iso: string | null, nowMs: number, t: Translate): string {
  const at = iso === null ? Number.NaN : Date.parse(iso);
  if (Number.isNaN(at)) return '—';
  const minutes = Math.max(0, Math.floor((nowMs - at) / 60_000));
  const age =
    minutes < 60
      ? `${minutes} min`
      : minutes < 48 * 60
        ? `${Math.floor(minutes / 60)} h`
        : `${Math.floor(minutes / (24 * 60))} d`;
  return t('system.age', { age });
}

/** "2 KB" / "5,3 MB", never less than 1 KB. */
function formatSize(bytes: number, i18n: I18n): string {
  const kilobytes = Math.max(1, Math.round(bytes / 1024));
  return kilobytes < 1024 ? `${kilobytes} KB` : `${i18n.formatNumber(bytes / (1024 * 1024), 0)} MB`;
}

/** "2 KB" / "5,3 MB", or a dash when the host did not say. */
export const sizeText = (bytes: number | null, i18n: I18n): string => (bytes === null ? '—' : formatSize(bytes, i18n));

/** The filters of the recent errors, in the order of their switch. */
export const ERROR_FILTERS = ['all', 'error', 'warning'] as const;
export type ErrorFilter = (typeof ERROR_FILTERS)[number];

/** The query string of the health request: none for every level. */
export const healthQuery = (filter: ErrorFilter): string => (filter === 'all' ? '' : `?level=${filter}`);

/** A background job's name in the UI language; one this admin has no name for yet shows as the API calls it. */
export const jobLabel = (name: string, t: Translate): string => labelFor(`system.job.${name}`, name, t);
