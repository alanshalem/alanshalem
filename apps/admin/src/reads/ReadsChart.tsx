import { useUiLanguage } from '../i18n/UiLanguage.tsx';
import type { DayReads } from '../api/types.ts';
import { chartBars, chartSummary, dayLabel } from './reads.ts';

const WIDTH = 600;
const HEIGHT = 160;

/**
 * Reads per day as stacked bars (Spanish and English). The picture is for sighted readers: it is hidden from assistive
 * technology (`aria-hidden`) and everything it shows is also in the summary sentence and in the table under it, so no
 * information lives only in a color. The two languages differ by position (stacked) and by pattern, not only by hue.
 */
export function ReadsChart({ perDay, total, days }: { perDay: DayReads[]; total: number; days: number }) {
  const i18n = useUiLanguage();
  const { t } = i18n;
  const chart = chartBars(perDay, WIDTH, HEIGHT);
  const first = perDay[0];
  const last = perDay[perDay.length - 1];

  return (
    <figure className="reads-chart">
      <figcaption>{chartSummary({ perDay, total, days }, i18n)}</figcaption>
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT + 4}`} className="reads-chart-svg" aria-hidden="true" focusable="false">
        <defs>
          <pattern
            id="reads-en-pattern"
            width="6"
            height="6"
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(45)"
          >
            <rect width="6" height="6" className="reads-bar-en" />
            <line x1="0" y1="0" x2="0" y2="6" className="reads-bar-hatch" strokeWidth="2" />
          </pattern>
        </defs>
        <line x1="0" y1={HEIGHT} x2={WIDTH} y2={HEIGHT} className="reads-axis" />
        {chart.bars.map((bar) => (
          <g key={bar.day}>
            <rect x={bar.x} y={bar.esY} width={bar.width} height={bar.esHeight} className="reads-bar-es" />
            <rect x={bar.x} y={bar.enY} width={bar.width} height={bar.enHeight} fill="url(#reads-en-pattern)" />
          </g>
        ))}
      </svg>
      <p className="help reads-chart-scale">
        {first && last && (
          <>
            {dayLabel(first.day, i18n)} – {dayLabel(last.day, i18n)} · {t('reads.chart.max', { max: chart.max })}
          </>
        )}
      </p>
      <ul className="reads-legend" aria-label={t('reads.chart.legend')}>
        <li>
          <span className="reads-swatch reads-swatch-es" aria-hidden="true" /> {t('reads.lang.es')}
        </li>
        <li>
          <span className="reads-swatch reads-swatch-en" aria-hidden="true" /> {t('reads.lang.en')}
        </li>
      </ul>
    </figure>
  );
}
