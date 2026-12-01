import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { useUnlock } from '@/contexts/UnlockContext';
import { routes } from '@/routes';

interface RouteGuardProps {
  children: React.ReactNode;
}

// System-level public routes (no need to register in routes.tsx)
const SYSTEM_PUBLIC_ROUTES = ['/login', '/403', '/404'];

// Derived from routes.tsx: all routes marked with public: true
const routePublicPaths = routes.filter(r => r.public).map(r => r.path);

const PUBLIC_ROUTES = [...SYSTEM_PUBLIC_ROUTES, ...routePublicPaths];

function matchPublicRoute(path: string, patterns: string[]) {
  return patterns.some(pattern => {
    if (pattern.includes('*')) {
      const regex = new RegExp('^' + pattern.replace(/\*/g, '.*') + '$');
      return regex.test(path);
    }
    return path === pattern;
  });
}

const MODULE_BY_PATH: Record<string, string> = {
  '/': 'dashboard',
  '/subjects': 'subjects',
  '/digests': 'digests',
  '/flashcards': 'flashcards',
  '/recitation': 'recitation',
  '/notes': 'notes',
  '/tasks': 'tasks',
  '/exams': 'exams',
  '/library': 'library',
  '/citations': 'citations',
  '/bar-questions': 'bar_questions',
  '/knowledge': 'knowledge',
  '/settings': 'settings',
  '/admin': 'admin',
  '/roles': 'roles',
};

function moduleForPath(pathname: string): string | null {
  if (pathname === '/') return 'dashboard';
  const seg = '/' + pathname.split('/')[1];
  return MODULE_BY_PATH[seg] || null;
}

export function RouteGuard({ children }: RouteGuardProps) {
  const { user, loading, isAdmin, permissions } = useAuth();
  const { unlocked } = useUnlock();
  const navigate = useNavigate();
  const location = useLocation();
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);

  const LOCKED_ALLOWED = new Set(['dashboard', 'subjects', 'exams']);

  useEffect(() => {
    if (!loading) setHasLoadedOnce(true);
  }, [loading]);

  useEffect(() => {
    if (loading) return;

    const isPublic = matchPublicRoute(location.pathname, PUBLIC_ROUTES);

    if (!user && !isPublic) {
      navigate('/login', { state: { from: location.pathname }, replace: true });
      return;
    }

    if (user && !isAdmin) {
      const mod = moduleForPath(location.pathname);
      if (!unlocked && mod && !LOCKED_ALLOWED.has(mod) && !PUBLIC_ROUTES.includes(location.pathname)) {
        if (location.pathname !== '/') navigate('/', { replace: true });
        return;
      }
      if (mod && !permissions.includes(mod) && !PUBLIC_ROUTES.includes(location.pathname)) {
        // Dashboard itself is not in PUBLIC_ROUTES; avoid infinite loop when user lacks dashboard perm.
        if (mod === 'dashboard') return; // show page state instead of looping
        if (location.pathname !== '/') navigate('/', { replace: true });
      }
    }
  }, [user, loading, location.pathname, navigate, isAdmin, permissions, unlocked]);

  if (loading && !hasLoadedOnce) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary"></div>
      </div>
    );
  }

  return <>{children}</>;
}