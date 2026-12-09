import { LoadFailed } from '../components/LoadFailed.tsx';
import { PageHead } from '../components/PageHead.tsx';
import { useUiLanguage } from '../i18n/UiLanguage.tsx';
import { pageTitle } from '../navigation/pageTitle.ts';
import { dayLabel, READS_RANGES } from '../reads/reads.ts';
import { ReadsChart } from '../reads/ReadsChart.tsx';
import { useReads } from '../reads/useReads.ts';

interface Props {
  onError: (caught: unknown) => boolean;
}

/** Which posts are read and in which language: a chart, the numbers per post and per day, and how it is counted. */
export function ReadsPage({ onError }: Props) {
  const i18n = useUiLanguage();
  const { t } = i18n;
  const reads = useReads(onError);
  const report = reads.report;

  return (
    <>
      <PageHead heading={t('nav.reads')} documentTitle={pageTitle({ name: 'reads' }, t)} dek={t('reads.dek')}>
        <div className="segmented" role="group" aria-label={t('reads.range.legend')}>
          {READS_RANGES.map((range) => (
            <button
              key={range}
              type="button"
              aria-pressed={reads.range === range}
              onClick={() => reads.showRange(range)}
            >
              {t(`reads.range.${range}`)}
            </button>
          ))}
        </div>
      </PageHead>

      {reads.loadFailed ? (
        <LoadFailed onRetry={reads.reload} />
      ) : !report ? (
        <p className="center-note">{t('common.loading')}</p>
      ) : (
        <>
          <section aria-labelledby="reads-total" className="system-section">
            <h2 id="reads-total" className="section-title">
              {t('reads.total')}
            </h2>
            <p className="big-number">{i18n.formatNumber(report.total)}</p>
            <dl className="facts">
              {report.byLanguage.map((item) => (
                <div key={item.lang}>
                  <dt>{t(`reads.lang.${item.lang}`)}</dt>
                  <dd>{i18n.formatNumber(item.reads)}</dd>
                </div>
              ))}
            </dl>
          </section>

          <section aria-labelledby="reads-chart" className="system-section">
            <h2 id="reads-chart" className="section-title">
              {t('reads.chart.title')}
            </h2>
            <ReadsChart perDay={report.perDay} total={report.total} days={report.days} />
            <details className="technical">
              <summary>{t('reads.daily.title')}</summary>
              <div className="table-scroll" tabIndex={0} role="region" aria-label={t('reads.daily.title')}>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th scope="col">{t('reads.daily.day')}</th>
                      <th scope="col">{t('reads.lang.es')}</th>
                      <th scope="col">{t('reads.lang.en')}</th>
                      <th scope="col">{t('reads.daily.total')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.perDay.map((day) => (
                      <tr key={day.day}>
                        <th scope="row">{dayLabel(day.day, i18n)}</th>
                        <td>{day.es}</td>
                        <td>{day.en}</td>
                        <td>{day.es + day.en}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          </section>

          <section aria-labelledby="reads-posts" className="system-section">
            <h2 id="reads-posts" className="section-title">
              {t('reads.table.title')}
            </h2>
            {report.posts.length === 0 ? (
              <p className="empty">{t('reads.table.empty')}</p>
            ) : (
              <div className="table-scroll" tabIndex={0} role="region" aria-label={t('reads.table.title')}>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th scope="col">{t('reads.table.post')}</th>
                      <th scope="col">{t('reads.table.lang')}</th>
                      <th scope="col">{t('reads.table.reads')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.posts.map((post) => (
                      <tr key={post.postId}>
                        <th scope="row">{post.title}</th>
                        <td lang={post.lang}>{t(`reads.lang.${post.lang}`)}</td>
                        <td>{i18n.formatNumber(post.reads)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section aria-labelledby="reads-privacy" className="system-section">
            <h2 id="reads-privacy" className="section-title">
              {t('reads.privacy.title')}
            </h2>
            <p className="help">{t('reads.privacy.body')}</p>
          </section>
        </>
      )}
    </>
  );
}
