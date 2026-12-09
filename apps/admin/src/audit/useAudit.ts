import { useEffect, useState } from 'react';
import { api } from '../api/client.ts';
import type { AuditEntry, ListPage } from '../api/types.ts';
import type { Notice } from '../components/Banner.tsx';
import { useUiLanguage } from '../i18n/UiLanguage.tsx';
import { EMPTY_AUDIT_FILTER, rangeInvalid, type AuditFilter } from './audit.ts';

export interface Audit {
  /** What the form shows (not applied until "Filtrar"). */
  readonly draft: AuditFilter;
  readonly applied: AuditFilter;
  readonly page: number;
  readonly list: ListPage<AuditEntry> | null;
  readonly loadFailed: boolean;
  readonly notice: Notice | null;
  /** Bumped after every applied filter: the view moves the focus to the result's heading. */
  readonly applications: number;
  edit(change: Partial<AuditFilter>): void;
  apply(): void;
  clear(): void;
  showPage(page: number): void;
  reload(): void;
}

/** The audit log: the filters, the page and the result. A bad range is refused before the request. */
export function useAudit(onError: (caught: unknown) => boolean): Audit {
  const { t } = useUiLanguage();
  const [draft, setDraft] = useState<AuditFilter>(EMPTY_AUDIT_FILTER);
  const [applied, setApplied] = useState<AuditFilter>(EMPTY_AUDIT_FILTER);
  const [page, setPage] = useState(1);
  const [list, setList] = useState<ListPage<AuditEntry> | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [reloads, setReloads] = useState(0);
  const [applications, setApplications] = useState(0);

  useEffect(() => {
    let active = true;
    setLoadFailed(false);
    api.audit
      .list(applied, page)
      .then((result) => {
        if (active) setList(result);
      })
      .catch((caught: unknown) => {
        if (!active || onError(caught)) return;
        setLoadFailed(true);
      });
    return () => {
      active = false;
    };
  }, [applied, page, reloads, onError, t]);

  const submit = (filter: AuditFilter): void => {
    setNotice(null);
    setPage(1);
    setApplied(filter);
    setApplications((count) => count + 1);
  };

  return {
    draft,
    applied,
    page,
    list,
    loadFailed,
    notice,
    applications,
    edit: (change) => setDraft((current) => ({ ...current, ...change })),
    apply: () => {
      if (rangeInvalid(draft)) {
        setNotice({ kind: 'error', text: t('audit.filter.rangeInvalid') });
        return;
      }
      submit(draft);
    },
    clear: () => {
      setDraft(EMPTY_AUDIT_FILTER);
      submit(EMPTY_AUDIT_FILTER);
    },
    showPage: setPage,
    reload: () => setReloads((count) => count + 1),
  };
}
