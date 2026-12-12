import { useEffect, useMemo, useRef, useState } from 'react';
import { useSiteSettings } from '../SettingsContext.jsx';

const icons = {
  headset: (
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 13v-2a9 9 0 0 1 18 0v2" /><path d="M5 13h2a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H6a3 3 0 0 1-3-3v-3a1 1 0 0 1 1-1Zm14 0h-2a2 2 0 0 0-2 2v3a2 2 0 0 0 2 2h1a3 3 0 0 0 3-3v-3a1 1 0 0 0-1-1ZM15 20h-3" /></svg>
  ),
  close: <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m18 6-12 12M6 6l12 12" /></svg>,
  whatsapp: (
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11.5a8.4 8.4 0 0 1-12.5 7.3L3 20l1.3-4.3A8.4 8.4 0 1 1 20 11.5Z" /><path d="M8.5 8.2c.3-.5.6-.5.9-.5h.4c.2 0 .4.1.5.4l.7 1.7c.1.2.1.4-.1.6l-.5.6c-.2.2-.2.4 0 .6.4.7 1.1 1.4 1.8 1.8.2.1.4.1.6-.1l.7-.8c.2-.2.4-.2.6-.1l1.6.8c.3.1.4.3.4.5 0 .4-.2 1.1-.6 1.5-.5.5-1.2.7-2 .5-1.3-.3-2.8-1.1-4.2-2.5-1.1-1.1-1.8-2.4-2-3.4-.2-.7.1-1.3.4-1.6Z" /></svg>
  ),
  call: <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3h10a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z" /><path d="M10 6h4M11 18h2" /></svg>
};

function httpsLinkOn(value, hosts) {
  if (typeof value !== 'string' || !value.trim()) return null;
  try {
    const url = new URL(value);
    const allowed = hosts.some(host => url.hostname === host || url.hostname.endsWith(`.${host}`));
    return url.protocol === 'https:' && allowed ? url.href : null;
  } catch {
    return null;
  }
}

function buildChannels(settings) {
  const channels = [];
  const whatsappDigits = String(settings.supportWhatsapp ?? '8801300400618').replace(/\D/g, '');
  if (whatsappDigits.length >= 8 && whatsappDigits.length <= 15) {
    channels.push({ key: 'whatsapp', title: 'WhatsApp Support', detail: 'Chat Human', href: `https://wa.me/${whatsappDigits}`, icon: 'whatsapp' });
  }
  const community = httpsLinkOn(settings.supportWhatsappCommunityLink ?? 'https://chat.whatsapp.com/IdRgMpDssqZDy68i29Iq2H', ['chat.whatsapp.com']);
  if (community) {
    channels.push({ key: 'community', title: 'WhatsApp Community', detail: 'বিজ্ঞাপনের আপডেট বা নোটিশ পেতে যোগ দিন', href: community, icon: 'whatsapp' });
  }
  const callNumber = String(settings.supportCallNumber ?? '01300400618').trim().replace(/[^\d+]/g, '');
  if (/^\+?\d{8,15}$/.test(callNumber)) {
    channels.push({ key: 'call', title: 'Direct SIM Call', detail: 'খুব জরুরি না হলে কল করবেন না', href: `tel:${callNumber}`, icon: 'call' });
  }
  return channels;
}

/** Floating support button with WhatsApp / community / call links. */
export function SupportWidget() {
  const { settings } = useSiteSettings();
  const [open, setOpen] = useState(false);
  const panelRef = useRef(null);
  const toggleRef = useRef(null);
  const closeRef = useRef(null);
  const wasOpen = useRef(false);
  const channels = useMemo(() => buildChannels(settings), [settings]);

  useEffect(() => {
    if (open) closeRef.current?.focus();
    else if (wasOpen.current) toggleRef.current?.focus();
    wasOpen.current = open;
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = event => {
      if (event.key === 'Escape') {
        setOpen(false);
        return;
      }
      if (event.key !== 'Tab') return;
      const focusable = [...panelRef.current.querySelectorAll('a[href], button:not([disabled])')];
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open]);

  return (
    <>
      <button className="site-support-overlay" type="button" aria-label="Close support panel" hidden={!open} onClick={() => setOpen(false)} />
      <section className="site-support-panel" id="siteSupportPanel" role="dialog" aria-modal="true" aria-labelledby="siteSupportTitle" hidden={!open} ref={panelRef}>
        <header className="site-support-header">
          <div>
            <h2 className="site-support-title" id="siteSupportTitle">Need Support?</h2>
            <p className="site-support-online">● We’re Online 24/7</p>
          </div>
          <button className="site-support-close" type="button" aria-label="Close support panel" ref={closeRef} onClick={() => setOpen(false)}>{icons.close}</button>
        </header>
        <nav className="site-support-links" aria-label="Support channels">
          {channels.map(channel => {
            const external = channel.href.startsWith('https:');
            return (
              <a
                key={channel.key}
                className="site-support-link"
                href={channel.href}
                target={external ? '_blank' : '_self'}
                rel={external ? 'noopener noreferrer' : undefined}
                onClick={() => setOpen(false)}
              >
                <span className="site-support-icon">{icons[channel.icon]}</span>
                <span className="site-support-link-copy"><strong>{channel.title}</strong><small>{channel.detail}</small></span>
              </a>
            );
          })}
        </nav>
        <div className="site-support-footer">© SMMCaptain · Premium Support</div>
      </section>
      <button
        className={`site-support-button${open ? ' is-open' : ''}`}
        type="button"
        ref={toggleRef}
        aria-label={open ? 'Close support options' : 'Open support options'}
        aria-controls="siteSupportPanel"
        aria-expanded={open}
        onClick={() => setOpen(value => !value)}
      >
        <span className="site-support-button-icon">{open ? icons.close : icons.headset}</span>
      </button>
    </>
  );
}
