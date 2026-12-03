import {
  Bookmark,
  BookOpen,
  Calendar,
  CheckSquare,
  FileText,
  FolderOpen,
  Globe,
  GraduationCap,
  HelpCircle,
  Layers,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  PlusCircle,
  Scale,
  Search,
  Settings,
  ShieldCheck,
  Timer,
} from 'lucide-react';
import React, { useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { GlobalSearchDialog } from '@/components/common/GlobalSearchDialog';
import { ThemeToggle } from '@/components/common/ThemeToggle';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Sheet, SheetContent, SheetTrigger } from '@/components/ui/sheet';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from '@/components/ui/dialog';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/AuthContext';
import { useUnlock } from '@/contexts/UnlockContext';

interface AppLayoutProps {
  children: React.ReactNode;
}

export function AppLayout({ children }: AppLayoutProps) {
  const { user, profile, signOut, isAdmin, permissions } = useAuth();
  const { unlocked, unlock } = useUnlock();
  const navigate = useNavigate();
  const location = useLocation();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchDialogOpen, setSearchDialogOpen] = useState(false);
  const [unlockOpen, setUnlockOpen] = useState(false);
  const [unlockKey, setUnlockKey] = useState('');

  const allNavItems = [
    { label: 'Dashboard', path: '/', icon: LayoutDashboard, module: 'dashboard' },
    { label: 'My Subjects', path: '/subjects', icon: BookOpen, module: 'subjects' },
    { label: 'Exam Schedule', path: '/exams', icon: Calendar, module: 'exams' },
    { label: 'Study Tasks', path: '/tasks', icon: CheckSquare, module: 'tasks' },
    { label: 'Knowledge Search', path: '/knowledge', icon: Globe, module: 'knowledge' },
    { label: 'Study Library', path: '/library', icon: FolderOpen, module: 'library' },
    { label: 'Study Notes', path: '/notes', icon: FileText, module: 'notes' },
    { label: 'Legal Citations', path: '/citations', icon: Bookmark, module: 'citations' },
    { label: 'Bar Questions', path: '/bar-questions', icon: HelpCircle, module: 'bar_questions' },
    { label: 'Case Digests', path: '/digests', icon: Scale, module: 'digests' },
    { label: 'Codal Provisions', path: '/flashcards', icon: Layers, module: 'flashcards' },
    { label: 'Timed Recitation', path: '/recitation', icon: Timer, module: 'recitation' },
    { label: 'Settings', path: '/settings', icon: Settings, module: 'settings' },
    ...(isAdmin ? [{ label: 'Administration', path: '/admin', icon: ShieldCheck, module: 'admin' }] : []),
    ...(isAdmin ? [{ label: 'Role Management', path: '/roles', icon: ShieldCheck, module: 'roles' }] : []),
  ];

  const LOCKED_MODULES = new Set(['dashboard', 'subjects', 'exams']);
  const navItems = isAdmin
    ? allNavItems
    : allNavItems.filter((item) => {
        if (!unlocked && !LOCKED_MODULES.has(item.module)) return false;
        return permissions.includes(item.module);
      });

  const handleSignOut = async () => {
    await signOut();
    navigate('/login');
  };

  const navList = (
    <nav className="space-y-1 px-2 py-4">
      {navItems.map((item) => {
        const Icon = item.icon;
        const isActive =
          item.path === '/'
            ? location.pathname === '/'
            : location.pathname.startsWith(item.path);

        return (
          <NavLink
            key={item.path}
            to={item.path}
            onClick={() => setMobileMenuOpen(false)}
            className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
              isActive
                ? 'bg-accent/15 text-foreground font-semibold shadow-xs'
                : 'text-muted-foreground hover:bg-muted hover:text-foreground'
            }`}
          >
            <Icon className={`h-4 w-4 shrink-0 ${isActive ? 'text-accent' : ''}`} />
            <span>{item.label}</span>
          </NavLink>
        );
      })}
    </nav>
  );

  return (
    <div className="min-h-dvh bg-background flex flex-col pt-[calc(3.5rem+env(safe-area-inset-top,0px))]">
      {/* Top Header */}
      <header className="fixed top-0 left-0 right-0 z-30 border-b border-border bg-card/80 backdrop-blur-md pt-safe">
        <div className="w-full px-4 sm:px-6 flex items-center justify-between h-14 min-h-14">
          <div className="flex items-center gap-3">
            {/* Mobile Hamburger Menu Toggle */}
            <Sheet open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
              <SheetTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="md:hidden h-11 w-11"
                  aria-label="Open Navigation Menu"
                >
                  <Menu className="h-5 w-5" />
                </Button>
              </SheetTrigger>
              <SheetContent side="left" className="w-72 p-0 flex flex-col">
                <div className="p-4 border-b border-border flex items-center gap-2.5 shrink-0">
                  <div className="p-1.5 rounded-md bg-primary text-primary-foreground">
                    <Scale className="h-5 w-5" />
                  </div>
                  <div>
                    <div className="font-serif font-bold text-base leading-none">LexStudious PH</div>
                    <div className="text-[10px] text-muted-foreground font-mono mt-0.5">Philippine Law Student Assistant</div>
                  </div>
                </div>
                <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain">
                  {navList}
                </div>

                <div className="p-4 pb-[max(1rem,env(safe-area-inset-bottom,0px))] border-t border-border space-y-3 shrink-0 bg-card">
                  <div className="text-xs text-muted-foreground px-1 truncate">
                    {profile?.full_name || user?.email}
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    className="w-full justify-start text-xs min-h-11 text-destructive hover:text-destructive"
                    onClick={handleSignOut}
                  >
                    <LogOut className="h-3.5 w-3.5 mr-2" />
                    Sign Out
                  </Button>
                </div>
              </SheetContent>
            </Sheet>

            {/* Logo */}
            <NavLink to="/" className="flex items-center gap-2.5">
              <div className="p-1.5 rounded-md bg-primary text-primary-foreground">
                <Scale className="h-4 w-4" />
              </div>
              <div className="flex items-baseline gap-2">
                <span className="font-serif text-lg font-bold tracking-tight text-foreground">
                  LexStudious PH
                </span>
                <span className="hidden sm:inline-block text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
                  Law School Study Buddy
                </span>
              </div>
            </NavLink>
          </div>

          {/* Header Actions */}
          <div className="flex items-center gap-2">
            {/* Search Trigger */}
            <Button
              variant="outline"
              size="sm"
              onClick={() => setSearchDialogOpen(true)}
              className="min-h-11 h-11 sm:h-8 px-2.5 sm:w-56 justify-between text-muted-foreground font-normal text-xs"
            >
              <div className="flex items-center gap-1.5">
                <Search className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Search cases, doctrines...</span>
                <span className="sm:hidden">Search</span>
              </div>
              <kbd className="hidden sm:inline-flex pointer-events-none h-4 select-none items-center gap-1 rounded border bg-muted px-1.5 font-mono text-[9px] font-medium text-muted-foreground">
                ⌘K
              </kbd>
            </Button>

            {/* Quick Create Digest CTA */}
            <Button
              size="sm"
              onClick={() => navigate('/digests/new')}
              className="min-h-11 h-11 sm:h-8 text-xs bg-primary text-primary-foreground hover:bg-primary/90"
            >
              <PlusCircle className="h-3.5 w-3.5 mr-1 sm:inline" />
              <span className="hidden sm:inline">New Digest</span>
              <span className="sm:hidden">Digest</span>
            </Button>

            <ThemeToggle />

            {/* User Avatar / Year level badge */}
            <div className="hidden lg:flex items-center gap-2 pl-2 border-l border-border">
              <div className="h-7 w-7 rounded-full bg-muted flex items-center justify-center font-serif text-xs font-semibold text-foreground">
                {profile?.full_name ? profile.full_name.trim()[0].toUpperCase() : 'L'}
              </div>
              <div className="text-left text-xs leading-none">
                <div className="font-medium text-foreground max-w-[120px] truncate">
                  {profile?.full_name || 'Law Student'}
                </div>
                <div className="text-[10px] text-muted-foreground font-mono mt-0.5">
                  {profile?.year_level || '1L'}
                </div>
              </div>
            </div>
          </div>
        </div>
      </header>

      {/* Main Content Body */}
      <div className="flex flex-1 w-full items-start">
        {/* Desktop Sidebar (hidden md:flex) */}
        <aside className="hidden md:flex flex-col w-60 shrink-0 border-r border-border bg-card/40 sticky top-[calc(3.5rem+env(safe-area-inset-top,0px))] h-[calc(100dvh-3.5rem-env(safe-area-inset-top,0px))] self-start overflow-hidden">
          <div className="py-2 shrink-0">
            <div className="px-4 py-2 text-[10px] uppercase font-mono tracking-wider text-muted-foreground">
              Study Modules
            </div>
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain">
            {navList}
          </div>
          {!unlocked && !isAdmin && (
            <div className="px-2 pb-2">
              <Button variant="outline" size="sm" className="w-full" onClick={() => setUnlockOpen(true)}>
                <Lock className="h-3.5 w-3.5 mr-2" /> Unlock modules
              </Button>
            </div>
          )}

          {/* Sidebar Footer info */}
          <div className="p-4 border-t border-border space-y-2 shrink-0 bg-card/40 h-[168px] overflow-hidden">
            <div className="rounded-md bg-muted/60 p-2.5 text-xs text-muted-foreground space-y-1">
              <div className="flex items-center gap-1.5 font-medium text-foreground">
                <GraduationCap className="h-3.5 w-3.5 text-accent" />
                <span>Philippine Bar Prep</span>
              </div>
              <p className="text-[11px] leading-tight">
                Non-AI architecture &bull; Built strictly for Philippine legal syllabus standards.
              </p>
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={handleSignOut}
              className="w-full justify-start text-xs min-h-11 text-muted-foreground hover:text-destructive"
            >
              <LogOut className="h-3.5 w-3.5 mr-2" />
              Sign Out
            </Button>
          </div>
        </aside>

        {/* Main Content Area */}
        <main className="flex-1 min-w-0 overflow-x-hidden p-4 sm:p-6 lg:p-8 pb-[max(1rem,env(safe-area-inset-bottom,0px))]">
          {children}
        </main>
      </div>

      {/* Search Modal */}
      <GlobalSearchDialog
        open={searchDialogOpen}
        onOpenChange={setSearchDialogOpen}
      />
    <Dialog open={unlockOpen} onOpenChange={setUnlockOpen}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Unlock modules</DialogTitle>
          <DialogDescription>Enter the secret key to unlock all study modules.</DialogDescription>
        </DialogHeader>
        <Input
          type="password"
          value={unlockKey}
          onChange={(e) => setUnlockKey(e.target.value)}
          placeholder="Secret key"
        />
        <DialogFooter>
          <Button
            onClick={async () => {
              const ok = await unlock(unlockKey);
              if (ok) {
                setUnlockOpen(false);
                setUnlockKey('');
                toast.success('Modules unlocked');
              } else {
                toast.error('Invalid secret key');
              }
            }}
          >
            Unlock
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    </div>
  );
}
