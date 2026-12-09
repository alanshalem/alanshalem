import { useCallback, useEffect, useState } from 'react';
import { api, ApiError } from './api/client.ts';
import { UiLanguageSwitch, useUiLanguage } from './i18n/UiLanguage.tsx';
import { AuditPage } from './pages/AuditPage.tsx';
import { LoginPage } from './pages/LoginPage.tsx';
import { PostEditorPage } from './pages/PostEditorPage.tsx';
import { PostsPage } from './pages/PostsPage.tsx';
import { PublishPage } from './pages/PublishPage.tsx';
import { ReadsPage } from './pages/ReadsPage.tsx';
import { SettingsPage } from './pages/SettingsPage.tsx';
import { SystemPage } from './pages/SystemPage.tsx';
import { PublishBadge } from './publish/PublishBadge.tsx';
import { usePublishStatus } from './publish/usePublishStatus.ts';
import { SITE_URL } from './siteUrl.ts';
import { confirmNavigation, href, markViewChange, useRoute, type Route } from './useRoute.ts';

type Session = 'loading' | 'anonymous' | 'authenticated';

/** Which entry of the main navigation a view belongs to (the post editor belongs to Posts). */
const SECTION_OF: Record<Route['name'], 'posts' | 'settings' | 'publish' | 'reads' | 'audit' | 'system'> = {
  posts: 'posts',
  new: 'posts',
  edit: 'posts',
  settings: 'settings',
  publish: 'publish',
  reads: 'reads',
  audit: 'audit',
  system: 'system',
};

export function App() {
  const [session, setSession] = useState<Session>('loading');
  const route = useRoute();
  const { t } = useUiLanguage();

  useEffect(() => {
    api
      .me()
      .then(() => setSession('authenticated'))
      .catch(() => setSession('anonymous'));
  }, []);

  const handleLogout = useCallback(async () => {
    if (!confirmNavigation(null)) return; // unsaved changes: ask before logging out
    await api.logout().catch(() => undefined);
    setSession('anonymous');
  }, []);

  // If the session expires mid-work, any page can report it with this.
  const handleSessionExpired = useCallback((error: unknown): boolean => {
    if (error instanceof ApiError && error.status === 401) {
      setSession('anonymous');
      return true;
    }
    return false;
  }, []);

  const publish = usePublishStatus(handleSessionExpired, session === 'authenticated');

  if (session === 'loading') return <p className="center-note">{t('common.loading')}</p>;
  if (session === 'anonymous') {
    const onLoggedIn = (): void => {
      markViewChange(); // the form goes away: focus moves to the heading of the view that opens
      setSession('authenticated');
    };
    return <LoginPage onLoggedIn={onLoggedIn} />;
  }

  const section = SECTION_OF[route.name];

  return (
    <div className="shell">
      <a className="skip-link" href="#main">
        {t('nav.skip')}
      </a>
      <header className="shell-header">
        <a className="brand" href={href.posts}>
          Admin
        </a>
        <nav className="shell-nav" aria-label={t('nav.sections')}>
          <a href={href.posts} aria-current={section === 'posts' ? 'page' : undefined}>
            {t('nav.posts')}
          </a>
          <a href={href.settings} aria-current={section === 'settings' ? 'page' : undefined}>
            {t('nav.settings')}
          </a>
          <a href={href.reads} aria-current={section === 'reads' ? 'page' : undefined}>
            {t('nav.reads')}
          </a>
          <a href={href.audit} aria-current={section === 'audit' ? 'page' : undefined}>
            {t('nav.audit')}
          </a>
          <a href={href.system} aria-current={section === 'system' ? 'page' : undefined}>
            {t('nav.system')}
          </a>
          {/* Opens in a new tab: the arrow shows it and the hidden text says it (the name starts the same). */}
          <a href={SITE_URL} target="_blank" rel="noopener">
            {t('nav.viewSite')} <span aria-hidden="true">↗</span>
            <span className="visually-hidden"> {t('nav.newTab')}</span>
          </a>
        </nav>
        <PublishBadge publish={publish} current={section === 'publish'} />
        <UiLanguageSwitch />
        <button type="button" className="ghost" onClick={() => void handleLogout()}>
          {t('nav.logout')}
        </button>
      </header>
      <main id="main" className="shell-main" tabIndex={-1}>
        {route.name === 'posts' && <PostsPage onError={handleSessionExpired} />}
        {route.name === 'new' && <PostEditorPage key="new" postId={null} onError={handleSessionExpired} />}
        {route.name === 'edit' && <PostEditorPage key={route.id} postId={route.id} onError={handleSessionExpired} />}
        {route.name === 'settings' && <SettingsPage onError={handleSessionExpired} />}
        {route.name === 'publish' && <PublishPage publish={publish} />}
        {route.name === 'reads' && <ReadsPage onError={handleSessionExpired} />}
        {route.name === 'audit' && <AuditPage onError={handleSessionExpired} />}
        {route.name === 'system' && <SystemPage onError={handleSessionExpired} />}
      </main>
    </div>
  );
}
