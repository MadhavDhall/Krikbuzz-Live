import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { authenticate, getCurrentUser, signOut } from '../lib/api.js';

const AuthContext = createContext(null);

function userDetails(user) {
  return user ? {
    id: user.id,
    name: user.name,
    email: user.email,
    isAdmin: Boolean(user.isAdmin),
    role: user.role,
  } : null;
}

/** @param {{ children: import('react').ReactNode }} props @returns {JSX.Element} */
export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    getCurrentUser()
      .then(currentUser => setUser(userDetails(currentUser)))
      .catch(() => setUser(null))
      .finally(() => setIsLoading(false));
  }, []);

  const authenticateUser = useCallback(async (mode, form) => {
    const result = await authenticate(mode, form);
    setUser(userDetails(result.user));
    return result.user;
  }, []);

  const logout = useCallback(async () => {
    await signOut();
    setUser(null);
  }, []);

  const value = useMemo(() => ({
    user,
    isLoading,
    login: form => authenticateUser('login', form),
    signup: form => authenticateUser('signup', form),
    logout,
  }), [user, isLoading, authenticateUser, logout]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

/** @returns {{ user: { id: string, name: string, email: string, isAdmin: boolean, role: string } | null, isLoading: boolean, login: Function, signup: Function, logout: Function }} */
export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside AuthProvider');
  return context;
}
