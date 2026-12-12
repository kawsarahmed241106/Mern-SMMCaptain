import { Link } from 'react-router-dom';
import { BrandLogo } from '../../shared/BrandLogo.jsx';
import { textSetting, useSiteSettings } from '../SettingsContext.jsx';

function BrandName({ settings }) {
  const name = textSetting(settings, 'brandName', 'SMMCaptain.xyz');
  if (name === 'SMMCaptain.xyz') return <div>SMMCaptain<span>.xyz</span></div>;
  return <div>{name}</div>;
}

/** Home page header shows the header note; inner pages link back home. */
export function SiteHeader({ variant = 'home' }) {
  const { settings } = useSiteSettings();
  const logo = <BrandLogo as="div" className="logo" fallbackClassName="logo-fallback" logoUrl={settings.logoImage} />;
  return (
    <header className="topbar">
      <div className="topbar-inner">
        {variant === 'home' ? (
          <>
            <div className="brand">{logo}<BrandName settings={settings} /></div>
            <div className="topnote">{textSetting(settings, 'topNote', 'বুস্ট করুন খুব সহজে')}</div>
          </>
        ) : (
          <>
            <Link className="brand track-brand" to="/">{logo}<BrandName settings={settings} /></Link>
            <Link className="track-home" to="/">মূল পেজে ফিরুন</Link>
          </>
        )}
      </div>
    </header>
  );
}
