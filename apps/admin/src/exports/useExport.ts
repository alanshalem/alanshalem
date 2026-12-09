import { useState } from 'react';
import { api } from '../api/client.ts';
import { errorMessage } from '../api/problem.ts';
import type { Notice } from '../components/Banner.tsx';
import { useUiLanguage } from '../i18n/UiLanguage.tsx';

export interface PostsExport {
  readonly busy: boolean;
  readonly notice: Notice | null;
  download(): void;
}

/**
 * Downloads the posts as a Markdown zip. The API audits it before the first byte, so a failure here is said, not retried
 * silently. `onError` returns true when it handled the failure (an expired session).
 */
export function usePostsExport(onError: (caught: unknown) => boolean): PostsExport {
  const { t } = useUiLanguage();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);

  const download = (): void => {
    setBusy(true);
    setNotice(null);
    api.exports
      .posts()
      .then(({ blob, fileName }) => {
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = fileName;
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
        setNotice({ kind: 'ok', text: t('export.done', { file: fileName }) });
      })
      .catch((caught: unknown) => {
        if (!onError(caught)) setNotice({ kind: 'error', text: errorMessage(caught, t('export.failed')) });
      })
      .finally(() => setBusy(false));
  };

  return { busy, notice, download };
}
