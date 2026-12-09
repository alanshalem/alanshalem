import { useEffect, useRef } from 'react';
import type { AuditEntry } from '../api/types.ts';
import {
  actionLabel,
  AUDIT_GROUPS,
  AUDIT_OUTCOMES,
  AUDIT_PAGE_SIZE,
  detailRows,
  groupLabel,
  hasActiveFilter,
  outcomeKey,
} from '../audit/audit.ts';
import { useAudit } from '../audit/useAudit.ts';
import { LoadFailed } from '../components/LoadFailed.tsx';
import { Banner } from '../components/Banner.tsx';
import { PageHead } from '../components/PageHead.tsx';
import { Paging } from '../components/Paging.tsx';
import { useUiLanguage } from '../i18n/UiLanguage.tsx';
import { pageTitle } from '../navigation/pageTitle.ts';

interface Props {
  onError: (caught: unknown) => boolean;
}

/** who changed what and when, and every login attempt; newest first, filtered, never editable. */
export function AuditPage({ onError }: Props) {
  const { t, plural } = useUiLanguage();
  const audit = useAudit(onError);
  const countRef = useRef<HTMLHeadingElement>(null);

  // A new filter replaces the list under the reader: the focus goes to the result's heading, which says how many.
  useEffect(() => {
    if (audit.applications > 0 && audit.list) countRef.current?.focus();
  }, [audit.applications, audit.list]);

  return (
    <>
      <PageHead heading={t('nav.audit')} documentTitle={pageTitle({ name: 'audit' }, t)} dek={t('audit.dek')} />

      <form
        className="filters"
        aria-label={t('audit.filter.legend')}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          audit.apply();
        }}
      >
        <div className="field">
          <label htmlFor="audit-action">{t('audit.filter.action')}</label>
          <select
            id="audit-action"
            value={audit.draft.action}
            onChange={(event) => audit.edit({ action: event.target.value })}
          >
            <option value="">{t('audit.filter.all')}</option>
            {AUDIT_GROUPS.map((group) => (
              <option key={group} value={group}>
                {groupLabel(group, t)}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="audit-outcome">{t('audit.filter.outcome')}</label>
          <select
            id="audit-outcome"
            value={audit.draft.outcome}
            onChange={(event) => audit.edit({ outcome: event.target.value as (typeof AUDIT_OUTCOMES)[number] | '' })}
          >
            <option value="">{t('audit.filter.allOutcomes')}</option>
            {AUDIT_OUTCOMES.map((outcome) => (
              <option key={outcome} value={outcome}>
                {t(outcomeKey(outcome))}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="audit-from">{t('audit.filter.from')}</label>
          <input
            id="audit-from"
            type="date"
            value={audit.draft.from}
            onChange={(event) => audit.edit({ from: event.target.value })}
          />
        </div>
        <div className="field">
          <label htmlFor="audit-to">{t('audit.filter.to')}</label>
          <input
            id="audit-to"
            type="date"
            value={audit.draft.to}
            onChange={(event) => audit.edit({ to: event.target.value })}
          />
        </div>
        <div className="filters-actions">
          <button type="submit" className="primary">
            {t('audit.filter.apply')}
          </button>
          <button
            type="button"
            onClick={audit.clear}
            disabled={!hasActiveFilter(audit.draft) && !hasActiveFilter(audit.applied)}
          >
            {t('audit.filter.clear')}
          </button>
        </div>
      </form>

      <Banner notice={audit.notice} />

      {audit.loadFailed ? (
        <LoadFailed onRetry={audit.reload} />
      ) : !audit.list ? (
        <p className="empty">{t('common.loading')}</p>
      ) : (
        <section aria-labelledby="audit-count">
          <h2 id="audit-count" ref={countRef} className="list-count" tabIndex={-1}>
            {plural(audit.list.total, 'audit.count')}
          </h2>
          {audit.list.items.length === 0 ? (
            <p className="empty">{t('audit.empty')}</p>
          ) : (
            <ul className="entry-list">
              {audit.list.items.map((entry) => (
                <AuditRow key={entry.id} entry={entry} />
              ))}
            </ul>
          )}
          <Paging page={audit.page} total={audit.list.total} pageSize={AUDIT_PAGE_SIZE} onPage={audit.showPage} />
        </section>
      )}
    </>
  );
}

function AuditRow({ entry }: { entry: AuditEntry }) {
  const { t, formatDateTime } = useUiLanguage();
  const details = detailRows(entry.details, t);
  return (
    <li className="entry">
      <div className="entry-head">
        <h3 className="entry-title">
          {actionLabel(entry.action, t)}
          <span className={entry.outcome === 'succeeded' ? 'chip chip-published' : 'chip chip-error'}>
            {t(outcomeKey(entry.outcome))}
          </span>
        </h3>
        <time className="entry-date" dateTime={entry.atUtc}>
          {formatDateTime(entry.atUtc)}
        </time>
      </div>
      <dl className="facts">
        <div>
          <dt>{t('audit.fact.who')}</dt>
          <dd>{entry.actor ?? t('audit.actor.none')}</dd>
        </div>
        {entry.target && (
          <div>
            <dt>{t('audit.fact.target')}</dt>
            <dd className="break">{entry.target}</dd>
          </div>
        )}
        {entry.ipAddress && (
          <div>
            <dt>{t('audit.fact.ip')}</dt>
            <dd>{entry.ipAddress}</dd>
          </div>
        )}
        {details.map((row, index) => (
          <div key={`${row.label}-${index}`}>
            <dt>{row.label || t('audit.fact.details')}</dt>
            <dd className="break">{row.value}</dd>
          </div>
        ))}
      </dl>
    </li>
  );
}
