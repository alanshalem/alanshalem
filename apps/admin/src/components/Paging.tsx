import { useUiLanguage } from '../i18n/UiLanguage.tsx';
import { pageCount, pageLabel } from './paging.ts';

interface Props {
  page: number;
  total: number;
  pageSize: number;
  onPage: (page: number) => void;
}

/** "Anterior · Página 2 de 3 · Siguiente" under a paged list (the audit log). Nothing for a single page. */
export function Paging({ page, total, pageSize, onPage }: Props) {
  const i18n = useUiLanguage();
  const pages = pageCount(total, pageSize);
  if (pages === 1) return null;
  return (
    <nav className="paging" aria-label={i18n.t('paging.label')}>
      <button type="button" disabled={page <= 1} onClick={() => onPage(page - 1)}>
        {i18n.t('paging.previous')}
      </button>
      <span>{pageLabel(page, pages, i18n)}</span>
      <button type="button" disabled={page >= pages} onClick={() => onPage(page + 1)}>
        {i18n.t('paging.next')}
      </button>
    </nav>
  );
}
