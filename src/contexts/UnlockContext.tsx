import React, { createContext, useContext, useEffect, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';

const UNLOCK_KEY_STORAGE = 'ls_modules_unlocked';

interface UnlockContextType {
  unlocked: boolean;
  loading: boolean;
  unlock: (key: string) => Promise<boolean>;
  lock: () => void;
}

const UnlockContext = createContext<UnlockContextType | undefined>(undefined);

export const UnlockProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, isAdmin } = useAuth();
  const [unlocked, setUnlocked] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);

  useEffect(() => {
    let cancelled = false;
    const check = async () => {
      if (isAdmin) {
        if (!cancelled) { setUnlocked(true); setLoading(false); }
        return;
      }
      if (!user) {
        if (!cancelled) { setUnlocked(false); setLoading(false); }
        return;
      }
      try {
        const { request } = await import('@/db/client');
        const { res, body } = await request('/api/auth/activation');
        if (!cancelled) {
          const activated = res.ok && body?.data?.activated === true;
          setUnlocked(activated);
          if (activated) localStorage.setItem(UNLOCK_KEY_STORAGE, '1');
          else localStorage.removeItem(UNLOCK_KEY_STORAGE);
        }
      } catch {
        if (!cancelled) {
          setUnlocked(localStorage.getItem(UNLOCK_KEY_STORAGE) === '1');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void check();
    return () => { cancelled = true; };
  }, [user?.id, isAdmin]);

  const unlock = async (key: string): Promise<boolean> => {
    if (isAdmin) { setUnlocked(true); return true; }
    try {
      const { request } = await import('@/db/client');
      const { res, body } = await request('/api/auth/unlock', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key }),
      });
      if (res.ok && body?.data?.activated === true) {
        setUnlocked(true);
        localStorage.setItem(UNLOCK_KEY_STORAGE, '1');
        return true;
      }
      return false;
    } catch {
      return false;
    }
  };

  const lock = () => {
    setUnlocked(false);
    localStorage.removeItem(UNLOCK_KEY_STORAGE);
  };

  return (
    <UnlockContext.Provider value={{ unlocked, loading, unlock, lock }}>
      {children}
    </UnlockContext.Provider>
  );
};

export const useUnlock = () => {
  const ctx = useContext(UnlockContext);
  if (!ctx) throw new Error('useUnlock must be used within UnlockProvider');
  return ctx;
};
