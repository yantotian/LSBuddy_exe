import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { fetchSubjects, supabase } from '@/db/client';
import type { CaseDigest, Examination, StudyTask, Subject } from '@/types/database';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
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
  Timer,
  Layers,
} from 'lucide-react';

export default function DashboardPage() {
  const { user, profile } = useAuth();
  const navigate = useNavigate();

  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [recentDigests, setRecentDigests] = useState<CaseDigest[]>([]);
  const [digestCount, setDigestCount] = useState(0);
  const [taskTotal, setTaskTotal] = useState(0);
  const [completedTaskCount, setCompletedTaskCount] = useState(0);
  const [tasks, setTasks] = useState<StudyTask[]>([]);
  const [exams, setExams] = useState<Examination[]>([]);
  const [, setNotesCount] = useState(0);
  const [, setCitationsCount] = useState(0);
  const [, setLoading] = useState(true);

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
          .select('id, case_title, gr_number, doctrine, facts, is_favorite, updated_at, subjects(subject_name, course_code, color_tag)')
          .eq('user_id', user.id)
          .order('updated_at', { ascending: false })
          .limit(5),
        supabase
          .from('study_tasks')
          .select('*, subjects(subject_name, color_tag)')
          .eq('user_id', user.id)
          .order('due_date', { ascending: true })
          .limit(6),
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

  // Upcoming exam (closest one)
  const nextExam = exams.find((e) => new Date(e.examination_date) >= new Date()) || exams[0];
  const daysUntilNextExam = nextExam
    ? Math.ceil(
        (new Date(nextExam.examination_date).getTime() - new Date().getTime()) /
          (1000 * 60 * 60 * 24)
      )
    : null;

  return (
    <div className="space-y-8 max-w-7xl mx-auto pb-12">
      {/* Welcome Banner */}
      <div className="p-6 rounded-xl border border-border bg-card/60 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 text-xs font-mono uppercase tracking-wider text-muted-foreground">
            <GraduationCap className="h-3.5 w-3.5 text-accent" />
            <span>
              {profile?.law_school || 'Philippine Law School'} &bull; {profile?.year_level || '1L'}
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-serif font-bold text-foreground">
            Good day, {profile?.full_name || 'Counsel'}.
          </h1>
          <p className="text-xs sm:text-sm text-muted-foreground max-w-2xl">
            You have {tasks.filter((t) => t.status !== 'completed').length} active reading assignments and{' '}
            {exams.length} scheduled examinations. Prepare your digests thoroughly.
          </p>
        </div>

        {/* Quick Actions */}
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            onClick={() => navigate('/digests/new')}
            className="text-xs bg-primary text-primary-foreground hover:bg-primary/90"
          >
            <Scale className="h-3.5 w-3.5 mr-1.5" />
            New Digest
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => navigate('/recitation')}
            className="text-xs text-accent border-accent/40 hover:bg-accent/10"
          >
            <Timer className="h-3.5 w-3.5 mr-1.5" />
            Timed Recitation
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => navigate('/flashcards')}
            className="text-xs"
          >
            <Layers className="h-3.5 w-3.5 mr-1.5" />
            Codal Decks
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => navigate('/tasks')}
            className="text-xs"
          >
            <CheckSquare className="h-3.5 w-3.5 mr-1.5" />
            Add Task
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => navigate('/notes')}
            className="text-xs"
          >
            <FileText className="h-3.5 w-3.5 mr-1.5" />
            Quick Note
          </Button>
        </div>
      </div>

      {/* Metrics Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Total Subjects */}
        <Card
          className="border-border hover:shadow-sm transition-shadow cursor-pointer"
          onClick={() => navigate('/subjects')}
        >
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between text-xs text-muted-foreground font-mono">
              <span>ENROLLED SUBJECTS</span>
              <BookOpen className="h-4 w-4 text-accent" />
            </div>
            <CardTitle className="text-2xl sm:text-3xl font-serif font-bold text-foreground pt-1">
              {subjects.length}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {subjects.length === 0 ? 'No courses added yet' : 'Active courses this academic term'}
          </CardContent>
        </Card>

        {/* Total Digests */}
        <Card
          className="border-border hover:shadow-sm transition-shadow cursor-pointer"
          onClick={() => navigate('/digests')}
        >
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between text-xs text-muted-foreground font-mono">
              <span>CASE DIGESTS</span>
              <Scale className="h-4 w-4 text-accent" />
            </div>
            <CardTitle className="text-2xl sm:text-3xl font-serif font-bold text-foreground pt-1">
              {digestCount}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Multi-issue briefs with rulings & authorities
          </CardContent>
        </Card>

        {/* Study Tasks Progress */}
        <Card
          className="border-border hover:shadow-sm transition-shadow cursor-pointer"
          onClick={() => navigate('/tasks')}
        >
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between text-xs text-muted-foreground font-mono">
              <span>TASK COMPLETION</span>
              <CheckSquare className="h-4 w-4 text-accent" />
            </div>
            <CardTitle className="text-2xl sm:text-3xl font-serif font-bold text-foreground pt-1">
              {taskProgress}%
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-1.5 text-xs text-muted-foreground">
            <Progress value={taskProgress} className="h-1.5" />
            <div className="text-[11px] font-mono">
              {completedTasks} of {totalTasks} assignments completed
            </div>
          </CardContent>
        </Card>

        {/* Upcoming Examination Countdown */}
        <Card
          className="border-border hover:shadow-sm transition-shadow cursor-pointer"
          onClick={() => navigate('/exams')}
        >
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between text-xs text-muted-foreground font-mono">
              <span>NEAREST EXAM</span>
              <Calendar className="h-4 w-4 text-accent" />
            </div>
            <CardTitle className="text-2xl sm:text-3xl font-serif font-bold text-foreground pt-1">
              {daysUntilNextExam !== null
                ? daysUntilNextExam >= 0
                  ? `${daysUntilNextExam} Days`
                  : 'Due Today'
                : 'None'}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground truncate">
            {nextExam ? `${nextExam.subjects?.subject_name || 'Exam'} (${nextExam.examination_type})` : 'No upcoming exam recorded'}
          </CardContent>
        </Card>
      </div>

      {/* Main Grid: Recent Digests & Tasks / Exams */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        {/* Left 7 cols: Recent Case Digests */}
        <div className="lg:col-span-7 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-serif font-bold tracking-tight text-foreground">
              Recent Case Digests
            </h2>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => navigate('/digests')}
              className="text-xs text-muted-foreground hover:text-foreground"
            >
              View All ({digestCount})
              <ArrowRight className="h-3.5 w-3.5 ml-1" />
            </Button>
          </div>

          {recentDigests.length === 0 ? (
            <Card className="p-8 text-center border-dashed">
              <Scale className="h-8 w-8 text-muted-foreground mx-auto mb-2" />
              <p className="text-sm font-medium">No case digests drafted yet.</p>
              <p className="text-xs text-muted-foreground mt-1 mb-4">
                Brief Philippine landmark cases manually with structured issues and legal doctrines.
              </p>
              <Button size="sm" onClick={() => navigate('/digests/new')}>
                Draft Case Digest
              </Button>
            </Card>
          ) : (
            <div className="space-y-3">
              {recentDigests.map((digest) => (
                <Card
                  key={digest.id}
                  className="hover:shadow-sm transition-shadow cursor-pointer border-border"
                  onClick={() => navigate(`/digests/${digest.id}`)}
                >
                  <CardHeader className="py-3 px-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2">
                          {digest.subjects && (
                            <Badge
                              variant="outline"
                              className="text-[10px] font-mono border-l-2 pl-1.5"
                              style={{ borderLeftColor: digest.subjects.color_tag || '#8B1E1E' }}
                            >
                              {digest.subjects.course_code || digest.subjects.subject_name}
                            </Badge>
                          )}
                          <span className="text-xs font-mono text-muted-foreground">
                            {digest.gr_number || 'No G.R.'}
                          </span>
                        </div>
                        <CardTitle className="font-serif text-base hover:text-accent transition-colors line-clamp-1">
                          {digest.case_title}
                        </CardTitle>
                      </div>

                      {digest.is_favorite && (
                        <Star className="h-4 w-4 fill-amber-500 text-amber-500 shrink-0 mt-1" />
                      )}
                    </div>
                  </CardHeader>
                  <CardContent className="py-0 px-4 pb-3 text-xs text-muted-foreground">
                    {digest.doctrine ? (
                      <p className="line-clamp-2 italic text-foreground/80 text-[11px]">
                        &ldquo;{digest.doctrine}&rdquo;
                      </p>
                    ) : (
                      <p className="line-clamp-2 text-foreground/70">
                        {digest.facts || 'No facts recorded.'}
                      </p>
                    )}
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </div>

        {/* Right 5 cols: Tasks & Examinations */}
        <div className="lg:col-span-5 space-y-6">
          {/* Upcoming Examinations */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-serif font-bold tracking-tight text-foreground">
                Upcoming Examinations
              </h2>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => navigate('/exams')}
                className="text-xs text-muted-foreground hover:text-foreground h-7 px-2"
              >
                Schedule <ArrowRight className="h-3 w-3 ml-1" />
              </Button>
            </div>

            {exams.length === 0 ? (
              <Card className="p-4 text-center border-dashed text-xs text-muted-foreground">
                No exam dates recorded. Add exam schedules to view countdowns.
              </Card>
            ) : (
              <div className="space-y-2">
                {exams.slice(0, 3).map((exam) => (
                  <div
                    key={exam.id}
                    className="p-3 rounded-lg border border-border bg-card flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="space-y-0.5">
                      <div className="font-medium text-foreground">
                        {exam.subjects?.subject_name || 'Law Course'}
                      </div>
                      <div className="text-[11px] font-mono text-muted-foreground capitalize">
                        {exam.examination_type} Exam &bull;{' '}
                        {new Date(exam.examination_date).toLocaleDateString(undefined, {
                          month: 'short',
                          day: 'numeric',
                        })}
                      </div>
                    </div>
                    <Badge variant="outline" className="text-[10px] font-mono">
                      {Math.ceil(
                        (new Date(exam.examination_date).getTime() - new Date().getTime()) /
                          (1000 * 60 * 60 * 24)
                      )}{' '}
                      d left
                    </Badge>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Daily Study Tasks */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-serif font-bold tracking-tight text-foreground">
                Priority Study Tasks
              </h2>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => navigate('/tasks')}
                className="text-xs text-muted-foreground hover:text-foreground h-7 px-2"
              >
                Task Board <ArrowRight className="h-3 w-3 ml-1" />
              </Button>
            </div>

            {tasks.length === 0 ? (
              <Card className="p-4 text-center border-dashed text-xs text-muted-foreground">
                No study tasks. Click "Add Task" to create assignments.
              </Card>
            ) : (
              <div className="space-y-2">
                {tasks.slice(0, 4).map((task) => (
                  <div
                    key={task.id}
                    className="p-3 rounded-lg border border-border bg-card flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="flex items-center gap-2.5">
                      <div
                        className={`h-2 w-2 rounded-full ${
                          task.status === 'completed'
                            ? 'bg-emerald-500'
                            : task.priority === 'urgent'
                            ? 'bg-red-500'
                            : task.priority === 'high'
                            ? 'bg-amber-500'
                            : 'bg-blue-500'
                        }`}
                      />
                      <div>
                        <div
                          className={`font-medium ${
                            task.status === 'completed' ? 'line-through text-muted-foreground' : 'text-foreground'
                          }`}
                        >
                          {task.title}
                        </div>
                        {task.due_date && (
                          <div className="text-[10px] text-muted-foreground font-mono">
                            Due: {new Date(task.due_date).toLocaleDateString()}
                          </div>
                        )}
                      </div>
                    </div>
                    <Badge variant="outline" className="text-[10px] capitalize">
                      {task.status}
                    </Badge>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
