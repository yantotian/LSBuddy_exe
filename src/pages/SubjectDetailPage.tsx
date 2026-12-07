import {
  ArrowLeft,
  Calendar,
  CheckSquare,
  ChevronRight,
  FileText,
  HelpCircle,
  Layers,
  Plus,
  Scale,
  Star,
  UserCheck,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { BarQuestionCard } from '@/components/bar-questions/BarQuestionCard';
import {
  BarQuestionDialog,
  DeleteBarQuestionDialog,
} from '@/components/bar-questions/BarQuestionDialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useAuth } from '@/contexts/AuthContext';
import { fetchSubjects, supabase } from '@/db/client';
import type { BarQuestion, CaseDigest, Examination, Flashcard, StudyNote, StudyTask, Subject } from '@/types/database';

export default function SubjectDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const navigate = useNavigate();

  const [subject, setSubject] = useState<Subject | null>(null);
  const [digests, setDigests] = useState<CaseDigest[]>([]);
  const [notes, setNotes] = useState<StudyNote[]>([]);
  const [tasks, setTasks] = useState<StudyTask[]>([]);
  const [exams, setExams] = useState<Examination[]>([]);
  const [barQuestions, setBarQuestions] = useState<BarQuestion[]>([]);
  const [codals, setCodals] = useState<Flashcard[]>([]);
  const [allSubjects, setAllSubjects] = useState<Subject[]>([]);
  const [loading, setLoading] = useState(true);

  const [barDialogOpen, setBarDialogOpen] = useState(false);
  const [editingBarQuestion, setEditingBarQuestion] = useState<BarQuestion | null>(null);
  const [deletingBarQuestion, setDeletingBarQuestion] = useState<BarQuestion | null>(null);
  const [expandedBarId, setExpandedBarId] = useState<string | null>(null);

  const fetchSubjectData = async () => {
    if (!id || !user) return;
    setLoading(true);
    try {
      const { data: subData, error: subErr } = await supabase
        .from('subjects')
        .select('*')
        .eq('id', id)
        .eq('user_id', user.id)
        .single();

      if (subErr) throw subErr;
      setSubject(subData as Subject);

      // Fetch linked entities in parallel
      const [
        { data: digestData },
        { data: noteData },
        { data: taskData },
        { data: examData },
        { data: barQData },
        { data: codalData },
        { data: subjectList },
      ] = await Promise.all([
        supabase
          .from('case_digests')
          .select('*, case_digest_issues(*)')
          .eq('subject_id', id)
          .eq('user_id', user.id)
          .order('created_at', { ascending: false }),
        supabase
          .from('study_notes')
          .select('*')
          .eq('subject_id', id)
          .eq('user_id', user.id)
          .order('updated_at', { ascending: false }),
        supabase
          .from('study_tasks')
          .select('*')
          .eq('subject_id', id)
          .eq('user_id', user.id)
          .order('created_at', { ascending: false }),
        supabase
          .from('examinations')
          .select('*')
          .eq('subject_id', id)
          .eq('user_id', user.id)
          .order('exam_date', { ascending: true }),
        supabase
          .from('bar_questions')
          .select('id, subject_id, question, year, exam_set, category, created_at')
          .eq('subject_id', id)
          .eq('user_id', user.id)
          .order('created_at', { ascending: false }),
        supabase
          .from('flashcards')
          .select('id, subject_id, deck_name, category, front_text, back_text, confidence_level, review_count, last_reviewed_at, next_review_at, created_at, updated_at')
          .eq('subject_id', id)
          .eq('user_id', user.id)
          .order('created_at', { ascending: false }),
        fetchSubjects(user.id),
      ]);

      setDigests(digestData || []);
      setNotes(noteData || []);
      setTasks(taskData || []);
      setExams(examData || []);
      setBarQuestions(barQData || []);
      setCodals((codalData as Flashcard[]) || []);
      setAllSubjects((subjectList as Subject[]) || []);
    } catch (err: any) {
      toast.error('Failed to load subject: ' + err.message);
      navigate('/subjects');
    } finally {
      setLoading(false);
    }
  };

  const fetchBarQuestions = async () => {
    if (!id || !user) return;
    const { data } = await supabase
      .from('bar_questions')
      .select('*')
      .eq('subject_id', id)
      .eq('user_id', user.id)
      .order('updated_at', { ascending: false });
    setBarQuestions(data || []);
  };

  useEffect(() => {
    fetchSubjectData();
  }, [id, user]);

  if (loading || !subject) {
    return (
      <div className="space-y-4 max-w-7xl mx-auto animate-pulse">
        <div className="h-8 w-48 bg-muted rounded" />
        <div className="h-40 bg-muted/40 rounded-xl" />
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12">
      {/* Back Button */}
      <Button
        variant="ghost"
        size="sm"
        onClick={() => navigate('/subjects')}
        className="text-xs text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-3.5 w-3.5 mr-1.5" />
        Back to Subjects
      </Button>

      {/* Subject Header Banner */}
      <div
        className="rounded-xl border border-border p-6 shadow-sm relative overflow-hidden"
        style={{ borderTop: `4px solid ${subject.color_tag || '#8B1E1E'}` }}
      >
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              {subject.course_code && (
                <Badge variant="outline" className="font-mono text-xs">
                  {subject.course_code}
                </Badge>
              )}
              <span className="text-xs font-mono text-muted-foreground">
                {subject.semester} &bull; {subject.academic_year}
              </span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-serif font-bold tracking-tight text-foreground">
              {subject.subject_name}
            </h1>
            {subject.professor_name && (
              <div className="flex items-center gap-2 text-sm text-foreground/80">
                <UserCheck className="h-4 w-4 text-accent" />
                <span>Instructor: <strong>{subject.professor_name}</strong></span>
              </div>
            )}
            {subject.description && (
              <p className="text-xs text-muted-foreground max-w-2xl pt-1">
                {subject.description}
              </p>
            )}
          </div>

          {/* Quick Actions */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button
              size="sm"
              onClick={() => navigate(`/digests/new?subject_id=${subject.id}`)}
              className="bg-primary text-primary-foreground"
            >
              <Scale className="h-3.5 w-3.5 mr-1.5" />
              Brief Case
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => navigate(`/notes?subject_id=${subject.id}`)}
            >
              <FileText className="h-3.5 w-3.5 mr-1.5" />
              Add Note
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => navigate(`/tasks?subject_id=${subject.id}`)}
            >
              <CheckSquare className="h-3.5 w-3.5 mr-1.5" />
              Add Task
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setEditingBarQuestion(null);
                setBarDialogOpen(true);
              }}
            >
              <HelpCircle className="h-3.5 w-3.5 mr-1.5" />
              Add Question
            </Button>
          </div>
        </div>

        {/* Aggregate Stats */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4 mt-6 pt-6 border-t border-border/60">
          <div>
            <div className="text-2xl font-serif font-bold text-foreground">{digests.length}</div>
            <div className="text-xs text-muted-foreground font-mono">Case Digests</div>
          </div>
          <div>
            <div className="text-2xl font-serif font-bold text-foreground">{notes.length}</div>
            <div className="text-xs text-muted-foreground font-mono">Study Notes</div>
          </div>
          <div>
            <div className="text-2xl font-serif font-bold text-foreground">
              {tasks.filter((t) => t.status !== 'completed').length}
            </div>
            <div className="text-xs text-muted-foreground font-mono">Active Tasks</div>
          </div>
          <div>
            <div className="text-2xl font-serif font-bold text-foreground">{exams.length}</div>
            <div className="text-xs text-muted-foreground font-mono">Scheduled Exams</div>
          </div>
          <div>
            <div className="text-2xl font-serif font-bold text-foreground">{barQuestions.length}</div>
            <div className="text-xs text-muted-foreground font-mono">Bar Questions</div>
          </div>
          <button
            type="button"
            onClick={() => navigate(`/flashcards?subject=${subject.id}`)}
            className="rounded-lg hover:bg-accent/10 transition-colors -m-1 p-1 group"
            title={`Open codal provisions for ${subject.subject_name}`}
            aria-label={`Open codal provisions for ${subject.subject_name}`}
          >
            <div className="text-2xl font-serif font-bold text-foreground group-hover:text-accent transition-colors inline-flex items-center gap-1.5 justify-center">
              <Layers className="h-5 w-5 text-accent" />
              {codals.length}
            </div>
            <div className="text-xs text-muted-foreground font-mono group-hover:text-accent transition-colors">Codal Provisions</div>
          </button>
        </div>
      </div>

      {/* Content Tabs */}
      <Tabs defaultValue="digests" className="space-y-4">
        <TabsList className="grid grid-cols-3 sm:grid-cols-6 w-full max-w-4xl h-auto">
          <TabsTrigger value="digests" className="text-xs whitespace-normal leading-tight">
            Digests ({digests.length})
          </TabsTrigger>
          <TabsTrigger value="notes" className="text-xs whitespace-normal leading-tight">
            Notes ({notes.length})
          </TabsTrigger>
          <TabsTrigger value="tasks" className="text-xs whitespace-normal leading-tight">
            Tasks ({tasks.length})
          </TabsTrigger>
          <TabsTrigger value="exams" className="text-xs whitespace-normal leading-tight">
            Exams ({exams.length})
          </TabsTrigger>
          <TabsTrigger value="bar_questions" className="text-xs whitespace-normal leading-tight">
            Bar Questions ({barQuestions.length})
          </TabsTrigger>
          <TabsTrigger value="codals" className="text-xs whitespace-normal leading-tight">
            Codals ({codals.length})
          </TabsTrigger>
        </TabsList>

        {/* Tab 1: Case Digests */}
        <TabsContent value="digests" className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-serif font-semibold">Assigned Case Digests</h2>
            <Button
              size="sm"
              variant="outline"
              onClick={() => navigate(`/digests/new?subject_id=${subject.id}`)}
              className="text-xs"
            >
              <Plus className="h-3.5 w-3.5 mr-1" />
              New Digest
            </Button>
          </div>

          {digests.length === 0 ? (
            <Card className="p-8 text-center border-dashed">
              <Scale className="h-8 w-8 text-muted-foreground mx-auto mb-2" />
              <p className="text-sm font-medium">No case digests drafted for this subject yet.</p>
              <p className="text-xs text-muted-foreground mt-1 mb-4">
                Enter syllabus cases, issues, and rulings for quick recitation reference.
              </p>
              <Button
                size="sm"
                onClick={() => navigate(`/digests/new?subject_id=${subject.id}`)}
              >
                Draft Case Digest
              </Button>
            </Card>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {digests.map((digest) => (
                <Card
                  key={digest.id}
                  className="hover:shadow-md transition-shadow cursor-pointer flex flex-col justify-between"
                  onClick={() => navigate(`/digests/${digest.id}`)}
                >
                  <CardHeader className="pb-2">
                    <div className="flex items-start justify-between gap-2">
                      <CardTitle className="font-serif text-lg leading-snug line-clamp-2">
                        {digest.case_title}
                      </CardTitle>
                      {digest.is_favorite && (
                        <Star className="h-4 w-4 fill-amber-500 text-amber-500 shrink-0" />
                      )}
                    </div>
                    <CardDescription className="text-xs font-mono">
                      {digest.gr_number || 'No G.R. Number'} &bull;{' '}
                      {digest.decision_date || 'Date Unspecified'}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="pb-3 text-xs text-muted-foreground">
                    {digest.doctrine ? (
                      <p className="line-clamp-2 italic">&ldquo;{digest.doctrine}&rdquo;</p>
                    ) : (
                      <p className="line-clamp-2">{digest.facts || 'No facts entered.'}</p>
                    )}
                  </CardContent>
                  <CardFooter className="border-t border-border/60 pt-2 pb-2 text-[11px] text-muted-foreground flex justify-between items-center">
                    <Badge variant={digest.status === 'completed' ? 'default' : 'secondary'} className="text-[10px]">
                      {digest.status}
                    </Badge>
                    <span className="flex items-center text-accent">
                      Read Digest <ChevronRight className="h-3 w-3 ml-0.5" />
                    </span>
                  </CardFooter>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>

        {/* Tab 2: Study Notes */}
        <TabsContent value="notes" className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-serif font-semibold">Subject Study Notes</h2>
            <Button
              size="sm"
              variant="outline"
              onClick={() => navigate(`/notes?subject_id=${subject.id}`)}
              className="text-xs"
            >
              <Plus className="h-3.5 w-3.5 mr-1" />
              Add Note
            </Button>
          </div>

          {notes.length === 0 ? (
            <Card className="p-8 text-center border-dashed">
              <FileText className="h-8 w-8 text-muted-foreground mx-auto mb-2" />
              <p className="text-sm font-medium">No study notes recorded for this subject.</p>
              <Button
                size="sm"
                className="mt-3"
                onClick={() => navigate(`/notes?subject_id=${subject.id}`)}
              >
                Create Study Note
              </Button>
            </Card>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {notes.map((note) => (
                <Card
                  key={note.id}
                  className="hover:shadow-md transition-shadow cursor-pointer"
                  onClick={() => navigate(`/notes?id=${note.id}`)}
                >
                  <CardHeader className="pb-2">
                    <CardTitle className="font-serif text-base">{note.title}</CardTitle>
                    <CardDescription className="text-xs font-mono">
                      {new Date(note.created_at).toLocaleDateString()}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="text-xs text-muted-foreground">
                    <p className="line-clamp-3 whitespace-pre-line">{note.content}</p>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>

        {/* Tab 3: Study Tasks */}
        <TabsContent value="tasks" className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-serif font-semibold">Course Assignments & Tasks</h2>
            <Button
              size="sm"
              variant="outline"
              onClick={() => navigate(`/tasks?subject_id=${subject.id}`)}
              className="text-xs"
            >
              <Plus className="h-3.5 w-3.5 mr-1" />
              Add Task
            </Button>
          </div>

          {tasks.length === 0 ? (
            <Card className="p-8 text-center border-dashed">
              <CheckSquare className="h-8 w-8 text-muted-foreground mx-auto mb-2" />
              <p className="text-sm font-medium">No tasks scheduled for this subject.</p>
              <Button
                size="sm"
                className="mt-3"
                onClick={() => navigate(`/tasks?subject_id=${subject.id}`)}
              >
                Add Study Task
              </Button>
            </Card>
          ) : (
            <div className="space-y-2">
              {tasks.map((task) => (
                <div
                  key={task.id}
                  className="p-3 rounded-lg border border-border bg-card flex items-center justify-between gap-3 text-xs"
                >
                  <div className="flex items-center gap-3">
                    <div
                      className={`h-2.5 w-2.5 rounded-full ${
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
                      <div className={`font-medium ${task.status === 'completed' ? 'line-through text-muted-foreground' : 'text-foreground'}`}>
                        {task.title}
                      </div>
                      {task.due_date && (
                        <div className="text-[11px] text-muted-foreground font-mono">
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
        </TabsContent>

        {/* Tab 4: Examinations */}
        <TabsContent value="exams" className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-serif font-semibold">Examination Timetable</h2>
            <Button
              size="sm"
              variant="outline"
              onClick={() => navigate(`/exams?subject_id=${subject.id}`)}
              className="text-xs"
            >
              <Plus className="h-3.5 w-3.5 mr-1" />
              Schedule Exam
            </Button>
          </div>

          {exams.length === 0 ? (
            <Card className="p-8 text-center border-dashed">
              <Calendar className="h-8 w-8 text-muted-foreground mx-auto mb-2" />
              <p className="text-sm font-medium">No upcoming exams recorded for this subject.</p>
              <Button
                size="sm"
                className="mt-3"
                onClick={() => navigate(`/exams?subject_id=${subject.id}`)}
              >
                Add Examination Date
              </Button>
            </Card>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {exams.map((exam) => (
                <Card key={exam.id} className="border-border">
                  <CardHeader className="pb-2">
                    <div className="flex items-center justify-between">
                      <Badge className="capitalize text-xs font-mono">{exam.examination_type}</Badge>
                      <span className="text-xs font-mono text-muted-foreground">
                        {new Date(exam.examination_date).toLocaleDateString()}
                      </span>
                    </div>
                    <CardTitle className="font-serif text-lg pt-1">
                      {new Date(exam.examination_date).toLocaleDateString(undefined, {
                        weekday: 'long',
                        month: 'long',
                        day: 'numeric',
                        year: 'numeric',
                      })}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="text-xs text-muted-foreground space-y-2">
                    {exam.topics_covered && (
                      <div>
                        <strong className="text-foreground">Coverage:</strong> {exam.topics_covered}
                      </div>
                    )}
                    {exam.notes && (
                      <div className="italic text-muted-foreground">
                        Notes: {exam.notes}
                      </div>
                    )}
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>

        {/* Tab 5: Bar Questions */}
        <TabsContent value="bar_questions" className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-lg font-serif font-semibold">Assigned Bar Questions</h2>
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="ghost"
                onClick={() => navigate(`/bar-questions?subject_id=${subject.id}`)}
                className="text-xs text-muted-foreground"
              >
                Open in Bar Questions
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setEditingBarQuestion(null);
                  setBarDialogOpen(true);
                }}
                className="text-xs"
              >
                <Plus className="h-3.5 w-3.5 mr-1" />
                Add Question
              </Button>
            </div>
          </div>

          {barQuestions.length === 0 ? (
            <Card className="p-8 text-center border-dashed">
              <HelpCircle className="h-8 w-8 text-muted-foreground mx-auto mb-2" />
              <p className="text-sm font-medium">No bar questions assigned to this subject yet.</p>
              <p className="text-xs text-muted-foreground mt-1 mb-4">
                Record bar exam questions and your preferred model answers for review.
              </p>
              <Button
                size="sm"
                onClick={() => {
                  setEditingBarQuestion(null);
                  setBarDialogOpen(true);
                }}
              >
                Add Bar Question
              </Button>
            </Card>
          ) : (
            <div className="space-y-3">
              {barQuestions.map((q) => (
                <BarQuestionCard
                  key={q.id}
                  question={q}
                  expanded={expandedBarId === q.id}
                  onToggleExpand={() => setExpandedBarId(expandedBarId === q.id ? null : q.id)}
                  onEdit={() => {
                    setEditingBarQuestion(q);
                    setBarDialogOpen(true);
                  }}
                  onDelete={() => setDeletingBarQuestion(q)}
                  showSubject={false}
                />
              ))}
            </div>
          )}
        </TabsContent>

        {/* Tab 6: Codal Provisions */}
        <TabsContent value="codals" className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-lg font-serif font-semibold">Connected Codal Provisions</h2>
            <Button
              size="sm"
              variant="outline"
              onClick={() => navigate(`/flashcards?subject=${subject.id}`)}
              className="text-xs"
            >
              <Layers className="h-3.5 w-3.5 mr-1" />
              Open in Codal Provisions
            </Button>
          </div>

          {codals.length === 0 ? (
            <Card className="p-8 text-center border-dashed">
              <Layers className="h-8 w-8 text-muted-foreground mx-auto mb-2" />
              <p className="text-sm font-medium">No codal provisions connected to this subject yet.</p>
              <p className="text-xs text-muted-foreground mt-1 mb-4">
                Link codal cards to this subject to access them here quickly.
              </p>
              <Button size="sm" onClick={() => navigate(`/flashcards?subject=${subject.id}`)}>
                Open Codal Provisions
              </Button>
            </Card>
          ) : (
            <div className="space-y-3">
              {codals.map((c) => (
                <Card
                  key={c.id}
                  className="cursor-pointer hover:border-accent/40 transition-colors"
                  onClick={() => navigate(`/flashcards?subject=${subject.id}`)}
                >
                  <CardHeader className="pb-2">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <CardDescription className="text-xs font-mono">{c.deck_name}</CardDescription>
                        <CardTitle className="font-serif text-base mt-1 line-clamp-2">
                          {(c.front_text || '').split('\n')[0]}
                        </CardTitle>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {c.category && <Badge variant="outline" className="text-[11px]">{c.category}</Badge>}
                        <ChevronRight className="h-4 w-4 text-muted-foreground" />
                      </div>
                    </div>
                  </CardHeader>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>
      </Tabs>

      <BarQuestionDialog
        open={barDialogOpen}
        onOpenChange={setBarDialogOpen}
        editing={editingBarQuestion}
        subjects={allSubjects}
        defaultSubjectId={subject.id}
        onSaved={fetchBarQuestions}
      />

      <DeleteBarQuestionDialog
        question={deletingBarQuestion}
        onOpenChange={(open) => !open && setDeletingBarQuestion(null)}
        onDeleted={(deletedId) =>
          setBarQuestions((prev) => prev.filter((q) => q.id !== deletedId))
        }
      />
    </div>
  );
}
