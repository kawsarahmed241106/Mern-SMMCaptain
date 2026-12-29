import { useEffect, useState } from 'react';
import { Link, Outlet, useLocation } from 'react-router-dom';
import { BrandLogo } from '../../shared/BrandLogo.jsx';
import { useAuth } from '../AuthContext.jsx';
import { Icon } from './icons.jsx';

/** Sidebar sections. `match` decides which entry is highlighted for the current URL. */
const NAV = [
  {
    heading: 'Overview',
    items: [{ to: '/', label: 'Dashboard', icon: 'dashboard', match: (path) => path === '/' }]
  },
  {
    heading: 'Orders',
    items: [
      { to: '/orders', label: 'Campaign orders', icon: 'orders', match: (path, q) => path === '/orders' && q.get('view') !== 'invoice' },
      { to: '/orders?view=invoice', label: 'Invoice maker', icon: 'invoice', match: (path, q) => path === '/orders' && q.get('view') === 'invoice' },
      { to: '/reports', label: 'Reports', icon: 'report', match: (path) => path === '/reports' }
    ]
  },
  {
    heading: 'Payments',
    items: [{ to: '/payment', label: 'Uddokta', icon: 'wallet', match: (path) => path === '/payment' }]
  },
  {
    heading: 'WhatsApp',
    items: [
      { to: '/whatsapp?tab=settings', label: 'API settings', icon: 'plug', match: (path, q) => path === '/whatsapp' && (q.get('tab') || 'settings') === 'settings' },
      { to: '/whatsapp?tab=templates', label: 'Message templates', icon: 'template', match: (path, q) => path === '/whatsapp' && q.get('tab') === 'templates' },
      { to: '/whatsapp?tab=custom', label: 'Custom messages', icon: 'send', match: (path, q) => path === '/whatsapp' && q.get('tab') === 'custom' },
      { to: '/whatsapp?tab=logs', label: 'Message logs', icon: 'list', match: (path, q) => path === '/whatsapp' && q.get('tab') === 'logs' }
    ]
  },
  {
    heading: 'Site Settings',
    items: [
      { to: '/settings?section=notice', label: 'Notice', icon: 'megaphone', match: (path, q) => path === '/settings' && (q.get('section') || 'notice') === 'notice' },
      { to: '/settings?section=brand', label: 'Brand & Hero', icon: 'brand', match: (path, q) => path === '/settings' && q.get('section') === 'brand' },
      { to: '/settings?section=access', label: 'Access & Support', icon: 'support', match: (path, q) => path === '/settings' && q.get('section') === 'access' }
    ]
  }
];

const TITLES = [
  [/^\/orders/, q => (q.get('view') === 'invoice' ? ['invoice', 'Invoice maker'] : ['orders', 'Campaign orders'])],
  [/^\/reports/, () => ['report', 'Reports']],
  [/^\/payment/, () => ['wallet', 'Payments']],
  [/^\/whatsapp/, () => ['chat', 'WhatsApp']],
  [/^\/settings/, () => ['settings', 'Site settings']],
  [/.*/, () => ['dashboard', 'Dashboard']]
];

export function AdminLayout({ logoUrl }) {
  const { session, logout } = useAuth();
  const location = useLocation();
  const query = new URLSearchParams(location.search);
  const [menuOpen, setMenuOpen] = useState(false);
  const [icon, title] = TITLES.find(([pattern]) => pattern.test(location.pathname))[1](query);

  useEffect(() => setMenuOpen(false), [location.pathname, location.search]);

  return (
    <div className={`admin-app${menuOpen ? ' is-menu-open' : ''}`}>
      <aside className="admin-sidebar" aria-label="Admin navigation">
        <div className="admin-sidebar-brand">
          <BrandLogo className="admin-brand-mark" logoUrl={logoUrl} />
          <span>SMMCaptain <strong>Admin</strong></span>
          <button className="admin-icon-button admin-menu-close" type="button" aria-label="Close menu" onClick={() => setMenuOpen(false)}>
            <Icon name="close" />
          </button>
        </div>
        <nav className="admin-nav">
          {NAV.map(section => (
            <div className="admin-nav-section" key={section.heading}>
              <p className="admin-nav-heading">{section.heading}</p>
              {section.items.map(item => {
                const active = item.match(location.pathname, query);
                return (
                  <Link key={item.to} to={item.to} className={`admin-nav-link${active ? ' is-active' : ''}`} aria-current={active ? 'page' : undefined}>
                    <Icon name={item.icon} />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </div>
          ))}
          <div className="admin-nav-section">
            <a className="admin-nav-link" href="/" target="_blank" rel="noopener">
              <Icon name="globe" />
              <span>View website</span>
              <Icon name="arrow" size={14} className="admin-nav-external" />
            </a>
          </div>
        </nav>
        <div className="admin-sidebar-foot">
          <div className="admin-user">
            <span className="admin-user-avatar" aria-hidden="true">{(session?.admin?.email || 'A').charAt(0).toUpperCase()}</span>
            <span className="admin-user-email" title={session?.admin?.email}>{session?.admin?.email || 'Admin'}</span>
          </div>
          <button className="admin-icon-button" type="button" title="Sign out" aria-label="Sign out" onClick={logout}>
            <Icon name="logout" />
          </button>
        </div>
      </aside>
      <div className="admin-backdrop" onClick={() => setMenuOpen(false)} aria-hidden="true" />

      <div className="admin-main">
        <header className="admin-topbar">
          <button className="admin-icon-button admin-menu-open" type="button" aria-label="Open menu" onClick={() => setMenuOpen(true)}>
            <Icon name="menu" />
          </button>
          <span className="admin-topbar-icon"><Icon name={icon} /></span>
          <span className="admin-topbar-title">{title}</span>
          <span className="admin-topbar-status"><span className="admin-dot" aria-hidden="true" />SMMCaptain Admin</span>
        </header>
        <main className="admin-content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
