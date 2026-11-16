import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { syncPendingMutations } from '@/db/client';
import { listConflicts, resolveConflict, type ConflictRecord } from '@/offline/localDb';
import { AlertTriangle, CheckCircle2, Loader2, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';

interface SyncConflictsPanelProps {
  userId?: string | null;
}

function formatTimestamp(value?: string): string {
  if (!value) return 'Unknown';
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleString();
}

function RecordPreview({ title, record }: { title: string; record: Record<string, any> }) {
  const fields = Object.entries(record)
    .filter(([key]) => key !== 'id' && key !== 'sync_status' && key !== 'user_id')
    .slice(0, 5);
  return (
    <div className="rounded-md border border-border bg-background p-3">
      <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{title}</div>
      <div className="mt-2 space-y-1 text-xs">
        {fields.length === 0 ? (
          <div className="text-muted-foreground">No additional fields</div>
        ) : (
          fields.map(([key, value]) => (
            <div key={key} className="flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between">
              <span className="font-medium text-foreground">{key}</span>
              <span className="max-w-full break-words text-muted-foreground sm:text-right">{String(value ?? '')}</span>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

export default function SyncConflictsPanel({ userId }: SyncConflictsPanelProps) {
  const [conflicts, setConflicts] = useState<ConflictRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [resolvingId, setResolvingId] = useState<string | null>(null);

  const loadConflicts = useCallback(async () => {
    setLoading(true);
    try {
      setConflicts(await listConflicts(userId || null));
    } catch (err: any) {
      toast.error('Failed to load sync conflicts: ' + (err?.message || err));
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    void loadConflicts();
  }, [loadConflicts]);

  const handleResolve = async (conflict: ConflictRecord, resolution: 'keep-local' | 'keep-remote') => {
    setResolvingId(conflict.id);
    try {
      await resolveConflict(conflict, resolution);
      if (resolution === 'keep-local') {
        await syncPendingMutations();
        toast.success('Local version kept and queued for sync');
      } else {
        toast.success('Remote version kept');
      }
      await loadConflicts();
    } catch (err: any) {
      toast.error('Failed to resolve conflict: ' + (err?.message || err));
    } finally {
      setResolvingId(null);
    }
  };

  return (
    <Card className="border-border shadow-sm">
      <CardHeader>
        <div className="flex items-center gap-2">
          <AlertTriangle className="h-5 w-5 text-accent" />
          <CardTitle className="text-xl font-serif">Offline Sync Conflicts</CardTitle>
        </div>
        <CardDescription>
          Resolve records that changed on the server while you were editing offline. Local edits are preserved until you choose.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="text-sm text-muted-foreground">
            {loading ? 'Loading conflicts…' : conflicts.length === 0 ? 'No sync conflicts recorded.' : `${conflicts.length} conflict${conflicts.length === 1 ? '' : 's'} recorded.`}
          </div>
          <Button variant="outline" size="sm" onClick={() => void loadConflicts()} disabled={loading} className="shrink-0">
            <RefreshCw className="h-4 w-4 mr-2" />
            Refresh
          </Button>
        </div>

        {conflicts.map((conflict) => {
          const resolved = !!conflict.resolvedAt;
          const resolving = resolvingId === conflict.id;
          return (
            <div key={conflict.id} className="space-y-3 rounded-lg border border-border bg-muted/30 p-4">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <div className="text-sm font-semibold text-foreground">
                    {conflict.table} · {conflict.recordId}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {conflict.kind} · detected {formatTimestamp(conflict.detectedAt)}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant={resolved ? 'secondary' : 'destructive'}>{resolved ? conflict.resolution || 'resolved' : 'unresolved'}</Badge>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <RecordPreview title="Local version" record={conflict.localRecord} />
                <RecordPreview title="Server version" record={conflict.remoteRecord} />
              </div>

              <div className="flex flex-col gap-2 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
                <span>Local updated: {formatTimestamp(conflict.localUpdatedAt || conflict.localRecord.updated_at)}</span>
                <span>Server updated: {formatTimestamp(conflict.remoteUpdatedAt || conflict.remoteRecord.updated_at)}</span>
              </div>

              {!resolved && (
                <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
                  <Button variant="outline" size="sm" disabled={resolving} onClick={() => void handleResolve(conflict, 'keep-remote')}>
                    {resolving ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <CheckCircle2 className="h-4 w-4 mr-2" />}
                    Keep server
                  </Button>
                  <Button size="sm" disabled={resolving} onClick={() => void handleResolve(conflict, 'keep-local')}>
                    {resolving ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <CheckCircle2 className="h-4 w-4 mr-2" />}
                    Keep my offline edit
                  </Button>
                </div>
              )}
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}
