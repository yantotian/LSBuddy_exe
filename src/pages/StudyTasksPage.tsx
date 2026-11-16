import { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/db/client';
import type { StudyTask, Subject, TaskPriority, TaskStatus } from '@/types/database';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { EmptyState } from '@/components/common/EmptyState';
import { toast } from 'sonner';
import {
  Plus,
  Calendar,
  Clock,
  Trash2,
  Edit2,
  CheckCircle2,
  Circle,
} from 'lucide-react';

export default function StudyTasksPage() {
  const { user } = useAuth();
  const [searchParams] = useSearchParams();
  const initialSubject = searchParams.get('subject_id') || 'all';

  const [tasks, setTasks] = useState<StudyTask[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [loading, setLoading] = useState(true);

  // Filters
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [priorityFilter, setPriorityFilter] = useState<string>('all');
  const [subjectFilter, setSubjectFilter] = useState<string>(initialSubject);

  // Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<StudyTask | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [subjectId, setSubjectId] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [priority, setPriority] = useState<TaskPriority>('medium');
  const [estimatedDuration, setEstimatedDuration] = useState(60);
  const [saving, setSaving] = useState(false);

  const [deleteTaskId, setDeleteTaskId] = useState<string | null>(null);

  const fetchData = async () => {
    if (!user) return;
    setLoading(true);
    try {
      const [{ data: sData }, { data: tData, error }] = await Promise.all([
        supabase.from('subjects').select('*').eq('user_id', user.id).order('subject_name'),
        supabase
          .from('study_tasks')
          .select('*, subjects(subject_name, course_code, color_tag)')
          .eq('user_id', user.id)
          .order('due_date', { ascending: true }),
      ]);

      if (error) throw error;
      setSubjects(sData || []);

      // Auto-update overdue status if due_date has passed and status is not completed
      const now = new Date().getTime();
      const updatedTasks = (tData || []).map((task: StudyTask) => {
        if (
          task.due_date &&
          new Date(task.due_date).getTime() < now &&
          task.status !== 'completed'
        ) {
          return { ...task, status: 'overdue' as TaskStatus };
        }
        return task;
      });

      setTasks(updatedTasks);
    } catch (err: any) {
      toast.error('Failed to load study tasks: ' + err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [user]);

  const handleOpenCreate = () => {
    setEditingTask(null);
    setTitle('');
    setDescription('');
    setSubjectId(subjectFilter !== 'all' ? subjectFilter : '');
    setDueDate(new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString().split('T')[0]);
    setPriority('medium');
    setEstimatedDuration(60);
    setModalOpen(true);
  };

  const handleOpenEdit = (task: StudyTask) => {
    setEditingTask(task);
    setTitle(task.title);
    setDescription(task.description || '');
    setSubjectId(task.subject_id || '');
    setDueDate(task.due_date ? task.due_date.split('T')[0] : '');
    setPriority(task.priority);
    setEstimatedDuration(task.estimated_duration || 60);
    setModalOpen(true);
  };

  const handleToggleStatus = async (task: StudyTask) => {
    const nextStatus: TaskStatus = task.status === 'completed' ? 'pending' : 'completed';
    const completedAt = nextStatus === 'completed' ? new Date().toISOString() : null;

    try {
      const { error } = await supabase
        .from('study_tasks')
        .update({
          status: nextStatus,
          completed_at: completedAt,
          updated_at: new Date().toISOString(),
        })
        .eq('id', task.id);

      if (error) throw error;
      setTasks((prev) =>
        prev.map((t) => (t.id === task.id ? { ...t, status: nextStatus, completed_at: completedAt } : t))
      );
      toast.success(nextStatus === 'completed' ? 'Task marked completed' : 'Task reopened');
    } catch (err: any) {
      toast.error('Failed to update task status');
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      toast.error('Task title is required');
      return;
    }
    if (!user) return;

    setSaving(true);
    try {
      if (editingTask) {
        const { error } = await supabase
          .from('study_tasks')
          .update({
            title: title.trim(),
            description: description.trim() || null,
            subject_id: subjectId === 'none' ? null : (subjectId || null),
            due_date: dueDate ? new Date(dueDate).toISOString() : null,
            priority,
            estimated_duration: Number(estimatedDuration) || 60,
            updated_at: new Date().toISOString(),
          })
          .eq('id', editingTask.id);

        if (error) throw error;
        toast.success('Task updated');
      } else {
        const { error } = await supabase.from('study_tasks').insert({
          user_id: user.id,
          title: title.trim(),
          description: description.trim() || null,
          subject_id: subjectId === 'none' ? null : (subjectId || null),
          due_date: dueDate ? new Date(dueDate).toISOString() : null,
          priority,
          status: 'pending',
          estimated_duration: Number(estimatedDuration) || 60,
        });

        if (error) throw error;
        toast.success('Task created');
      }

      setModalOpen(false);
      await fetchData();
    } catch (err: any) {
      toast.error('Error saving task: ' + err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTaskId) return;
    try {
      const { error } = await supabase.from('study_tasks').delete().eq('id', deleteTaskId);
      if (error) throw error;
      toast.success('Task deleted');
      setDeleteTaskId(null);
      setTasks((prev) => prev.filter((t) => t.id !== deleteTaskId));
    } catch (err: any) {
      toast.error('Failed to delete task: ' + err.message);
    }
  };

  // Progress metrics
  const total = tasks.length;
  const completed = tasks.filter((t) => t.status === 'completed').length;
  const overdue = tasks.filter((t) => t.status === 'overdue').length;
  const pending = tasks.filter((t) => t.status === 'pending' || t.status === 'in_progress').length;
  const completionRate = total > 0 ? Math.round((completed / total) * 100) : 0;

  const filteredTasks = tasks.filter((t) => {
    const matchesStatus = statusFilter === 'all' || t.status === statusFilter;
    const matchesPriority = priorityFilter === 'all' || t.priority === priorityFilter;
    const matchesSubject = subjectFilter === 'all' || t.subject_id === subjectFilter;
    return matchesStatus && matchesPriority && matchesSubject;
  });

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border pb-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-serif font-bold tracking-tight text-foreground">
            Study Task Manager
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Track case readings, syllabus coverage, and bar preparation milestones with priority tracking.
          </p>
        </div>
        <Button onClick={handleOpenCreate} className="self-start sm:self-auto">
          <Plus className="h-4 w-4 mr-1.5" />
          Add Study Task
        </Button>
      </div>

      {/* Progress Stats Summary */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <Card className="border-border">
          <CardHeader className="pb-1 pt-3">
            <CardDescription className="text-[11px] font-mono">TOTAL TASKS</CardDescription>
            <CardTitle className="text-2xl font-serif">{total}</CardTitle>
          </CardHeader>
          <CardContent className="pb-3 text-xs text-muted-foreground">
            All course assignments
          </CardContent>
        </Card>

        <Card className="border-border">
          <CardHeader className="pb-1 pt-3">
            <CardDescription className="text-[11px] font-mono text-emerald-600 dark:text-emerald-400">
              COMPLETED
            </CardDescription>
            <CardTitle className="text-2xl font-serif text-emerald-600 dark:text-emerald-400">
              {completed} ({completionRate}%)
            </CardTitle>
          </CardHeader>
          <CardContent className="pb-3 text-xs text-muted-foreground">
            <Progress value={completionRate} className="h-1.5 mt-1" />
          </CardContent>
        </Card>

        <Card className="border-border">
          <CardHeader className="pb-1 pt-3">
            <CardDescription className="text-[11px] font-mono text-blue-600 dark:text-blue-400">
              IN PROGRESS / PENDING
            </CardDescription>
            <CardTitle className="text-2xl font-serif">{pending}</CardTitle>
          </CardHeader>
          <CardContent className="pb-3 text-xs text-muted-foreground">Active assignments</CardContent>
        </Card>

        <Card className="border-border">
          <CardHeader className="pb-1 pt-3">
            <CardDescription className="text-[11px] font-mono text-destructive">OVERDUE</CardDescription>
            <CardTitle className="text-2xl font-serif text-destructive">{overdue}</CardTitle>
          </CardHeader>
          <CardContent className="pb-3 text-xs text-muted-foreground">Past deadline</CardContent>
        </Card>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap gap-3">
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-40">
            <SelectValue placeholder="All Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Statuses</SelectItem>
            <SelectItem value="pending">Pending</SelectItem>
            <SelectItem value="in_progress">In Progress</SelectItem>
            <SelectItem value="completed">Completed</SelectItem>
            <SelectItem value="overdue">Overdue</SelectItem>
          </SelectContent>
        </Select>

        <Select value={priorityFilter} onValueChange={setPriorityFilter}>
          <SelectTrigger className="w-40">
            <SelectValue placeholder="All Priorities" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Priorities</SelectItem>
            <SelectItem value="urgent">Urgent</SelectItem>
            <SelectItem value="high">High</SelectItem>
            <SelectItem value="medium">Medium</SelectItem>
            <SelectItem value="low">Low</SelectItem>
          </SelectContent>
        </Select>

        <Select value={subjectFilter} onValueChange={setSubjectFilter}>
          <SelectTrigger className="w-52">
            <SelectValue placeholder="All Subjects" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Subjects</SelectItem>
            {subjects.map((s) => (
              <SelectItem key={s.id} value={s.id}>
                {s.subject_name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {/* Task List */}
      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((n) => (
            <Card key={n} className="animate-pulse h-20 bg-muted/30" />
          ))}
        </div>
      ) : filteredTasks.length === 0 ? (
        <EmptyState
          iconType="tasks"
          title="No tasks found"
          description={
            statusFilter !== 'all' || priorityFilter !== 'all' || subjectFilter !== 'all'
              ? 'No tasks matched your status or priority filter parameters.'
              : 'Add your reading assignments, case digest deadlines, and moot court preparation milestones.'
          }
          actionLabel="Create Study Task"
          onAction={handleOpenCreate}
        />
      ) : (
        <div className="space-y-3">
          {filteredTasks.map((task) => {
            const isCompleted = task.status === 'completed';
            const isOverdue = task.status === 'overdue';

            return (
              <Card
                key={task.id}
                className={`transition-colors border-border ${
                  isCompleted ? 'bg-muted/30 opacity-75' : 'bg-card'
                }`}
              >
                <div className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-start gap-3 flex-1 min-w-0">
                    <button
                      type="button"
                      onClick={() => handleToggleStatus(task)}
                      className="mt-1 text-muted-foreground hover:text-foreground shrink-0"
                    >
                      {isCompleted ? (
                        <CheckCircle2 className="h-5 w-5 text-emerald-600 fill-emerald-100 dark:fill-emerald-950" />
                      ) : (
                        <Circle className="h-5 w-5" />
                      )}
                    </button>

                    <div className="space-y-1 flex-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        {task.subjects && (
                          <Badge
                            variant="outline"
                            className="text-[10px] font-mono border-l-2 pl-1.5"
                            style={{ borderLeftColor: task.subjects.color_tag || '#8B1E1E' }}
                          >
                            {task.subjects.course_code || task.subjects.subject_name}
                          </Badge>
                        )}

                        <Badge
                          variant={
                            task.priority === 'urgent'
                              ? 'destructive'
                              : task.priority === 'high'
                              ? 'default'
                              : 'secondary'
                          }
                          className="text-[10px] uppercase font-mono"
                        >
                          {task.priority}
                        </Badge>

                        {isOverdue && (
                          <Badge variant="destructive" className="text-[10px] font-mono">
                            OVERDUE
                          </Badge>
                        )}
                      </div>

                      <div
                        className={`text-base font-serif font-medium ${
                          isCompleted ? 'line-through text-muted-foreground' : 'text-foreground'
                        }`}
                      >
                        {task.title}
                      </div>

                      {task.description && (
                        <p className="text-xs text-muted-foreground line-clamp-2">
                          {task.description}
                        </p>
                      )}

                      <div className="flex flex-wrap items-center gap-4 text-[11px] font-mono text-muted-foreground pt-1">
                        {task.due_date && (
                          <span className="flex items-center gap-1">
                            <Calendar className="h-3 w-3" />
                            Due: {new Date(task.due_date).toLocaleDateString()}
                          </span>
                        )}
                        {task.estimated_duration && (
                          <span className="flex items-center gap-1">
                            <Clock className="h-3 w-3" />
                            Est. {task.estimated_duration} mins
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0 self-end sm:self-center">
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 text-muted-foreground hover:text-foreground"
                      onClick={() => handleOpenEdit(task)}
                    >
                      <Edit2 className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 text-muted-foreground hover:text-destructive"
                      onClick={() => setDeleteTaskId(task.id)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Create / Edit Modal */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="max-w-[calc(100%-2rem)] md:max-w-lg">
          <DialogHeader>
            <DialogTitle className="font-serif text-xl">
              {editingTask ? 'Edit Study Task' : 'Add Study Task'}
            </DialogTitle>
            <DialogDescription className="text-xs">
              Plan case reading assignments, syllabus outlines, or memory goals.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSave} className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="taskTitle">Task Title *</Label>
              <Input
                id="taskTitle"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Brief Oposa v. Factoran for Recitation"
                required
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Subject</Label>
                <Select value={subjectId} onValueChange={setSubjectId}>
                  <SelectTrigger>
                    <SelectValue placeholder="Choose subject" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">-- General / No Subject --</SelectItem>
                    {subjects.map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        {s.subject_name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label>Priority</Label>
                <Select value={priority} onValueChange={(val: any) => setPriority(val)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="urgent">Urgent (Today / Recitation)</SelectItem>
                    <SelectItem value="high">High</SelectItem>
                    <SelectItem value="medium">Medium</SelectItem>
                    <SelectItem value="low">Low</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="dueDate">Due Date</Label>
                <Input
                  id="dueDate"
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="estDuration">Estimated Duration (mins)</Label>
                <Input
                  id="estDuration"
                  type="number"
                  min={10}
                  step={10}
                  value={estimatedDuration}
                  onChange={(e) => setEstimatedDuration(Number(e.target.value))}
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="taskDescription">Task Details / Instructions</Label>
              <Textarea
                id="taskDescription"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Specific doctrine or assigned questions to focus on..."
                rows={3}
              />
            </div>

            <DialogFooter className="pt-4 border-t border-border">
              <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? 'Saving...' : editingTask ? 'Update Task' : 'Create Task'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation */}
      <AlertDialog open={!!deleteTaskId} onOpenChange={(open) => !open && setDeleteTaskId(null)}>
        <AlertDialogContent className="max-w-[calc(100%-2rem)] md:max-w-lg">
          <AlertDialogHeader>
            <AlertDialogTitle className="font-serif">Delete Study Task?</AlertDialogTitle>
            <AlertDialogDescription className="text-sm">
              Are you sure you want to delete this study task?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} className="bg-destructive text-destructive-foreground">
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
