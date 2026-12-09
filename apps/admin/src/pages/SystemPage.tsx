import type { BackupRun, ErrorEvent, JobStatus, OffsiteCopy } from '../api/types.ts';
import { LoadFailed } from '../components/LoadFailed.tsx';
import { PageHead } from '../components/PageHead.tsx';
import { useUiLanguage } from '../i18n/UiLanguage.tsx';
import { pageTitle } from '../navigation/pageTitle.ts';
import { ageText, backupHealth, ERROR_FILTERS, jobLabel, sizeText } from '../system/system.ts';
import { useSystem } from '../system/useSystem.ts';

interface Props {
  onError: (caught: unknown) => boolean;
}

/** What the server says about its backups, its background jobs and its recent errors, without opening a shell. */
export function SystemPage({ onError }: Props) {
  const i18n = useUiLanguage();
  const { t } = i18n;
  const system = useSystem(onError);

  return (
    <>
      <PageHead heading={t('nav.system')} documentTitle={pageTitle({ name: 'system' }, t)} dek={t('system.dek')}>
        <button type="button" onClick={system.reload}>
          {t('system.refresh')}
        </button>
      </PageHead>

      <section aria-labelledby="system-backup" className="system-section">
        <h2 id="system-backup" className="section-title">
          {t('system.backup.title')}
        </h2>
        {system.backupFailed ? (
          <LoadFailed onRetry={system.reload} />
        ) : !system.backup ? (
          <p className="empty">{t('common.loading')}</p>
        ) : !system.backup.available || !system.backup.lastBackup ? (
          <p className="empty">
            {t(system.backup.reason === 'unreadable' ? 'system.backup.unreadable' : 'system.backup.missing')}
          </p>
        ) : (
          <dl className="facts backup-card">
            <BackupFact label={t('system.backup.last')} run={system.backup.lastBackup} nowMs={system.readAtMs} />
            {system.backup.lastBackup.sizeBytes !== null && (
              <PlainFact label={t('system.backup.size')} value={sizeText(system.backup.lastBackup.sizeBytes, i18n)} />
            )}
            {system.backup.lastBackup.detail && (
              <PlainFact label={t('system.backup.detail')} value={system.backup.lastBackup.detail} />
            )}
            {system.backup.lastOffsite ? (
              <BackupFact label={t('system.backup.offsite')} run={system.backup.lastOffsite} nowMs={system.readAtMs} />
            ) : (
              <PlainFact label={t('system.backup.offsite')} value={t('system.backup.noOffsite')} />
            )}
          </dl>
        )}
      </section>

      <section aria-labelledby="system-jobs" className="system-section">
        <h2 id="system-jobs" className="section-title">
          {t('system.jobs.title')}
        </h2>
        {system.healthFailed ? (
          <LoadFailed onRetry={system.reload} />
        ) : !system.health ? (
          <p className="empty">{t('common.loading')}</p>
        ) : (
          <ul className="entry-list">
            {system.health.jobs.map((job) => (
              <JobRow key={job.name} job={job} nowMs={system.readAtMs} />
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="system-errors" className="system-section">
        <h2 id="system-errors" className="section-title">
          {t('system.errors.title')}
        </h2>
        <div className="toolbar">
          <div className="segmented" role="group" aria-label={t('system.errors.filter')}>
            {ERROR_FILTERS.map((filter) => (
              <button
                key={filter}
                type="button"
                aria-pressed={system.filter === filter}
                onClick={() => system.showFilter(filter)}
              >
                {t(`system.errors.filter.${filter}`)}
              </button>
            ))}
          </div>
        </div>
        {system.healthFailed ? (
          <LoadFailed onRetry={system.reload} />
        ) : !system.health ? (
          <p className="empty">{t('common.loading')}</p>
        ) : (
          <>
            <p className="help" role="status">
              {t('system.errors.summary', {
                errors: system.health.errorsLast24Hours,
                warnings: system.health.warningsLast24Hours,
              })}{' '}
              {t('system.errors.retention', { days: system.health.retentionDays, max: system.health.maxEvents })}
            </p>
            {system.health.errors.length === 0 ? (
              <p className="empty">{t('system.errors.empty')}</p>
            ) : (
              <ul className="entry-list">
                {system.health.errors.map((event) => (
                  <ErrorRow key={event.id} event={event} />
                ))}
              </ul>
            )}
          </>
        )}
      </section>
    </>
  );
}

function PlainFact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd className="break">{value}</dd>
    </div>
  );
}

function BackupFact({ label, run, nowMs }: { label: string; run: BackupRun | OffsiteCopy; nowMs: number }) {
  const { t, formatDateTime } = useUiLanguage();
  const health = backupHealth(run, nowMs);
  return (
    <div>
      <dt>{label}</dt>
      <dd>
        <span className={health === 'ok' ? 'chip chip-published' : 'chip chip-error'}>
          {t(`system.backup.status.${health}`)}
        </span>{' '}
        {run.at ? (
          <time dateTime={run.at}>
            {formatDateTime(run.at)} · {ageText(run.at, nowMs, t)}
          </time>
        ) : (
          t('system.backup.noDate')
        )}
      </dd>
    </div>
  );
}

function JobRow({ job, nowMs }: { job: JobStatus; nowMs: number }) {
  const { t, formatDateTime } = useUiLanguage();
  return (
    <li className="entry">
      <div className="entry-head">
        <h3 className="entry-title">
          {jobLabel(job.name, t)}
          <span className={job.status === 'ok' ? 'chip chip-published' : 'chip chip-error'}>
            {t(`system.jobStatus.${job.status}`)}
          </span>
        </h3>
      </div>
      <dl className="facts">
        <div>
          <dt>{t('system.job.lastRun')}</dt>
          <dd>
            {job.lastRunAtUtc ? (
              <time dateTime={job.lastRunAtUtc}>
                {formatDateTime(job.lastRunAtUtc)} · {ageText(job.lastRunAtUtc, nowMs, t)}
              </time>
            ) : (
              t('system.job.never')
            )}
          </dd>
        </div>
        {job.durationMs !== null && <PlainFact label={t('system.job.duration')} value={`${job.durationMs} ms`} />}
        {job.message && <PlainFact label={t('system.job.result')} value={job.message} />}
        <PlainFact
          label={t('system.job.schedule')}
          value={
            job.expectedEverySeconds === null
              ? t('system.job.onDemand')
              : t('system.job.every', { hours: Math.round(job.expectedEverySeconds / 3600) })
          }
        />
      </dl>
    </li>
  );
}

function ErrorRow({ event }: { event: ErrorEvent }) {
  const { t, formatDateTime } = useUiLanguage();
  return (
    <li className="entry">
      <div className="entry-head">
        <h3 className="entry-title">
          <span className={event.level === 'warning' ? 'chip chip-warning' : 'chip chip-error'}>
            {t(`system.level.${event.level}`)}
          </span>
          <span className="break">{event.message}</span>
        </h3>
        <time className="entry-date" dateTime={event.atUtc}>
          {formatDateTime(event.atUtc)}
        </time>
      </div>
      <dl className="facts">
        {event.source && <PlainFact label={t('system.errors.source')} value={event.source} />}
        {event.requestPath && <PlainFact label={t('system.errors.path')} value={event.requestPath} />}
      </dl>
      {event.exception && (
        <details className="technical">
          <summary>{t('system.errors.exception')}</summary>
          <pre>{event.exception}</pre>
        </details>
      )}
    </li>
  );
}
