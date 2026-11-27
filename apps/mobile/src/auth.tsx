import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, setSignedOutHandler, tokenStore } from './api';

interface Auth {
  ready: boolean;
  signedIn: boolean;
  signedInWith(token: string): Promise<void>;
  signOut(): Promise<void>;
}
const AuthContext = createContext<Auth | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  useEffect(() => {
    setSignedOutHandler(() => setSignedIn(false));
    void tokenStore.get().then((token) => {
      setSignedIn(Boolean(token));
      setReady(true);
    });
  }, []);
  const value = useMemo<Auth>(
    () => ({
      ready,
      signedIn,
      async signedInWith(token) {
        await tokenStore.set(token);
        setSignedIn(true);
      },
      async signOut() {
        await api.signOut().catch(() => undefined);
        await tokenStore.clear();
        setSignedIn(false);
      },
    }),
    [ready, signedIn],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): Auth {
  const auth = useContext(AuthContext);
  if (!auth) throw new Error('useAuth outside AuthProvider');
  return auth;
}
