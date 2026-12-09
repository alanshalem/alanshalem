import type { DayReads, ReadsReport } from '../api/types.ts';
import type { I18n } from '../i18n/i18n.ts';

/*
 * The reads screen: the periods it offers, the chart's geometry and how a day reads. Pure: no React, no DOM. The numbers
 * come from the API already added up per post, language and day; nothing here knows about a visitor.
 */

/** The periods offered, in days. The API accepts 1 to 365; these are the ones that answer a blog's questions. */
export const READS_RANGES = [7, 30, 90] as const;
export type ReadsRange = (typeof READS_RANGES)[number];
export const DEFAULT_READS_RANGE: ReadsRange = 30;

/** The query string of the report's request. */
export const readsQuery = (days: number): string => `?days=${days}`;

export interface ChartBar {
  readonly day: string;
  readonly es: number;
  readonly en: number;
  readonly x: number;
  readonly width: number;
  /** Spanish at the bottom, English stacked on top of it (SVG y grows downwards). */
  readonly esY: number;
  readonly esHeight: number;
  readonly enY: number;
  readonly enHeight: number;
}

export interface Chart {
  readonly bars: readonly ChartBar[];
  /** The value of the top of the chart: a round number at or above the busiest day, never 0. */
  readonly max: number;
}

/** A round top for the scale: 1, 2, 5 or 10 times a power of ten that holds `value` (at least 4, so a quiet blog is not all full bars). */
export function niceMax(value: number): number {
  if (value <= 4) return 4;
  const power = 10 ** Math.floor(Math.log10(value));
  const step = [1, 2, 5, 10].find((candidate) => candidate * power >= value) ?? 10;
  return step * power;
}

/** The stacked bars of the days in a `width` × `height` box, with a gap between them; a day without reads is a bar of no height. */
export function chartBars(perDay: readonly DayReads[], width: number, height: number): Chart {
  const max = niceMax(Math.max(0, ...perDay.map((day) => day.es + day.en)));
  const slot = perDay.length === 0 ? width : width / perDay.length;
  const barWidth = Math.max(1, slot * 0.7);
  const scale = (reads: number): number => (reads / max) * height;
  return {
    max,
    bars: perDay.map((day, index) => {
      const esHeight = scale(day.es);
      const enHeight = scale(day.en);
      return {
        day: day.day,
        es: day.es,
        en: day.en,
        x: index * slot + (slot - barWidth) / 2,
        width: barWidth,
        esY: height - esHeight,
        esHeight,
        enY: height - esHeight - enHeight,
        enHeight,
      };
    }),
  };
}

/**
 * A `yyyy-MM-dd` day (UTC, as the API counts it) as a short date in the UI language. Read at noon UTC so the browser's zone
 * can never move it to the neighbouring day.
 */
export const dayLabel = (day: string, i18n: I18n): string => i18n.formatDate(`${day}T12:00:00Z`);

/** What the chart says to someone who cannot see it: the period, the total and the busiest day. */
export function chartSummary(report: Pick<ReadsReport, 'perDay' | 'total' | 'days'>, i18n: I18n): string {
  const busiest = report.perDay.reduce<DayReads | null>(
    (best, day) => (day.es + day.en > (best ? best.es + best.en : 0) ? day : best),
    null,
  );
  return busiest
    ? i18n.t('reads.chart.summary', {
        days: report.days,
        total: report.total,
        day: dayLabel(busiest.day, i18n),
        reads: busiest.es + busiest.en,
      })
    : i18n.t('reads.chart.summaryEmpty', { days: report.days });
}
