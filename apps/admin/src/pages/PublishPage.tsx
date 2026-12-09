import type { BuildRecord } from '../api/types.ts';
import { Banner } from '../components/Banner.tsx';
import { PageHead } from '../components/PageHead.tsx';
import { useUiLanguage } from '../i18n/UiLanguage.tsx';
import { pageTitle } from '../navigation/pageTitle.ts';
import { badgeText, durationText, stateTone } from '../publish/publish.ts';
import type { Publish } from '../publish/usePublishStatus.ts';

/** Whether the site was updated after the last save, why a build failed, and a button to publish again. */
export function PublishPage({ publish }: { publish: Publish }) {
  const { t, formatDateTime } = useUiLanguage();
  const status = publish.status;
  return (
    <>
      <PageHead heading={t('nav.publish')} documentTitle={pageTitle({ name: 'publish' }, t)} dek={t('publish.dek')}>
        <button
          type="button"
          className="primary"
          disabled={publish.busy || status?.state === 'publishing'}
          onClick={publish.publishAgain}
        >
          {publish.busy ? t('publish.requesting') : t('publish.again')}
        </button>
      </PageHead>
      <Banner notice={publish.notice} />

      {publish.failed && !status ? (
        <div className="empty" role="alert">
          <p>{t('load.failed')}</p>
          <button type="button" onClick={publish.refresh}>
            {t('common.retry')}
          </button>
        </div>
      ) : !status ? (
        <p className="empty">{t('common.loading')}</p>
      ) : (
        <>
          <section aria-labelledby="publish-now" className="system-section">
            <h2 id="publish-now" className="section-title">
              {t('publish.now')}
            </h2>
            <p>
              <span className={`chip tone-${stateTone(status.state)}`}>{badgeText(status.state, t)}</span>
            </p>
            <p className="help">{t(`publish.explain.${status.state}`)}</p>
            <dl className="facts">
              {status.active && (
                <div>
                  <dt>{t('publish.active')}</dt>
                  <dd className="break">{status.active}</dd>
                </div>
              )}
              {status.requestedAtUtc && (
                <div>
                  <dt>{t('publish.requestedAt')}</dt>
                  <dd>
                    <time dateTime={status.requestedAtUtc}>{formatDateTime(status.requestedAtUtc)}</time>
                  </dd>
                </div>
              )}
              {status.requestError && (
                <div>
                  <dt>{t('publish.requestError')}</dt>
                  <dd className="break">{status.requestError}</dd>
                </div>
              )}
              {!status.builderReachable && (
                <div>
                  <dt>{t('publish.builder')}</dt>
                  <dd>{t('publish.builderDown')}</dd>
                </div>
              )}
            </dl>
          </section>

          <section aria-labelledby="publish-history" className="system-section">
            <h2 id="publish-history" className="section-title">
              {t('publish.history')}
            </h2>
            {status.history.length === 0 ? (
              <p className="empty">{t('publish.noHistory')}</p>
            ) : (
              <ul className="entry-list">
                {status.history.map((build) => (
                  <BuildRow key={`${build.startedAtUtc}-${build.finishedAtUtc}`} build={build} />
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </>
  );
}

function BuildRow({ build }: { build: BuildRecord }) {
  const { t, formatDateTime } = useUiLanguage();
  return (
    <li className="entry">
      <div className="entry-head">
        <h3 className="entry-title">
          <span className={build.ok ? 'chip chip-published' : 'chip chip-error'}>
            {t(build.ok ? 'publish.build.ok' : 'publish.build.failed')}
          </span>
        </h3>
        <time className="entry-date" dateTime={build.finishedAtUtc}>
          {formatDateTime(build.finishedAtUtc)}
        </time>
      </div>
      <dl className="facts">
        <div>
          <dt>{t('publish.build.started')}</dt>
          <dd>
            <time dateTime={build.startedAtUtc}>{formatDateTime(build.startedAtUtc)}</time>
          </dd>
        </div>
        <div>
          <dt>{t('publish.build.duration')}</dt>
          <dd>{durationText(build.durationMs)}</dd>
        </div>
        {build.release && (
          <div>
            <dt>{t('publish.build.release')}</dt>
            <dd className="break">{build.release}</dd>
          </div>
        )}
      </dl>
      {build.detail && !build.ok && (
        <details className="technical" open>
          <summary>{t('publish.build.error')}</summary>
          <pre>{build.detail}</pre>
        </details>
      )}
    </li>
  );
}
