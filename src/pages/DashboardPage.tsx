import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { fetchSubjects, supabase } from '@/db/client';
import type { CaseDigest, Examination, StudyTask, Subject } from '@/types/database';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { Skeleton } from '@/components/ui/skeleton';
import { toast } from 'sonner';
import {
  Scale,
  BookOpen,
  CheckSquare,
  Calendar,
  FileText,
  ArrowRight,
  Star,
  GraduationCap,
  Clock,
  NotebookPen,
  Library,
  Quote,
} from 'lucide-react';

export default function DashboardPage() {
  const { user, profile } = useAuth();

  const stripHtmlTags = (input?: string | null) => {
    if (!input) return '';

    let previous: string;
    let current = input;
    do {
      previous = current;
      current = current.replace(/<[^>]*>/g, '');
    } while (current !== previous);

    return current.trim();
  };
  const navigate = useNavigate();

  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [recentDigests, setRecentDigests] = useState<CaseDigest[]>([]);
  const [digestCount, setDigestCount] = useState(0);
  const [taskTotal, setTaskTotal] = useState(0);
  const [completedTaskCount, setCompletedTaskCount] = useState(0);
  const [notesCount, setNotesCount] = useState(0);
  const [citationsCount, setCitationsCount] = useState(0);
  const [tasks, setTasks] = useState<StudyTask[]>([]);
  const [exams, setExams] = useState<Examination[]>([]);
  const [loading, setLoading] = useState(true);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  const fetchDashboardData = async () => {
    if (!user) return;
    setLoading(true);
    try {
      // One RPC replaces five separate exact-count requests (fewer connections on free tier).
      const { data: stats, error: statsError } = await supabase.rpc('get_dashboard_stats');

      const [
        { data: subData },
        { data: digData },
        { data: taskData },
        { data: examData },
      ] = await Promise.all([
        fetchSubjects(user.id),
        supabase
          .from('case_digests')
          .select('id, case_title, gr_number, doctrine, facts, is_favorite, status, updated_at, subjects(subject_name, course_code, color_tag)')
          .eq('user_id', user.id)
          .order('updated_at', { ascending: false })
          .limit(5),
        supabase
          .from('study_tasks')
          .select('*, subjects(subject_name, color_tag)')
          .eq('user_id', user.id)
          .order('due_date', { ascending: true })
          .limit(8),
        supabase
          .from('examinations')
          .select('*, subjects(subject_name, color_tag)')
          .eq('user_id', user.id)
          .order('examination_date', { ascending: true })
          .limit(4),
      ]);

      setSubjects(subData || []);
      setRecentDigests(digData || []);
      setTasks(taskData || []);
      setExams(examData || []);

      if (!statsError && stats) {
        setNotesCount(stats.notes_count || 0);
        setCitationsCount(stats.citations_count || 0);
        setDigestCount(stats.digests_count || 0);
        setTaskTotal(stats.tasks_count || 0);
        setCompletedTaskCount(stats.completed_tasks_count || 0);
      } else {
        const [
          { count: nCounter },
          { count: cCounter },
          { count: dCounter },
          { count: tCounter },
          { count: tCompletedCounter },
        ] = await Promise.all([
          supabase.from('study_notes').select('*', { count: 'exact', head: true }).eq('user_id', user.id),
          supabase.from('legal_citations').select('*', { count: 'exact', head: true }).eq('user_id', user.id),
          supabase.from('case_digests').select('*', { count: 'exact', head: true }).eq('user_id', user.id),
          supabase.from('study_tasks').select('*', { count: 'exact', head: true }).eq('user_id', user.id),
          supabase.from('study_tasks').select('*', { count: 'exact', head: true }).eq('user_id', user.id).eq('status', 'completed'),
        ]);
        setNotesCount(nCounter || 0);
        setCitationsCount(cCounter || 0);
        setDigestCount(dCounter || 0);
        setTaskTotal(tCounter || 0);
        setCompletedTaskCount(tCompletedCounter || 0);
      }
      setLastUpdated(new Date());
    } catch (err: any) {
      toast.error('Error fetching dashboard metrics: ' + err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDashboardData();
  }, [user]);

  // Task calculation
  const totalTasks = taskTotal;
  const completedTasks = completedTaskCount;
  const taskProgress = totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;

  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const inSevenDays = new Date(startOfToday);
  inSevenDays.setDate(inSevenDays.getDate() + 7);

  const pendingTasks = useMemo(
    () => tasks.filter((t) => t.status !== 'completed'),
    [tasks]
  );
  const overdueTasks = pendingTasks.filter((t) => t.due_date && new Date(t.due_date) < startOfToday);
  const dueSoonTasks = pendingTasks.filter((t) => {
    if (!t.due_date) return false;
    const d = new Date(t.due_date);
    return d >= startOfToday && d <= inSevenDays;
  });
  const priorityTasks = [...pendingTasks]
    .sort((a, b) => {
      const ad = a.due_date ? new Date(a.due_date).getTime() : Number.MAX_SAFE_INTEGER;
      const bd = b.due_date ? new Date(b.due_date).getTime() : Number.MAX_SAFE_INTEGER;
      if (ad !== bd) return ad - bd;
      const rank: Record<string, number> = { urgent: 0, high: 1, medium: 2, low: 3 };
      return (rank[a.priority] ?? 9) - (rank[b.priority] ?? 9);
    })
    .slice(0, 4);

  // Upcoming exam (closest one)
  const upcomingExams = exams.filter((e) => new Date(e.examination_date) >= startOfToday);
  const nextExam = upcomingExams[0] || exams[0];
  const daysUntilNextExam = nextExam
    ? Math.ceil((new Date(nextExam.examination_date).getTime() - startOfToday.getTime()) / (1000 * 60 * 60 * 24))
    : null;

  const greeting = now.getHours() < 12 ? 'Good morning' : now.getHours() < 18 ? 'Good afternoon' : 'Good evening';
  const upcomingExamCount = upcomingExams.length;

  return (
    <div className="space-y-8 max-w-7xl mx-auto pb-12">
      {/* Welcome Banner */}
      <div className="p-6 rounded-xl border border-border bg-card/60 shadow-xs flex flex-col gap-5">
        <div className="flex flex-col md:flex-row md:items-start justify-between gap-6">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 text-xs font-mono uppercase tracking-wider text-muted-foreground">
              <GraduationCap className="h-3.5 w-3.5 text-accent" />
              <span>
                {profile?.law_school || 'Philippine Law School'} &bull; {profile?.year_level || '1L'}
              </span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-serif font-bold text-foreground">
              {greeting}, {profile?.full_name || 'Counsel'}.
            </h1>
            <p className="text-xs sm:text-sm text-muted-foreground max-w-2xl">
              {pendingTasks.length} active task{pendingTasks.length === 1 ? '' : 's'}{overdueTasks.length > 0 ? ` (${overdueTasks.length} overdue)` : ''} and {upcomingExamCount} upcoming exam{upcomingExamCount === 1 ? '' : 's'}.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" onClick={() => navigate('/digests/new')} className="text-xs bg-primary text-primary-foreground hover:bg-primary/90">
              <Scale className="h-3.5 w-3.5 mr-1.5" />
              New Digest
            </Button>
            <Button variant="outline" size="sm" onClick={() => navigate('/tasks')} className="text-xs">
              <CheckSquare className="h-3.5 w-3.5 mr-1.5" />
              Add Task
            </Button>
            <Button variant="outline" size="sm" onClick={() => navigate('/notes')} className="text-xs">
              <FileText className="h-3.5 w-3.5 mr-1.5" />
              Quick Note
            </Button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted-foreground font-mono border-t border-border/70 pt-3">
          <span className="inline-flex items-center gap-1.5">
            <Clock className="h-3.5 w-3.5" />
            {lastUpdated ? `Updated ${lastUpdated.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : 'Loading dashboard...'}
          </span>
          {overdueTasks.length > 0 && <span className="text-destructive font-semibold">{overdueTasks.length} overdue</span>}
          {dueSoonTasks.length > 0 && <span>{dueSoonTasks.length} due in 7 days</span>}
        </div>
      </div>

      {/* Metrics Cards */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
        <Card className="border-border hover:shadow-sm transition-shadow cursor-pointer" onClick={() => navigate('/subjects')}>
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between text-xs text-muted-foreground font-mono">
              <span>ENROLLED SUBJECTS</span>
              <BookOpen className="h-4 w-4 text-accent" />
            </div>
            <CardTitle className="text-2xl sm:text-3xl font-serif font-bold text-foreground pt-1">
              {loading ? <Skeleton className="h-8 w-14" /> : subjects.length}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {subjects.length === 0 && !loading ? 'No courses added yet' : 'Active courses this term'}
          </CardContent>
        </Card>

        <Card className="border-border hover:shadow-sm transition-shadow cursor-pointer" onClick={() => navigate('/digests')}>
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between text-xs text-muted-foreground font-mono">
              <span>CASE DIGESTS</span>
              <Scale className="h-4 w-4 text-accent" />
            </div>
            <CardTitle className="text-2xl sm:text-3xl font-serif font-bold text-foreground pt-1">
              {loading ? <Skeleton className="h-8 w-14" /> : digestCount}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {notesCount} notes &bull; {citationsCount} citations
          </CardContent>
        </Card>

        <Card className="border-border hover:shadow-sm transition-shadow cursor-pointer" onClick={() => navigate('/tasks')}>
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between text-xs text-muted-foreground font-mono">
              <span>TASK COMPLETION</span>
              <CheckSquare className="h-4 w-4 text-accent" />
            </div>
            <CardTitle className="text-2xl sm:text-3xl font-serif font-bold text-foreground pt-1">
              {loading ? <Skeleton className="h-8 w-14" /> : `${taskProgress}%`}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-1.5 text-xs text-muted-foreground">
            <Progress value={taskProgress} className="h-1.5" />
            <div className="text-[11px] font-mono">{completedTasks} of {totalTasks} completed</div>
          </CardContent>
        </Card>

        <Card className="border-border hover:shadow-sm transition-shadow cursor-pointer" onClick={() => navigate('/exams')}>
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between text-xs text-muted-foreground font-mono">
              <span>NEAREST EXAM</span>
              <Calendar className="h-4 w-4 text-accent" />
            </div>
            <CardTitle className="text-2xl sm:text-3xl font-serif font-bold text-foreground pt-1">
              {loading ? <Skeleton className="h-8 w-20" /> : daysUntilNextExam !== null ? (daysUntilNextExam > 0 ? `${daysUntilNextExam} Days` : daysUntilNextExam === 0 ? 'Today' : 'Past') : 'None'}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground truncate">
            {nextExam ? `${nextExam.subjects?.subject_name || 'Exam'} (${nextExam.examination_type})` : 'No exam recorded'}
          </CardContent>
        </Card>
      </div>

      {/* Main Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        <div className="lg:col-span-7 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-serif font-bold tracking-tight text-foreground">Recent Case Digests</h2>
            <Button variant="ghost" size="sm" onClick={() => navigate('/digests')} className="text-xs text-muted-foreground hover:text-foreground">
              View All ({digestCount}) <ArrowRight className="h-3.5 w-3.5 ml-1" />
            </Button>
          </div>

          {loading ? (
            <div className="space-y-3">
              {[1, 2, 3].map((n) => <Skeleton key={n} className="h-24 w-full rounded-xl" />)}
            </div>
          ) : recentDigests.length === 0 ? (
            <Card className="p-8 text-center border-dashed">
              <Scale className="h-8 w-8 text-muted-foreground mx-auto mb-2" />
              <p className="text-sm font-medium">No case digests drafted yet.</p>
              <p className="text-xs text-muted-foreground mt-1 mb-4">Brief Philippine cases with structured issues and doctrines.</p>
              <Button size="sm" onClick={() => navigate('/digests/new')}>Draft Case Digest</Button>
            </Card>
          ) : (
            <div className="space-y-3">
              {recentDigests.map((digest) => (
                <Card key={digest.id} className="hover:shadow-sm transition-shadow cursor-pointer border-border" onClick={() => navigate(`/digests/${digest.id}`)}>
                  <CardHeader className="py-3 px-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          {digest.subjects && (
                            <Badge variant="outline" className="text-[10px] font-mono border-l-2 pl-1.5" style={{ borderLeftColor: digest.subjects.color_tag || '#8B1E1E' }}>
                              {digest.subjects.course_code || digest.subjects.subject_name}
                            </Badge>
                          )}
                          <span className="text-xs font-mono text-muted-foreground">{digest.gr_number || 'No G.R.'}</span>
                          <Badge variant="secondary" className="text-[10px] capitalize">{digest.status || 'draft'}</Badge>
                        </div>
                        <CardTitle className="font-serif text-base hover:text-accent transition-colors line-clamp-1">{digest.case_title}</CardTitle>
                      </div>
                      {digest.is_favorite && <Star className="h-4 w-4 fill-amber-500 text-amber-500 shrink-0 mt-1" />}
                    </div>
                  </CardHeader>
                  <CardContent className="py-0 px-4 pb-3 text-xs text-muted-foreground">
                    <p className="line-clamp-2 text-foreground/75">{digest.doctrine ? `"${stripHtmlTags(digest.doctrine)}"` : (stripHtmlTags(digest.facts) || 'No facts recorded.')}</p>
                    <div className="mt-2 text-[10px] font-mono">Updated {new Date(digest.updated_at).toLocaleDateString()}</div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-5 space-y-6">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-serif font-bold tracking-tight text-foreground">Upcoming Examinations</h2>
              <Button variant="ghost" size="sm" onClick={() => navigate('/exams')} className="text-xs text-muted-foreground hover:text-foreground h-7 px-2">
                Schedule <ArrowRight className="h-3 w-3 ml-1" />
              </Button>
            </div>

            {loading ? (
              <div className="space-y-2">{[1, 2].map((n) => <Skeleton key={n} className="h-14 w-full" />)}</div>
            ) : upcomingExams.length === 0 ? (
              <Card className="p-4 text-center border-dashed text-xs text-muted-foreground">No upcoming exams scheduled.</Card>
            ) : (
              <div className="space-y-2">
                {upcomingExams.slice(0, 3).map((exam) => {
                  const daysLeft = Math.ceil((new Date(exam.examination_date).getTime() - startOfToday.getTime()) / (1000 * 60 * 60 * 24));
                  return (
                    <div key={exam.id} className="p-3 rounded-lg border border-border bg-card flex items-center justify-between gap-3 text-xs">
                      <div className="space-y-0.5 min-w-0">
                        <div className="font-medium text-foreground truncate">{exam.subjects?.subject_name || 'Law Course'}</div>
                        <div className="text-[11px] font-mono text-muted-foreground capitalize">
                          {exam.examination_type.replace('_', ' ')} &bull; {new Date(exam.examination_date).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
                        </div>
                      </div>
                      <Badge variant={daysLeft <= 3 ? 'destructive' : 'outline'} className="text-[10px] font-mono shrink-0">
                        {daysLeft === 0 ? 'Today' : `${daysLeft}d`}
                      </Badge>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-serif font-bold tracking-tight text-foreground">Priority Study Tasks</h2>
              <Button variant="ghost" size="sm" onClick={() => navigate('/tasks')} className="text-xs text-muted-foreground hover:text-foreground h-7 px-2">
                Task Board <ArrowRight className="h-3 w-3 ml-1" />
              </Button>
            </div>

            {loading ? (
              <div className="space-y-2">{[1, 2, 3].map((n) => <Skeleton key={n} className="h-14 w-full" />)}</div>
            ) : priorityTasks.length === 0 ? (
              <Card className="p-4 text-center border-dashed text-xs text-muted-foreground">No active tasks. You&apos;re clear.</Card>
            ) : (
              <div className="space-y-2">
                {priorityTasks.map((task) => {
                  const isOverdue = !!task.due_date && new Date(task.due_date) < startOfToday;
                  return (
                    <div key={task.id} className="p-3 rounded-lg border border-border bg-card flex items-center justify-between gap-3 text-xs">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className={`h-2 w-2 rounded-full shrink-0 ${task.priority === 'urgent' ? 'bg-red-500' : task.priority === 'high' ? 'bg-amber-500' : task.priority === 'medium' ? 'bg-blue-500' : 'bg-muted-foreground/50'}`} />
                        <div className="min-w-0">
                          <div className="font-medium text-foreground truncate">{task.title}</div>
                          <div className={`text-[10px] font-mono ${isOverdue ? 'text-destructive' : 'text-muted-foreground'}`}>
                            {task.due_date ? `Due ${new Date(task.due_date).toLocaleDateString()}` : 'No due date'}{task.subjects?.subject_name ? ` • ${task.subjects.subject_name}` : ''}
                          </div>
                        </div>
                      </div>
                      <Badge variant={isOverdue ? 'destructive' : 'outline'} className="text-[10px] capitalize shrink-0">{isOverdue ? 'overdue' : task.priority}</Badge>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
