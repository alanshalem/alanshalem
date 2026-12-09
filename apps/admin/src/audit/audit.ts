import type { AuditOutcome } from '../api/types.ts';
import { labelFor, type MessageKey, type Translate } from '../i18n/i18n.ts';

/*
 * The audit log's viewer: the filters it sends, the range it checks and how a line reads. Pure: no React, no DOM.
 * `test/labels.test.ts` reads the API's action keys, so a new action fails there until it has its sentence.
 */

/** Lines per page (the API's default page size). */
export const AUDIT_PAGE_SIZE = 20;

export const AUDIT_OUTCOMES: readonly AuditOutcome[] = ['succeeded', 'rejected', 'failed'];

/** The groups to filter by: the prefix of the action keys (`posts.update` is in `posts.`). */
export const AUDIT_GROUPS: readonly string[] = [
  'auth.',
  'posts.',
  'settings.',
  'hero.',
  'media.',
  'publish.',
  'exports.',
];

export interface AuditFilter {
  /** A group (`posts.`) or one action; blank = every action. */
  readonly action: string;
  readonly outcome: AuditOutcome | '';
  /** `yyyy-MM-dd` (UTC days, both included); blank = no limit. */
  readonly from: string;
  readonly to: string;
}

export const EMPTY_AUDIT_FILTER: AuditFilter = { action: '', outcome: '', from: '', to: '' };

export const hasActiveFilter = (filter: AuditFilter): boolean =>
  filter.action.trim() !== '' || filter.outcome !== '' || filter.from.trim() !== '' || filter.to.trim() !== '';

/** The last day before the first one: the API refuses it, so the form says so before the round trip. */
export const rangeInvalid = ({ from, to }: AuditFilter): boolean => from !== '' && to !== '' && to < from;

/** The query string of the viewer's request: the page, and each filter that is set. */
export function auditQuery(filter: AuditFilter, page: number, pageSize: number = AUDIT_PAGE_SIZE): string {
  const parts = [`page=${page}`, `pageSize=${pageSize}`];
  for (const name of ['action', 'outcome', 'from', 'to'] as const) {
    const value = filter[name].trim();
    if (value !== '') parts.push(`${name}=${encodeURIComponent(value)}`);
  }
  return `?${parts.join('&')}`;
}

/** What a line did, in the UI language; an action this admin has no sentence for yet shows its key. */
export const actionLabel = (action: string, t: Translate): string => labelFor(`audit.action.${action}`, action, t);

export interface DetailRow {
  readonly label: string;
  readonly value: string;
}

/** A group's name in the UI language. */
export const groupLabel = (group: string, t: Translate): string => labelFor(`audit.group.${group}`, group, t);

/** One value of a line's details as text: yes/no for a boolean, compact JSON for anything nested. */
function detailValue(key: string, value: unknown, t: Translate): string {
  if (typeof value === 'boolean') return t(value ? 'audit.yes' : 'audit.no');
  if (typeof value === 'string' || typeof value === 'number') return String(value);
  return JSON.stringify(value);
}

/**
 * A line's details (the API stores them as JSON) as labelled rows. Details that are not an object (they should always
 * be) show as one row without a label instead of breaking the list.
 */
export function detailRows(details: string | null, t: Translate): DetailRow[] {
  if (details === null || details.trim() === '') return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(details);
  } catch {
    return [{ label: '', value: details }];
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return [{ label: '', value: details }];
  return Object.entries(parsed).map(([key, value]) => ({
    label: labelFor(`audit.detail.${key}`, key, t),
    value: detailValue(key, value, t),
  }));
}

/** The key of an outcome's name. */
export const outcomeKey = (outcome: AuditOutcome): MessageKey => `audit.outcome.${outcome}`;
