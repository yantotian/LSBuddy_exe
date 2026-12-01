import type { ReactNode } from 'react';
import { lazy } from 'react';
import { AppLayout } from '@/components/layouts/AppLayout';
import { useAuth } from '@/contexts/AuthContext';
const AdminPage = lazy(() => import('@/pages/AdminPage'));
const AuthPage = lazy(() => import('@/pages/AuthPage'));
const BarQuestionsPage = lazy(() => import('@/pages/BarQuestionsPage'));
const CaseDigestEditorPage = lazy(() => import('@/pages/CaseDigestEditorPage'));
const CaseDigestsListPage = lazy(() => import('@/pages/CaseDigestsListPage'));
const CaseDigestViewPage = lazy(() => import('@/pages/CaseDigestViewPage'));
const DashboardPage = lazy(() => import('@/pages/DashboardPage'));
const ExaminationsPage = lazy(() => import('@/pages/ExaminationsPage'));
const FlashcardsPage = lazy(() => import('@/pages/FlashcardsPage'));
const KnowledgePage = lazy(() => import('@/pages/KnowledgePage'));
const LegalCitationsPage = lazy(() => import('@/pages/LegalCitationsPage'));
const RoleManagementPage = lazy(() => import('@/pages/RoleManagementPage'));
const SettingsPage = lazy(() => import('@/pages/SettingsPage'));
const StudyLibraryPage = lazy(() => import('@/pages/StudyLibraryPage'));
const StudyNotesPage = lazy(() => import('@/pages/StudyNotesPage'));
const StudyTasksPage = lazy(() => import('@/pages/StudyTasksPage'));
const SubjectDetailPage = lazy(() => import('@/pages/SubjectDetailPage'));
const SubjectsPage = lazy(() => import('@/pages/SubjectsPage'));
const TimedRecitationPage = lazy(() => import('@/pages/TimedRecitationPage'));

/** Gate: only super admins may reach child routes, everyone else is redirected. */
function SuperAdminGate({ children }: { children: ReactNode }) {
  const { loading, isAdmin } = useAuth();
  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen" role="status" aria-label="Loading">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary" />
      </div>
    );
  }
  if (!isAdmin) {
    return (
      <div className="flex min-h-screen items-center justify-center p-6">
        <div className="max-w-md text-center">
          <h1 className="font-serif text-2xl font-bold">Access denied</h1>
          <p className="mt-2 text-sm text-muted-foreground">This area is restricted to super administrators.</p>
        </div>
      </div>
    );
  }
  return <>{children}</>;
}

export interface RouteConfig {
  name: string;
  path: string;
  element: ReactNode;
  visible?: boolean;
  /** Accessible without login. Routes without this flag require authentication. */
  public?: boolean;
  /** Only super-admin accounts may open this route. */
  adminOnly?: boolean;
}

export const routes: RouteConfig[] = [
  {
    name: 'Authentication',
    path: '/login',
    element: <AuthPage />,
    public: true,
  },
  {
    name: 'User Administration',
    path: '/admin',
    adminOnly: true,
    element: (
      <SuperAdminGate>
        <AppLayout>
          <AdminPage />
        </AppLayout>
      </SuperAdminGate>
    ),
  },
  {
    name: 'Role Management',
    path: '/roles',
    adminOnly: true,
    element: (
      <SuperAdminGate>
        <AppLayout>
          <RoleManagementPage />
        </AppLayout>
      </SuperAdminGate>
    ),
  },
  {
    name: 'Student Dashboard',
    path: '/',
    element: (
      <AppLayout>
        <DashboardPage />
      </AppLayout>
    ),
  },
  {
    name: 'Subject Management',
    path: '/subjects',
    element: (
      <AppLayout>
        <SubjectsPage />
      </AppLayout>
    ),
  },
  {
    name: 'Subject Detail',
    path: '/subjects/:id',
    element: (
      <AppLayout>
        <SubjectDetailPage />
      </AppLayout>
    ),
  },
  {
    name: 'Case Digest Studio',
    path: '/digests',
    element: (
      <AppLayout>
        <CaseDigestsListPage />
      </AppLayout>
    ),
  },
  {
    name: 'New Case Digest',
    path: '/digests/new',
    element: (
      <AppLayout>
        <CaseDigestEditorPage />
      </AppLayout>
    ),
  },
  {
    name: 'View Case Digest',
    path: '/digests/:id',
    element: (
      <AppLayout>
        <CaseDigestViewPage />
      </AppLayout>
    ),
  },
  {
    name: 'Edit Case Digest',
    path: '/digests/:id/edit',
    element: (
      <AppLayout>
        <CaseDigestEditorPage />
      </AppLayout>
    ),
  },
  {
    name: 'Study Notes',
    path: '/notes',
    element: (
      <AppLayout>
        <StudyNotesPage />
      </AppLayout>
    ),
  },
  {
    name: 'Study Tasks',
    path: '/tasks',
    element: (
      <AppLayout>
        <StudyTasksPage />
      </AppLayout>
    ),
  },
  {
    name: 'Examination Schedule',
    path: '/exams',
    element: (
      <AppLayout>
        <ExaminationsPage />
      </AppLayout>
    ),
  },
  {
    name: 'Legal Citations',
    path: '/citations',
    element: (
      <AppLayout>
        <LegalCitationsPage />
      </AppLayout>
    ),
  },
  {
    name: 'Bar Questions',
    path: '/bar-questions',
    element: (
      <AppLayout>
        <BarQuestionsPage />
      </AppLayout>
    ),
  },
  {
    name: 'Legal Knowledge Search',
    path: '/knowledge',
    element: (
      <AppLayout>
        <KnowledgePage />
      </AppLayout>
    ),
  },
  {
    name: 'Study Library',
    path: '/library',
    element: (
      <AppLayout>
        <StudyLibraryPage />
      </AppLayout>
    ),
  },
  {
    name: 'Codal Flashcards',
    path: '/flashcards',
    element: (
      <AppLayout>
        <FlashcardsPage />
      </AppLayout>
    ),
  },
  {
    name: 'Timed Recitation Drill',
    path: '/recitation',
    element: (
      <AppLayout>
        <TimedRecitationPage />
      </AppLayout>
    ),
  },
  {
    name: 'User Settings',
    path: '/settings',
    element: (
      <AppLayout>
        <SettingsPage />
      </AppLayout>
    ),
  },
];