import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { apiRequest } from '../shared/api.js';

const AuthContext = createContext(null);

const SERVER_DOWN = 'Cannot reach the server. Make sure the API is running, then try again.';
const english = error => {
  if (error?.unreachable) error.message = SERVER_DOWN;
  return error;
};

/**
 * Admin session kept in memory only: reloading or closing the tab signs the admin out,
 * matching the original dashboard's behaviour and keeping the token out of storage.
 */
export function AuthProvider({ children }) {
  const [session, setSession] = useState(null); // { token, admin }

  const login = useCallback(async (email, password) => {
    let result;
    try {
      result = await apiRequest('/auth/login', { method: 'POST', body: { email, password } });
    } catch (error) {
      throw english(error);
    }
    setSession({ token: result.token, admin: result.admin });
    return result.admin;
  }, []);

  const logout = useCallback(() => setSession(null), []);

  /** Calls an admin API route; an expired session returns the admin to the sign-in form. */
  const request = useCallback(async (path, options = {}) => {
    try {
      return await apiRequest(path, { ...options, token: session?.token });
    } catch (error) {
      if (error.status === 401 && !options.keepSessionOn401) setSession(null);
      throw english(error);
    }
  }, [session?.token]);

  const value = useMemo(() => ({ session, login, logout, request }), [session, login, logout, request]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
