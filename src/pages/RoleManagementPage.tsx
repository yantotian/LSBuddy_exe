import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import PageMeta from '@/components/common/PageMeta';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/db/client';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Plus, Trash2, Pencil } from 'lucide-react';

const MODULES = [
  { key: 'dashboard', label: 'Dashboard' },
  { key: 'subjects', label: 'My Subjects' },
  { key: 'digests', label: 'Case Digests' },
  { key: 'flashcards', label: 'Codal Flashcards' },
  { key: 'recitation', label: 'Timed Recitation' },
  { key: 'notes', label: 'Study Notes' },
  { key: 'tasks', label: 'Study Tasks' },
  { key: 'exams', label: 'Exam Schedule' },
  { key: 'library', label: 'Study Library' },
  { key: 'citations', label: 'Legal Citations' },
  { key: 'bar_questions', label: 'Bar Questions' },
  { key: 'settings', label: 'Settings' },
  { key: 'admin', label: 'Administration' },
  { key: 'roles', label: 'Role Management' },
];

interface RoleRow {
  id: string;
  name: string;
  description: string | null;
  is_system: number;
  modules: string[];
}

export default function RoleManagementPage() {
  const { isAdmin } = useAuth();
  const [roles, setRoles] = useState<RoleRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<RoleRow | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [selected, setSelected] = useState<string[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase.auth.listRoles();
      if (error) throw error;
      setRoles(data || []);
    } catch (err: any) {
      toast.error('Failed to load roles: ' + err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const openCreate = () => {
    setEditing(null);
    setName('');
    setDescription('');
    setSelected(['dashboard']);
    setDialogOpen(true);
  };

  const openEdit = (role: RoleRow) => {
    setEditing(role);
    setName(role.name);
    setDescription(role.description || '');
    setSelected(role.modules || []);
    setDialogOpen(true);
  };

  const handleSave = async () => {
    if (!name.trim()) {
      toast.error('Role name is required');
      return;
    }
    try {
      if (editing) {
        const { error } = await supabase.auth.updateRole(editing.id, {
          name, description, modules: selected,
        });
        if (error) throw error;
        toast.success('Role updated');
      } else {
        const { error } = await supabase.auth.createRole({
          name, description, modules: selected,
        });
        if (error) throw error;
        toast.success('Role created');
      }
      setDialogOpen(false);
      await load();
    } catch (err: any) {
      toast.error('Save failed: ' + err.message);
    }
  };

  const handleDelete = async (role: RoleRow) => {
    try {
      const { error } = await supabase.auth.deleteRole(role.id);
      if (error) throw error;
      toast.success(`Deleted role ${role.name}`);
      await load();
    } catch (err: any) {
      toast.error('Delete failed: ' + err.message);
    }
  };

  const toggleModule = (key: string) => {
    setSelected((prev) =>
      prev.includes(key) ? prev.filter((m) => m !== key) : [...prev, key]
    );
  };

  if (!isAdmin) {
    return (
      <div className="p-8 text-center text-muted-foreground">
        This page is restricted to super administrators.
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-6xl">
      <PageMeta title="Role Management" description="Create roles and define module access" />

      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-serif font-bold text-foreground">User Role Management</h1>
          <p className="text-xs text-muted-foreground">Create roles and choose which pages/modules each role can access.</p>
        </div>
        <Button size="sm" onClick={openCreate}>
          <Plus className="h-3.5 w-3.5 mr-1.5" /> New Role
        </Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="font-serif text-xl">Roles</CardTitle>
          <CardDescription className="text-xs">System roles cannot be deleted.</CardDescription>
        </CardHeader>
        <CardContent>
          {loading ? (
            <p className="text-sm text-muted-foreground">Loading…</p>
          ) : (
            <div className="rounded-md border border-border overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="text-xs">Role</TableHead>
                    <TableHead className="text-xs">Description</TableHead>
                    <TableHead className="text-xs">Modules</TableHead>
                    <TableHead className="text-xs text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {roles.map((role) => (
                    <TableRow key={role.id}>
                      <TableCell className="text-sm font-medium">
                        {role.name}
                        {role.is_system ? (
                          <Badge variant="outline" className="ml-2 text-[10px]">System</Badge>
                        ) : null}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground max-w-[240px] truncate">
                        {role.description || '—'}
                      </TableCell>
                      <TableCell className="text-xs">
                        <div className="flex flex-wrap gap-1">
                          {(role.modules || []).map((m) => (
                            <Badge key={m} variant="secondary" className="text-[10px]">{m}</Badge>
                          ))}
                        </div>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-1.5">
                          <Button variant="outline" size="sm" className="h-7 text-[11px]" onClick={() => openEdit(role)}>
                            <Pencil className="h-3 w-3 mr-1" /> Edit
                          </Button>
                          {!role.is_system && (
                            <AlertDialog>
                              <AlertDialogTrigger asChild>
                                <Button variant="outline" size="sm" className="h-7 text-[11px] text-destructive hover:text-destructive">
                                  <Trash2 className="h-3 w-3 mr-1" /> Delete
                                </Button>
                              </AlertDialogTrigger>
                              <AlertDialogContent>
                                <AlertDialogHeader>
                                  <AlertDialogTitle>Delete role?</AlertDialogTitle>
                                  <AlertDialogDescription>
                                    Users assigned to this role will be moved to Student.
                                  </AlertDialogDescription>
                                </AlertDialogHeader>
                                <AlertDialogFooter>
                                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                                  <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={() => handleDelete(role)}>
                                    Delete
                                  </AlertDialogAction>
                                </AlertDialogFooter>
                              </AlertDialogContent>
                            </AlertDialog>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{editing ? 'Edit Role' : 'New Role'}</DialogTitle>
            <DialogDescription>Choose which modules this role can access.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>Role Name</Label>
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Law Student" />
            </div>
            <div className="space-y-2">
              <Label>Description</Label>
              <Textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={2} />
            </div>
            <div className="space-y-2">
              <Label>Accessible Modules</Label>
              <div className="grid grid-cols-2 gap-2 max-h-60 overflow-y-auto border border-border rounded p-3">
                {MODULES.map((m) => (
                  <label key={m.key} className="flex items-center gap-2 text-xs">
                    <Checkbox
                      checked={selected.includes(m.key)}
                      onCheckedChange={() => toggleModule(m.key)}
                    />
                    {m.label}
                  </label>
                ))}
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)}>Cancel</Button>
            <Button onClick={handleSave}>Save</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}