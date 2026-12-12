import { useEffect, useState } from 'react';

/** The built-in SMMCaptain logo (client/public/brand), used unless an admin sets another logo URL. */
export const DEFAULT_LOGO = '/brand/logo.png';
export const DEFAULT_FAVICON = '/brand/favicon.png';

const isHttpUrl = value => typeof value === 'string' && /^https?:\/\//i.test(value.trim());

/** Keeps the browser tab icon in sync with the admin-selected logo image. */
export function useFavicon(logoUrl) {
  useEffect(() => {
    const favicon = document.querySelector('link[rel="icon"]');
    if (!favicon) return;
    if (isHttpUrl(logoUrl)) {
      favicon.href = logoUrl.trim();
      favicon.removeAttribute('type');
    } else {
      favicon.href = DEFAULT_FAVICON;
      favicon.type = 'image/png';
    }
  }, [logoUrl]);
}

/**
 * Shows the brand logo inside `className` container: the admin-selected image when one is set,
 * otherwise the built-in logo, and the "S" mark only if an image fails to load.
 */
export function BrandLogo({ logoUrl, className, fallbackClassName, as: Tag = 'span' }) {
  const custom = isHttpUrl(logoUrl) ? logoUrl.trim() : '';
  const [failed, setFailed] = useState({});
  useEffect(() => setFailed({}), [custom]);
  const src = custom && !failed[custom] ? custom : !failed[DEFAULT_LOGO] ? DEFAULT_LOGO : '';
  return (
    <Tag className={className}>
      {src
        ? <img className="brand-logo-image" src={src} alt="" onError={() => setFailed(current => ({ ...current, [src]: true }))} />
        : fallbackClassName ? <span className={fallbackClassName}>S</span> : 'S'}
    </Tag>
  );
}
