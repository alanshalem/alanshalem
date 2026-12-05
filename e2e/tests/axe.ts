import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';

/**
 * An accepted serious/critical violation: the rule, the exact node, and why this specific one is accepted. The
 * acceptance gate is "no serious or critical violations" — every exception must be listed here with its reason, and it
 * must still be present on the page (removing the offending node does not need the exception any more).
 */
export interface AxeException {
  rule: string;
  target: string;
  reason: string;
}

export interface AxeOptions {
  /** Selectors axe must not analyze (for example an area it cannot reach reliably). */
  exclude?: string[];
  exceptions?: AxeException[];
}

interface Violation {
  impact: string;
  id: string;
  target: string;
  detail: string;
}

/**
 * Runs axe on the page and fails on any serious or critical violation that is not listed in `exceptions`. Moderate and
 * minor violations do not fail (the floor is "no serious or critical"); they still show in axe's own report.
 */
export async function expectAxeClean(page: Page, options: AxeOptions = {}): Promise<void> {
  const builder = new AxeBuilder({ page });
  for (const selector of options.exclude ?? []) builder.exclude(selector);
  const results = await builder.analyze();

  const unexpected: Violation[] = [];
  for (const violation of results.violations) {
    if (violation.impact !== 'serious' && violation.impact !== 'critical') continue;
    for (const node of violation.nodes) {
      const target = node.target.join(' ');
      const accepted = (options.exceptions ?? []).some(
        (exception) =>
          exception.rule === violation.id && (target === exception.target || target.startsWith(`${exception.target} `)),
      );
      if (!accepted) {
        const check = (node.any ?? [])
          .map((entry) => `${entry.message}${entry.data ? ` ${JSON.stringify(entry.data)}` : ''}`)
          .join(' · ');
        unexpected.push({
          impact: violation.impact,
          id: violation.id,
          target,
          detail: check,
        });
      }
    }
  }

  const detail = unexpected
    .map(({ impact, id, target, detail: check }) => `${impact} ${id}: ${target}${check ? ` — ${check}` : ''}`)
    .join('\n');
  expect(unexpected.length, `axe serious/critical violations:\n${detail || 'none'}`).toBe(0);
}
