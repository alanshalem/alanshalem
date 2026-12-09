import { useUiLanguage } from '../i18n/UiLanguage.tsx';

/** A view whose data did not load: says so right away and offers to try again. */
export function LoadFailed({ onRetry, message }: { onRetry: () => void; message?: string }) {
  const { t } = useUiLanguage();
  return (
    <div className="empty" role="alert">
      <p>{message ?? t('load.failed')}</p>
      <button type="button" onClick={onRetry}>
        {t('common.retry')}
      </button>
    </div>
  );
}
