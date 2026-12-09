import type { I18n } from '../i18n/i18n.ts';

/** How many pages `total` items make (at least 1, so an empty list is "page 1 of 1" and shows no controls). */
export const pageCount = (total: number, pageSize: number): number => Math.max(1, Math.ceil(total / pageSize));

/** "Página 2 de 3" / "Page 2 of 3". */
export const pageLabel = (page: number, pages: number, i18n: I18n): string => i18n.t('paging.page', { page, pages });
