import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import type { Session, User } from '@/db/client';
import { supabase } from '@/db/client';
import type { Profile } from '@/types/database';

interface AuthContextType {
  user: User | null;
  session: Session | null;
  profile: Profile | null;
  loading: boolean;
  /** True when the signed-in account is a super administrator. */
  isAdmin: boolean;
  /** Modules/pages the signed-in user may access. */
  permissions: string[];
  refreshProfile: () => Promise<void>;
  refreshPermissions: () => Promise<void>;
  signOut: () => Promise<void>;
  updateProfile: (updates: Partial<Profile>) => Promise<{ error: Error | null }>;
  updateAccount: (updates: { username?: string; password?: string }) => Promise<{ error: Error | null }>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [permissions, setPermissions] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const userRef = useRef<User | null>(null);
  const initializedRef = useRef(false);

  const fetchProfile = async (authUser: User) => {
    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', authUser.id)
        .single();

      if (error && error.code !== 'PGRST116') {
        console.error('Error fetching profile:', error);
        return null;
      } else if (data) {
        return data as Profile;
      } else {
        const { data: newProfile } = await supabase
          .from('profiles')
          .insert({
            id: authUser.id,
            full_name: (authUser.user_metadata as any)?.full_name || authUser.email?.split('@')[0] || 'Law Student',
            email: authUser.email || '',
          })
          .select()
          .single();
        return (newProfile as Profile) || null;
      }
    } catch (err) {
      console.error('Profile fetch failed:', err);
      return null;
    }
  };

  useEffect(() => {
    let mounted = true;
    let requestSeq = 0;

    const applyAuthState = async (currentSession: Session | null) => {
      const currentUser = currentSession?.user ?? null;
      const sameIdentity =
        (!!currentUser && userRef.current?.id === currentUser.id) ||
        (!currentUser && userRef.current === null);
      if (initializedRef.current && sameIdentity) {
        if (mounted) setSession(currentSession);
        return;
      }

      const seq = ++requestSeq;
      initializedRef.current = true;
      userRef.current = currentUser;
      if (mounted) setLoading(true);
      if (!mounted || seq !== requestSeq) return;
      setSession(currentSession);
      setUser(currentUser);
      if (currentUser) {
        try {
          const [nextProfile, permRes] = await Promise.all([
            fetchProfile(currentUser),
            supabase.auth.getPermissions(),
          ]);
          if (!mounted || seq !== requestSeq) return;
          setProfile(nextProfile);
          setPermissions(permRes.data?.modules || []);
        } catch {
          if (!mounted || seq !== requestSeq) return;
          setProfile(null);
          setPermissions([]);
        }
      } else {
        setProfile(null);
        setPermissions([]);
      }
      if (mounted && seq === requestSeq) setLoading(false);
    };

    void supabase.auth.getSession().then(({ data: { session: initialSession } }) => {
      void applyAuthState(initialSession);
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (event, currentSession) => {
        if (event === 'TOKEN_REFRESHED') {
          if (mounted) setSession(currentSession);
          return;
        }
        void applyAuthState(currentSession);
      }
    );

    return () => {
      mounted = false;
      requestSeq += 1;
      subscription.unsubscribe();
    };
  }, []);

  const refreshProfile = async () => {
    if (user) {
      const next = await fetchProfile(user);
      if (next) setProfile(next);
    }
  };

  const refreshPermissions = async () => {
    if (!user) {
      setPermissions([]);
      return;
    }
    try {
      const { data } = await supabase.auth.getPermissions();
      setPermissions(data?.modules || []);
    } catch {
      setPermissions([]);
    }
  };

  const updateProfile = async (updates: Partial<Profile>) => {
    if (!user) return { error: new Error('User not logged in') };
    try {
      const { error } = await supabase
        .from('profiles')
        .update({
          ...updates,
          updated_at: new Date().toISOString(),
        })
        .eq('id', user.id);

      if (error) throw error;
      await refreshProfile();
      return { error: null };
    } catch (err: any) {
      return { error: err };
    }
  };

  const updateAccount = async (updates: { username?: string; password?: string }) => {
    try {
      const { error } = await (supabase.auth as any).updateAccount(updates);
      if (error) throw error;
      const { data } = await supabase.auth.getSession();
      if (data.session) {
        const nextUser = data.session.user as User;
        setSession(data.session);
        if (userRef.current?.id !== nextUser.id) {
          userRef.current = nextUser;
          setUser(nextUser);
        }
      }
      await refreshProfile();
      return { error: null };
    } catch (err: any) {
      return { error: err };
    }
  };

  const signOut = async () => {
    await supabase.auth.signOut();
    userRef.current = null;
    setUser(null);
    setSession(null);
    setProfile(null);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        session,
        profile,
        loading,
        isAdmin: !!user?.is_super_admin || user?.role === 'super_admin',
        permissions,
        refreshProfile,
        refreshPermissions,
        signOut,
        updateProfile,
        updateAccount,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
