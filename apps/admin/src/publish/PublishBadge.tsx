import { useUiLanguage } from '../i18n/UiLanguage.tsx';
import { href } from '../useRoute.ts';
import type { Publish } from './usePublishStatus.ts';
import { badgeText, stateTone } from './publish.ts';

const SYMBOLS = { ok: '✓', busy: '…', bad: '!' } as const;

/**
 * the header's publish badge. A link to the publish view that says whether the site was updated after the last save.
 * Its text is the link's name; below 640 px only the symbol shows (a shape, not only a color), so the header does not
 * overflow. It is a polite live region: a build that ends is announced.
 */
export function PublishBadge({ publish, current }: { publish: Publish; current: boolean }) {
  const { t } = useUiLanguage();
  const state = publish.status?.state;
  return (
    <div role="status" className="publish-region">
      {state && !publish.failed && (
        <a
          className={`publish-badge tone-${stateTone(state)}`}
          href={href.publish}
          aria-label={badgeText(state, t)}
          aria-current={current ? 'page' : undefined}
        >
          <span aria-hidden="true" className="publish-symbol">
            {SYMBOLS[stateTone(state)]}
          </span>
          <span aria-hidden="true" className="publish-text">
            {badgeText(state, t)}
          </span>
        </a>
      )}
    </div>
  );
}
