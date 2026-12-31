// The site admin's page (#/admin): settings shared by the whole site (email, AI tutor) and the families on it
// (invites, parent accounts, reset links). Only an admin account sees the link or can open it; the Family page
// keeps what every family has.
import { t } from './i18n.js';
import { useSession } from './session.js';
import { AdminPanel } from './account.jsx';

export function SiteAdminPage() {
  const s = useSession();
  if (!s.loaded) return <p class="muted">{t('content.loading')}</p>;
  if (s.user?.role !== 'admin') return <p class="notice warn">{t('err.admins_only')}</p>;
  return (
    <div id="site-admin">
      <h2 class="page-title">⚙️ {t('nav.siteAdmin')}</h2>
      <p class="muted">{t('admin.site.intro')}</p>
      <div class="admin-grid">
        <a class="card admin-card" href="#/admin/mail" id="mail-admin-link">
          <h3>✉️ {t('mailadmin.title')} →</h3>
          <p>{t('admin.site.mail')}</p>
        </a>
        <a class="card admin-card" href="#/admin/ai" id="ai-admin-link">
          <h3>🤖 {t('ai.title')} →</h3>
          <p>{t('admin.site.ai')}</p>
        </a>
      </div>
      <AdminPanel />
    </div>
  );
}
