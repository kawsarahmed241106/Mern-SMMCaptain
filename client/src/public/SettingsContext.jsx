import { createContext, useContext, useEffect, useState } from 'react';
import { apiRequest } from '../shared/api.js';
import { useFavicon } from '../shared/BrandLogo.jsx';

const SettingsContext = createContext({ settings: {}, loaded: false });

/** Loads the admin-managed website settings once for every public page. */
export function SettingsProvider({ children }) {
  const [state, setState] = useState({ settings: {}, loaded: false });

  useEffect(() => {
    let cancelled = false;
    apiRequest('/settings')
      .then(({ settings }) => { if (!cancelled) setState({ settings: settings || {}, loaded: true }); })
      .catch(error => {
        console.warn('Site settings unavailable; showing page defaults.', error);
        if (!cancelled) setState(current => ({ ...current, loaded: true }));
      });
    return () => { cancelled = true; };
  }, []);

  useFavicon(state.settings.logoImage);
  return <SettingsContext.Provider value={state}>{children}</SettingsContext.Provider>;
}

export const useSiteSettings = () => useContext(SettingsContext);

/** Returns the setting when it is a non-empty string, otherwise the fallback. */
export function textSetting(settings, key, fallback) {
  const value = settings[key];
  return typeof value === 'string' && value.trim() ? value : fallback;
}
