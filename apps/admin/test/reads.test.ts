import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  chartBars,
  chartSummary,
  dayLabel,
  DEFAULT_READS_RANGE,
  niceMax,
  READS_RANGES,
  readsQuery,
} from '../src/reads/reads.ts';
import { i18nFor } from '../src/i18n/i18n.ts';

/* The reads screen: periods, the chart's geometry and how a day reads. */

describe('the periods and the query', () => {
  it('offers 7, 30 and 90 days, 30 by default, and asks the API for that many', () => {
    assert.deepEqual(READS_RANGES, [7, 30, 90]);
    assert.equal(DEFAULT_READS_RANGE, 30);
    assert.equal(readsQuery(7), '?days=7');
  });
});

describe('niceMax: a round top for the scale', () => {
  it('never less than 4 and always at or above the value', () => {
    assert.equal(niceMax(0), 4);
    assert.equal(niceMax(3), 4);
    assert.equal(niceMax(5), 5);
    assert.equal(niceMax(6), 10);
    assert.equal(niceMax(11), 20);
    assert.equal(niceMax(37), 50);
    assert.equal(niceMax(101), 200);
    assert.equal(niceMax(1000), 1000);
  });
});

describe('chartBars', () => {
  const days = [
    { day: '2026-12-07', es: 0, en: 0 },
    { day: '2026-12-08', es: 2, en: 2 },
    { day: '2026-12-09', es: 3, en: 1 },
  ];

  it('stacks English over Spanish inside the box and leaves a day without reads at the bottom with no height', () => {
    const chart = chartBars(days, 300, 100);
    assert.equal(chart.max, 4);
    const [quiet, even, busy] = chart.bars;
    assert.equal(quiet?.esHeight, 0);
    assert.equal(quiet?.enHeight, 0);
    assert.equal(quiet?.esY, 100);
    assert.equal(even?.esHeight, 50);
    assert.equal(even?.enHeight, 50);
    assert.equal(even?.esY, 50);
    assert.equal(even?.enY, 0);
    assert.equal(busy?.esHeight, 75);
    assert.equal(busy?.enHeight, 25);
  });

  it('keeps every bar inside the width, in order, with a gap between them', () => {
    const chart = chartBars(days, 300, 100);
    const xs = chart.bars.map((bar) => bar.x);
    assert.deepEqual(
      [...xs].sort((a, b) => a - b),
      xs,
    );
    for (const bar of chart.bars) assert.ok(bar.x >= 0 && bar.x + bar.width <= 300);
    assert.ok(chart.bars[0]!.x + chart.bars[0]!.width < chart.bars[1]!.x);
  });

  it('no days is no bars', () => {
    assert.deepEqual(chartBars([], 300, 100), { bars: [], max: 4 });
  });
});

describe('how a day and the chart read', () => {
  it('a day is a short date in the UI language, never the neighbouring one', () => {
    assert.equal(dayLabel('2026-12-09', i18nFor('en')), 'Dec 9, 2026');
    assert.match(dayLabel('2026-12-09', i18nFor('es')), /9 dic 2026/);
    assert.match(dayLabel('2026-01-01', i18nFor('en')), /Jan 1, 2026/);
  });

  it('the summary says the period, the total and the busiest day, and an empty period says so', () => {
    const report = {
      days: 3,
      total: 8,
      perDay: [
        { day: '2026-12-08', es: 2, en: 2 },
        { day: '2026-12-09', es: 3, en: 1 },
      ],
    };
    assert.equal(
      chartSummary(report, i18nFor('en')),
      'Reads in the last 3 days: 8 in total. The busiest day was Dec 8, 2026, with 4.',
    );
    assert.match(chartSummary(report, i18nFor('es')), /últimos 3 días: 8 en total/);
    assert.equal(chartSummary({ days: 7, total: 0, perDay: [] }, i18nFor('en')), 'No reads in the last 7 days.');
  });
});
