import { Crown, RefreshCw, Search, ShieldCheck, Trash2, UserCog, Plus, Check, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { EmptyState } from '@/components/common/EmptyState';
import PageMeta from '@/components/common/PageMeta';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader,
  AlertDialogTitle, AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger,
} from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table';
import { useAuth } from '@/contexts/AuthContext';
import { type AdminUserRow, supabase } from '@/db/client';

interface Stats {
  users: number;
  digests: number;
}

export default function AdminPage() {
  const { user } = useAuth();
  const [rows, setRows] = useState<AdminUserRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [stats, setStats] = useState<Stats>({ users: 0, digests: 0 });
  const [roles, setRoles] = useState<Array<{ id: string; name: string }>>([]);
  const [createOpen, setCreateOpen] = useState(false);
  const [newUsername, setNewUsername] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newFullName, setNewFullName] = useState('');
  const [newRoleId, setNewRoleId] = useState<string>('');

  const loadRoles = useCallback(async () => {
    const { data } = await supabase.auth.listRoles();
    if (data) setRoles(data.map((r: any) => ({ id: r.id, name: r.name })));
  }, []);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase.auth.listUsers();
      if (error) throw error;
      setRows(data || []);
      setStats({
        users: data?.length ?? 0,
        digests: (data || []).reduce((sum, r) => sum + r.digests_count, 0),
      });
    } catch (err: any) {
      toast.error('Failed to load users: ' + err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadUsers();
    loadRoles();
  }, [loadUsers, loadRoles]);

  const filtered = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    if (!term) return rows;
    return rows.filter(
      (r) =>
        r.email?.toLowerCase().includes(term) ||
        r.full_name?.toLowerCase().includes(term) ||
        r.law_school?.toLowerCase().includes(term)
    );
  }, [rows, searchTerm]);

  const totalCounts = (r: AdminUserRow) =>
    r.subjects_count + r.digests_count + r.notes_count + r.documents_count + r.flashcards_count + r.tasks_count;

  const toggleRole = async (row: AdminUserRow) => {
    setActionBusyId(row.id);
    try {
      const nextRole = row.role === 1 ? 0 : 1;
      const { error } = await supabase.auth.setUserRole(row.id, nextRole);
      if (error) throw error;
      toast.success(nextRole === 1 ? 'Promoted to Super Admin' : 'Demoted to regular student account');
      await loadUsers();
    } catch (err: any) {
      toast.error('Role change failed: ' + err.message);
    } finally {
      setActionBusyId(null);
    }
  };

  const deleteUser = async (row: AdminUserRow) => {
    setActionBusyId(row.id);
    try {
      const { error } = await supabase.auth.deleteUser(row.id);
      if (error) throw error;
      toast.success(`Deleted ${row.email} and all attached records`);
      await loadUsers();
    } catch (err: any) {
      toast.error('Deletion failed: ' + err.message);
    } finally {
      setActionBusyId(null);
    }
  };

  const approveUser = async (row: AdminUserRow) => {
    setActionBusyId(row.id);
    try {
      const { error } = await supabase.auth.approveUser(row.id, 'approved');
      if (error) throw error;
      toast.success(`Approved ${row.email}`);
      await loadUsers();
    } catch (err: any) {
      toast.error('Approval failed: ' + err.message);
    } finally {
      setActionBusyId(null);
    }
  };

  const rejectUser = async (row: AdminUserRow) => {
    setActionBusyId(row.id);
    try {
      const { error } = await supabase.auth.approveUser(row.id, 'rejected');
      if (error) throw error;
      toast.success(`Rejected ${row.email}`);
      await loadUsers();
    } catch (err: any) {
      toast.error('Rejection failed: ' + err.message);
    } finally {
      setActionBusyId(null);
    }
  };

  const assignRole = async (row: AdminUserRow, roleId: string) => {
    setActionBusyId(row.id);
    try {
      const { error } = await supabase.auth.assignRole(row.id, roleId === 'none' ? null : roleId);
      if (error) throw error;
      toast.success('Role updated');
      await loadUsers();
    } catch (err: any) {
      toast.error('Role assignment failed: ' + err.message);
    } finally {
      setActionBusyId(null);
    }
  };

  const handleCreateUser = async () => {
    if (!newUsername.trim() || !newPassword) {
      toast.error('Username and password are required');
      return;
    }
    try {
      const { error } = await supabase.auth.createUserAdmin({
        username: newUsername.trim(),
        password: newPassword,
        full_name: newFullName.trim() || newUsername.trim(),
        role_id: newRoleId || null,
      });
      if (error) throw error;
      toast.success('User created');
      setCreateOpen(false);
      setNewUsername(''); setNewPassword(''); setNewFullName(''); setNewRoleId('');
      await loadUsers();
    } catch (err: any) {
      toast.error('Create failed: ' + err.message);
    }
  };

  return (
    <div className="space-y-6 max-w-6xl">
      <PageMeta
        title="User Administration"
        description="Super admin console — every account, all data, full control"
      />

      {/* Summary cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="text-xs">Registered accounts</CardDescription>
            <CardTitle className="text-2xl font-serif">{stats.users}</CardTitle>
          </CardHeader>
          <CardContent className="pt-0">
            <p className="text-[11px] text-muted-foreground">Students and administrators in this deployment.</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="text-xs">Case digests (all users)</CardDescription>
            <CardTitle className="text-2xl font-serif">{stats.digests}</CardTitle>
          </CardHeader>
          <CardContent className="pt-0">
            <p className="text-[11px] text-muted-foreground">Total digests across the whole application.</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="text-xs">Scope</CardDescription>
            <CardTitle className="text-lg font-serif flex items-center gap-2 mt-1">
              <ShieldCheck className="h-5 w-5 text-accent" /> Unrestricted
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-0">
            <p className="text-[11px] text-muted-foreground">
              As super admin you can open every module and read all users' study records.
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Directory */}
      <Card>
        <CardHeader className="flex flex-col sm:flex-row gap-3 sm:items-center sm:justify-between space-y-0 pb-4">
          <div className="space-y-1">
            <CardTitle className="font-serif text-xl">User Directory</CardTitle>
            <CardDescription className="text-xs">
              Promote trusted staff or remove accounts together with all their study data.
            </CardDescription>
          </div>
          <div className="flex gap-2">
            <Dialog open={createOpen} onOpenChange={setCreateOpen}>
              <DialogTrigger asChild>
                <Button size="sm" className="h-8">
                  <Plus className="h-3.5 w-3.5 mr-1.5" /> Add User
                </Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Create User</DialogTitle>
                  <DialogDescription>Add a new (auto-approved) user account.</DialogDescription>
                </DialogHeader>
                <div className="space-y-3">
                  <div className="space-y-1.5">
                    <Label className="text-xs">Username</Label>
                    <Input value={newUsername} onChange={(e) => setNewUsername(e.target.value)} className="h-8 text-xs" />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs">Password</Label>
                    <Input type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} className="h-8 text-xs" />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs">Full Name</Label>
                    <Input value={newFullName} onChange={(e) => setNewFullName(e.target.value)} className="h-8 text-xs" />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs">Role</Label>
                    <Select value={newRoleId} onValueChange={setNewRoleId}>
                      <SelectTrigger className="h-8 text-xs">
                        <SelectValue placeholder="Select role (optional)" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">-- No Role --</SelectItem>
                        {roles.map((r) => (
                          <SelectItem key={r.id} value={r.id}>{r.name}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <DialogFooter>
                  <Button variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
                  <Button onClick={handleCreateUser}>Create</Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
            <div className="relative">
              <Search className="absolute left-2 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
              <Input
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search name or email"
                className="h-8 pl-7 w-56 text-xs"
              />
            </div>
            <Button variant="outline" size="sm" className="h-8" onClick={loadUsers} disabled={loading}>
              <RefreshCw className="h-3.5 w-3.5 mr-1.5" /> Refresh
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="space-y-2">
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} className="h-12 w-full" />
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <EmptyState
              iconType="scales"
              title="No matching accounts"
              description={rows.length === 0 ? 'No user accounts registered yet.' : 'Try a different search term.'}
            />
          ) : (
            <div className="rounded-md border border-border overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="text-xs">Account</TableHead>
                    <TableHead className="text-xs">Law School</TableHead>
                    <TableHead className="text-xs">Records</TableHead>
                    <TableHead className="text-xs">Registered</TableHead>
                    <TableHead className="text-xs">Approval</TableHead>
                    <TableHead className="text-xs">Role</TableHead>
                    <TableHead className="text-xs text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtered.map((row) => {
                    const isSelf = row.id === user?.id;
                    const isSuper = row.role === 1;
                    return (
                      <TableRow key={row.id}>
                        <TableCell>
                          <div className="text-sm font-medium text-foreground truncate max-w-[220px]">
                            {row.full_name || '—'}
                          </div>
                          <div className="text-[11px] text-muted-foreground truncate max-w-[220px]">{row.email}</div>
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground max-w-[160px] truncate">
                          {row.law_school || '—'}
                        </TableCell>
                        <TableCell className="text-xs">
                          <div className="font-mono">
                            {totalCounts(row)} items
                          </div>
                          <div className="text-[10px] text-muted-foreground">
                            {row.subjects_count} subj · {row.digests_count} dig · {row.notes_count} notes
                          </div>
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {row.created_at ? new Date(row.created_at).toLocaleDateString() : '—'}
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant={row.approval_status === 'approved' ? 'default' : 'outline'}
                            className="text-[10px]"
                          >
                            {row.approval_status || 'approved'}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          {isSuper ? (
                            <Badge className="bg-accent/15 text-accent border-accent/40 gap-1">
                              <Crown className="h-3 w-3" /> Super Administrator
                            </Badge>
                          ) : (
                            <Badge variant="outline" className="text-muted-foreground">
                              {row.role_name || 'Student'}
                            </Badge>
                          )}
                          {isSelf && (
                            <div className="mt-1 text-[10px] font-mono text-muted-foreground">you</div>
                          )}
                          {!isSuper && (
                            <Select
                              value={row.role_id || 'none'}
                              onValueChange={(v) => assignRole(row, v)}
                              disabled={isSelf || actionBusyId === row.id}
                            >
                              <SelectTrigger className="h-7 text-[10px] mt-1">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="none">-- No Role --</SelectItem>
                                {roles.map((r) => (
                                  <SelectItem key={r.id} value={r.id}>{r.name}</SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          )}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-1.5 flex-wrap">
                            {row.approval_status !== 'approved' && (
                              <>
                                <Button
                                  variant="outline"
                                  size="sm"
                                  className="h-7 text-[11px] text-green-600"
                                  disabled={actionBusyId === row.id}
                                  onClick={() => approveUser(row)}
                                >
                                  <Check className="h-3 w-3 mr-1" /> Approve
                                </Button>
                                <Button
                                  variant="outline"
                                  size="sm"
                                  className="h-7 text-[11px] text-destructive"
                                  disabled={actionBusyId === row.id}
                                  onClick={() => rejectUser(row)}
                                >
                                  <X className="h-3 w-3 mr-1" /> Reject
                                </Button>
                              </>
                            )}
                            <Button
                              variant="outline"
                              size="sm"
                              className="h-7 text-[11px]"
                              disabled={isSelf || actionBusyId === row.id}
                              onClick={() => toggleRole(row)}
                              title={isSelf ? 'You cannot change your own role' : 'Toggle super admin role'}
                            >
                              <UserCog className="h-3 w-3 mr-1" />
                              {isSuper ? 'Demote' : 'Promote'}
                            </Button>

                            <AlertDialog>
                              <AlertDialogTrigger asChild>
                                <Button
                                  variant="outline"
                                  size="sm"
                                  className="h-7 text-[11px] text-destructive hover:text-destructive"
                                  disabled={isSelf || actionBusyId === row.id}
                                  title={isSelf ? 'You cannot delete your own account' : 'Delete account'}
                                >
                                  <Trash2 className="h-3 w-3 mr-1" />
                                  Delete
                                </Button>
                              </AlertDialogTrigger>
                              <AlertDialogContent>
                                <AlertDialogHeader>
                                  <AlertDialogTitle>Delete account permanently?</AlertDialogTitle>
                                  <AlertDialogDescription>
                                    This removes <strong>{row.email}</strong> together with all subjects, case digests,
                                    notes, tasks, exams, citations, flashcards and uploaded documents
                                    ({totalCounts(row)} records). This action cannot be undone.
                                  </AlertDialogDescription>
                                </AlertDialogHeader>
                                <AlertDialogFooter>
                                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                                  <AlertDialogAction
                                    className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                                    onClick={() => deleteUser(row)}
                                  >
                                    Delete everything
                                  </AlertDialogAction>
                                </AlertDialogFooter>
                              </AlertDialogContent>
                            </AlertDialog>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
