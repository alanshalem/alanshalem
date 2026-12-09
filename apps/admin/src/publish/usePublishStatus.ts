import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api/client.ts';
import { errorMessage } from '../api/problem.ts';
import type { PublishStatus } from '../api/types.ts';
import type { Notice } from '../components/Banner.tsx';
import { useUiLanguage } from '../i18n/UiLanguage.tsx';
import { CONTENT_SAVED_EVENT, pollDelay, SAVE_WATCH_MS } from './publish.ts';

export interface Publish {
  /** Null until the first answer. */
  readonly status: PublishStatus | null;
  /** The last ask failed (the API did not answer): the badge says nothing rather than something old. */
  readonly failed: boolean;
  readonly busy: boolean;
  readonly notice: Notice | null;
  refresh(): void;
  publishAgain(): void;
}

/**
 * Whether the site was updated after the last save. The shell keeps one: the header's badge and the publish view
 * share it. It asks every minute, every few seconds while the builder is building and for a while after a save (the
 * `CONTENT_SAVED_EVENT` the API client announces), and again when the window gets the focus back. It does not ask before
 * there is a session (`enabled`). `onError` returns true
 * when it handled the failure (an expired session).
 */
export function usePublishStatus(onError: (caught: unknown) => boolean, enabled: boolean): Publish {
  const { t } = useUiLanguage();
  const [status, setStatus] = useState<PublishStatus | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const latest = useRef<PublishStatus | null>(null);
  const watchUntil = useRef(0);
  const timer = useRef<number | undefined>(undefined);
  const askNow = useRef<() => void>(() => undefined);

  useEffect(() => {
    if (!enabled) return undefined;
    let active = true;
    const schedule = (): void => {
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => void ask(), pollDelay(latest.current, Date.now(), watchUntil.current));
    };
    const ask = async (): Promise<void> => {
      window.clearTimeout(timer.current);
      try {
        const next = await api.publish.status();
        if (!active) return;
        latest.current = next;
        setStatus(next);
        setFailed(false);
      } catch (caught) {
        if (active && !onError(caught)) setFailed(true);
      }
      if (active) schedule();
    };
    // The builder starts two seconds after the save: ask a moment later, then keep asking quickly for a while.
    const onSaved = (): void => {
      watchUntil.current = Date.now() + SAVE_WATCH_MS;
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => void ask(), 1_000);
    };
    askNow.current = () => void ask();
    void ask();
    window.addEventListener(CONTENT_SAVED_EVENT, onSaved);
    window.addEventListener('focus', askNow.current);
    return () => {
      active = false;
      window.clearTimeout(timer.current);
      window.removeEventListener(CONTENT_SAVED_EVENT, onSaved);
      window.removeEventListener('focus', askNow.current);
    };
  }, [onError, enabled]);

  const refresh = useCallback(() => askNow.current(), []);

  const publishAgain = useCallback(() => {
    setBusy(true);
    setNotice(null);
    api.publish
      .again()
      .then((next) => {
        latest.current = next;
        setStatus(next);
        setFailed(false);
        watchUntil.current = Date.now() + SAVE_WATCH_MS;
        setNotice({ kind: 'ok', text: t('publish.requested') });
        askNow.current();
      })
      .catch((caught: unknown) => {
        if (!onError(caught)) setNotice({ kind: 'error', text: errorMessage(caught, t('publish.requestFailed')) });
      })
      .finally(() => setBusy(false));
  }, [onError, t]);

  return { status, failed, busy, notice, refresh, publishAgain };
}
