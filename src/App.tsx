import React, { Suspense, useEffect, useState } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import IntersectObserver from '@/components/common/IntersectObserver';
import { Toaster } from '@/components/ui/sonner';
import { AuthProvider } from '@/contexts/AuthContext';
import { UnlockProvider } from '@/contexts/UnlockContext';
import { RouteGuard } from '@/components/common/RouteGuard';
import { CLIENT_VERSION, compareClientSemver, fetchVersionInfo, syncPendingMutations } from '@/db/client';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { routes } from './routes';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';

interface VersionNotice {
  serverVersion: string;
  minimumClientVersion: string;
  maintenanceMode: boolean;
  updateAvailable: boolean;
  minimumRequired: boolean;
}

const App: React.FC = () => {
  const [pwaUpdateAvailable, setPwaUpdateAvailable] = useState(false);
  const [versionNotice, setVersionNotice] = useState<VersionNotice | null>(null);

  const { updateServiceWorker } = useRegisterSW({
    onNeedRefresh: () => setPwaUpdateAvailable(true),
    onOfflineReady: () => {},
  });

  const handleUpdateNow = async () => {
    setPwaUpdateAvailable(false);
    navigator.serviceWorker?.addEventListener('controllerchange', () => window.location.reload(), { once: true });
    await updateServiceWorker();
    window.setTimeout(() => window.location.reload(), 2000);
  };

  useEffect(() => {
    const onOnline = () => {
      void syncPendingMutations();
    };
    window.addEventListener('online', onOnline);
    onOnline();
    return () => window.removeEventListener('online', onOnline);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const checkVersion = async () => {
      const info = await fetchVersionInfo();
      if (!info || cancelled) return;
      const updateAvailable = compareClientSemver(info.version, CLIENT_VERSION) > 0;
      const minimumRequired = compareClientSemver(info.minimumClientVersion, CLIENT_VERSION) > 0;
      if (updateAvailable || minimumRequired || info.maintenanceMode) {
        setVersionNotice({
          serverVersion: info.version,
          minimumClientVersion: info.minimumClientVersion,
          maintenanceMode: info.maintenanceMode,
          updateAvailable,
          minimumRequired,
        });
      }
    };
    void checkVersion();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <Router basename={import.meta.env.BASE_URL}>
        <AuthProvider>
          <UnlockProvider>
            <RouteGuard>
          <IntersectObserver />
          <div className="flex flex-col min-h-screen bg-background text-foreground">
            <main className="flex-grow">
              <Suspense fallback={<div className="p-8 text-center text-muted-foreground">Loading…</div>}>
              <Routes>
                {routes.map((route, index) => (
                  <Route
                    key={index}
                    path={route.path}
                    element={route.element}
                  />
                ))}
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </Suspense>
            </main>
          </div>
          <Toaster position="top-right" richColors />
          </RouteGuard>
          </UnlockProvider>
        </AuthProvider>
      <Dialog open={pwaUpdateAvailable} onOpenChange={(open) => !open && setPwaUpdateAvailable(false)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Update available</DialogTitle>
            <DialogDescription>
              A new version of LexStudious PH is ready. Update now to keep your offline data and continue with the latest release.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPwaUpdateAvailable(false)}>
              Later
            </Button>
            <Button onClick={handleUpdateNow}>Update now</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {versionNotice && (
        <Dialog open onOpenChange={(open) => !open && setVersionNotice(null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>
                {versionNotice.maintenanceMode
                  ? 'Maintenance mode'
                  : versionNotice.minimumRequired
                    ? 'Update required'
                    : 'New version available'}
              </DialogTitle>
              <DialogDescription>
                Current version {CLIENT_VERSION}. Server version {versionNotice.serverVersion}; minimum supported version {versionNotice.minimumClientVersion}.
                You can continue offline, but sync and new features may require an update.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="outline" onClick={() => setVersionNotice(null)}>
                Later
              </Button>
              <Button
                onClick={async () => {
                  setVersionNotice(null);
                  if (pwaUpdateAvailable) {
                    await handleUpdateNow();
                  } else {
                    window.location.reload();
                  }
                }}
              >
                Update now
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </Router>
  );
};

export default App;
