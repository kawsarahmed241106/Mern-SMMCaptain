import { useSiteSettings } from '../SettingsContext.jsx';

/** Scrolling announcement bar; hidden when the admin notice text is empty. */
export function SiteNotice() {
  const { settings } = useSiteSettings();
  const message = typeof settings.noticeText === 'string' ? settings.noticeText.trim() : '';
  if (!message) return null;
  const duration = `${Math.max(18, Math.min(48, message.length * 0.4))}s`;
  return (
    <aside className="site-notice" aria-label="Website announcement">
      <div className="site-notice-inner">
        <div className="site-notice-track" style={{ '--notice-duration': duration }}>
          <span className="site-notice-copy">{message}</span>
          <span className="site-notice-copy" aria-hidden="true">{message}</span>
        </div>
      </div>
    </aside>
  );
}
