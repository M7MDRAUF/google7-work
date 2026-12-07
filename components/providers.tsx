'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  GoogleAuthProvider,
  onIdTokenChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import { auth } from '../src/lib/firebase';

type ThemeMode = 'light' | 'dark';

interface AuthContextValue {
  user: User | null;
  idToken: string | null;
  loading: boolean;
  localOwnerMode: boolean;
  isAuthenticated: boolean;
  authError: string | null;
  signInWithGoogle: () => Promise<void>;
  logout: () => Promise<void>;
  authFetch: (input: string, init?: RequestInit) => Promise<Response>;
}

interface ThemeContextValue {
  theme: ThemeMode;
  toggleTheme: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);
const ThemeContext = createContext<ThemeContextValue | null>(null);

export function Providers({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [idToken, setIdToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [localOwnerMode, setLocalOwnerMode] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [theme, setTheme] = useState<ThemeMode>('light');

  // Initialize Light/Dark mode (defaulting to Light per user preference)
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem('zadloop-theme');
      if (saved === 'dark') {
        document.documentElement.classList.add('dark');
        queueMicrotask(() => setTheme('dark'));
      } else {
        document.documentElement.classList.remove('dark');
      }
    } catch {
      document.documentElement.classList.remove('dark');
    }
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next: ThemeMode = prev === 'light' ? 'dark' : 'light';
      if (next === 'dark') {
        document.documentElement.classList.add('dark');
      } else {
        document.documentElement.classList.remove('dark');
      }
      try {
        window.localStorage.setItem('zadloop-theme', next);
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

  // Listen to Firebase Auth state & detect optional local Docker owner mode
  useEffect(() => {
    const unsubscribe = onIdTokenChanged(auth, async (fbUser) => {
      setUser(fbUser);
      if (fbUser) {
        try {
          const token = await fbUser.getIdToken();
          setIdToken(token);
          setLocalOwnerMode(false);
        } catch (err) {
          console.error('Failed to get ID token:', err);
          setIdToken(null);
        }
        setLoading(false);
      } else {
        setIdToken(null);
        // Probe whether local Docker Compose single-owner mode is active on localhost
        try {
          const probe = await fetch('/api/dashboard');
          if (probe.ok) {
            setLocalOwnerMode(true);
          } else {
            setLocalOwnerMode(false);
          }
        } catch {
          setLocalOwnerMode(false);
        } finally {
          setLoading(false);
        }
      }
    });
    return () => unsubscribe();
  }, []);

  const signInWithGoogle = useCallback(async () => {
    setAuthError(null);
    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      const cred = await signInWithPopup(auth, provider);
      const token = await cred.user.getIdToken();
      setUser(cred.user);
      setIdToken(token);
      setLocalOwnerMode(false);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Google Sign-In failed.';
      setAuthError(msg);
    }
  }, []);

  const logout = useCallback(async () => {
    setAuthError(null);
    await signOut(auth);
    setIdToken(null);
    setUser(null);
  }, []);

  const authFetch = useCallback(
    async (input: string, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      let activeToken = idToken;
      if (auth.currentUser) {
        try {
          activeToken = await auth.currentUser.getIdToken();
        } catch {
          // fall back to cached token
        }
      }
      if (activeToken) {
        headers.set('Authorization', `Bearer ${activeToken}`);
      }
      const res = await fetch(input, { ...init, headers });

      // If token expired between renders, force-refresh once and retry
      if (res.status === 401 && auth.currentUser) {
        try {
          const freshToken = await auth.currentUser.getIdToken(true);
          setIdToken(freshToken);
          const retryHeaders = new Headers(init?.headers);
          retryHeaders.set('Authorization', `Bearer ${freshToken}`);
          return fetch(input, { ...init, headers: retryHeaders });
        } catch {
          return res;
        }
      }
      return res;
    },
    [idToken]
  );

  const isAuthenticated = Boolean(user || localOwnerMode);

  return (
    <ThemeContext.Provider value={{ theme, toggleTheme }}>
      <AuthContext.Provider
        value={{
          user,
          idToken,
          loading,
          localOwnerMode,
          isAuthenticated,
          authError,
          signInWithGoogle,
          logout,
          authFetch,
        }}
      >
        {children}
      </AuthContext.Provider>
    </ThemeContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside Providers');
  return ctx;
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used inside Providers');
  return ctx;
}
