import { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { fetchSubjects, supabase } from '@/db/client';
import type { Examination, Subject, ExamType, ExamStatus } from '@/types/database';
import { Card, CardContent, CardDescription, CardHeader, CardTitle, CardFooter } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { EmptyState } from '@/components/common/EmptyState';
import { ExamCalendar } from '@/components/subjects/ExamCalendar';
import { toast } from 'sonner';
import {
  Plus,
  Trash2,
  Edit2,
  List,
  CalendarDays,
} from 'lucide-react';

export default function ExaminationsPage() {
  const { user } = useAuth();
  const [searchParams] = useSearchParams();
  const initialSubject = searchParams.get('subject_id') || 'all';

  const [exams, setExams] = useState<Examination[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [loading, setLoading] = useState(true);

  // Calendar view
  const [view, setView] = useState<'list' | 'calendar'>('list');
  const now = new Date();
  const [calendarMonth, setCalendarMonth] = useState(now.getMonth());
  const [calendarYear, setCalendarYear] = useState(now.getFullYear());

  // Filters
  const [selectedSubject, setSelectedSubject] = useState(initialSubject);

  // Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingExam, setEditingExam] = useState<Examination | null>(null);
  const [subjectId, setSubjectId] = useState('');
  const [examType, setExamType] = useState<ExamType>('midterm');
  const [examDate, setExamDate] = useState('');
  const [topicsCovered, setTopicsCovered] = useState('');
  const [notes, setNotes] = useState('');
  const [status, setStatus] = useState<ExamStatus>('scheduled');
  const [saving, setSaving] = useState(false);

  const [deleteExamId, setDeleteExamId] = useState<string | null>(null);

  const fetchData = async () => {
    if (!user) return;
    setLoading(true);
    try {
      const [{ data: sData }, { data: eData, error }] = await Promise.all([
        fetchSubjects(user.id),
        supabase
          .from('examinations')
          .select('*, subjects(subject_name, course_code, color_tag)')
          .eq('user_id', user.id)
          .order('examination_date', { ascending: true }),
      ]);

      if (error) throw error;
      setSubjects(sData || []);
      setExams(eData || []);
    } catch (err: any) {
      toast.error('Failed to load exam schedules: ' + err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [user]);

  const handleOpenCreate = () => {
    setEditingExam(null);
    setSubjectId(selectedSubject !== 'all' ? selectedSubject : '');
    setExamType('midterm');
    setExamDate(new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString().split('T')[0]);
    setTopicsCovered('');
    setNotes('');
    setStatus('scheduled');
    setModalOpen(true);
  };

  const handleOpenEdit = (exam: Examination) => {
    setEditingExam(exam);
    setSubjectId(exam.subject_id || '');
    setExamType(exam.examination_type);
    setExamDate(exam.examination_date ? exam.examination_date.split('T')[0] : '');
    setTopicsCovered(exam.topics_covered || '');
    setNotes(exam.notes || '');
    setStatus(exam.status);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!examDate) {
      toast.error('Examination date is required');
      return;
    }
    if (!user) return;

    setSaving(true);
    try {
      if (editingExam) {
        const { error } = await supabase
          .from('examinations')
          .update({
            subject_id: subjectId === 'none' ? null : (subjectId || null),
            examination_type: examType,
            examination_date: new Date(examDate).toISOString(),
            topics_covered: topicsCovered.trim() || null,
            notes: notes.trim() || null,
            status,
            updated_at: new Date().toISOString(),
          })
          .eq('id', editingExam.id);

        if (error) throw error;
        toast.success('Examination schedule updated');
      } else {
        const { error } = await supabase.from('examinations').insert({
          user_id: user.id,
          subject_id: subjectId === 'none' ? null : (subjectId || null),
          examination_type: examType,
          examination_date: new Date(examDate).toISOString(),
          topics_covered: topicsCovered.trim() || null,
          notes: notes.trim() || null,
          status,
        });

        if (error) throw error;
        toast.success('Examination scheduled');
      }

      setModalOpen(false);
      await fetchData();
    } catch (err: any) {
      toast.error('Error saving examination: ' + err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteExamId) return;
    try {
      const { error } = await supabase.from('examinations').delete().eq('id', deleteExamId);
      if (error) throw error;
      toast.success('Examination deleted');
      setDeleteExamId(null);
      setExams((prev) => prev.filter((e) => e.id !== deleteExamId));
    } catch (err: any) {
      toast.error('Failed to delete examination: ' + err.message);
    }
  };

  const filteredExams = exams.filter((e) => {
    return selectedSubject === 'all' || e.subject_id === selectedSubject;
  });

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border pb-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-serif font-bold tracking-tight text-foreground">
            Examination Schedule & Bar Preparation
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Track midterm, final, and mock bar examination timetables and coverage areas.
          </p>
        </div>
        <div className="flex gap-3 sm:flex-wrap items-center">
          <div className="flex items-center gap-1 text-xs font-mono text-muted-foreground">
            <span className={`text-foreground font-bold ${view === 'list' ? 'text-accent' : ''}`}>List</span>
            <span className="text-[10px] opacity-60">•</span>
            <span className={`text-foreground font-bold ${view === 'calendar' ? 'text-accent' : ''}`}>Calendar</span>
          </div>
          <div className="flex gap-1">
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7"
              onClick={() => setView('list')}
              title="List view"
            >
              <List className="h-3.5 w-3.5" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7"
              onClick={() => setView('calendar')}
              title="Calendar view"
            >
              <CalendarDays className="h-3.5 w-3.5" />
            </Button>
          </div>
          <Button onClick={handleOpenCreate} className="self-start sm:self-auto">
            <Plus className="h-4 w-4 mr-1.5" />
            Schedule Exam
          </Button>
        </div>
      </div>

      {/* Filter */}
      <div className="flex gap-3">
        <Select value={selectedSubject} onValueChange={setSelectedSubject}>
          <SelectTrigger className="w-full sm:w-64">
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

      {/* Calendar View */}
      {view === 'calendar' && !loading && (
        <div className="max-w-4xl mx-auto">
          <ExamCalendar
            examinations={filteredExams}
            month={calendarMonth}
            year={calendarYear}
            onMonthChange={(m, y) => {
              setCalendarMonth(m);
              setCalendarYear(y);
            }}
            onExamClick={(exam) => {
              setView('list');
              setSelectedSubject(exam.subject_id || 'all');
              handleOpenEdit(exam);
            }}
          />
        </div>
      )}

      {/* List View */}
      {view === 'list' && (
        <>
          {loading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {[1, 2, 3].map((n) => (
                <Card key={n} className="animate-pulse h-48 bg-muted/30" />
              ))}
            </div>
          ) : filteredExams.length === 0 ? (
            <EmptyState
              iconType="calendar"
              title="No examinations scheduled"
              description={
                selectedSubject !== 'all'
                  ? 'No exams found for this specific subject.'
                  : 'Record your prelims, midterms, finals, and mock bar examinations to track preparation countdowns.'
              }
              actionLabel="Add Exam Date"
              onAction={handleOpenCreate}
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {filteredExams.map((exam) => {
                const examTime = new Date(exam.examination_date).getTime();
                const now = new Date().getTime();
                const daysLeft = Math.ceil((examTime - now) / (1000 * 60 * 60 * 24));
                const isPast = daysLeft < 0;

                return (
                  <Card
                    key={exam.id}
                    className="h-full flex flex-col justify-between border-border hover:shadow-md transition-shadow"
                  >
                    <div>
                      <CardHeader className="pb-2">
                        <div className="flex items-center justify-between">
                          <Badge
                            variant={isPast ? 'secondary' : 'default'}
                            className="text-[10px] uppercase font-mono tracking-wider"
                          >
                            {exam.examination_type}
                          </Badge>
                          <span
                            className={`text-xs font-mono font-bold ${
                              isPast
                                ? 'text-muted-foreground'
                                : daysLeft <= 3
                                ? 'text-destructive'
                                : 'text-accent'
                            }`}
                          >
                            {isPast ? 'Completed' : daysLeft === 0 ? 'Today!' : `${daysLeft} Days Left`}
                          </span>
                        </div>

                        <CardTitle className="font-serif text-xl pt-2">
                          {exam.subjects?.subject_name || 'General Examination'}
                        </CardTitle>
                        <CardDescription className="text-xs font-mono">
                          {new Date(exam.examination_date).toLocaleDateString(undefined, {
                            weekday: 'short',
                            month: 'long',
                            day: 'numeric',
                            year: 'numeric',
                          })}
                        </CardDescription>
                      </CardHeader>

                      <CardContent className="space-y-3 text-xs text-muted-foreground">
                        {exam.topics_covered && (
                          <div className="space-y-1">
                            <strong className="text-foreground">Syllabus Scope:</strong>
                            <p className="line-clamp-3 leading-relaxed text-foreground/80">
                              {exam.topics_covered}
                            </p>
                          </div>
                        )}

                        {exam.notes && (
                          <div className="p-2.5 rounded bg-muted/40 border border-border/40 text-[11px] italic">
                            {exam.notes}
                          </div>
                        )}
                      </CardContent>
                    </div>

                    <CardFooter className="border-t border-border/60 pt-3 pb-3 flex items-center justify-between text-xs bg-muted/20">
                      <Badge variant="outline" className="text-[10px] capitalize font-mono">
                        {exam.status}
                      </Badge>

                      <div className="flex items-center gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 text-muted-foreground hover:text-foreground"
                          onClick={() => handleOpenEdit(exam)}
                        >
                          <Edit2 className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 text-muted-foreground hover:text-destructive"
                          onClick={() => setDeleteExamId(exam.id)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </CardFooter>
                  </Card>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* Modal */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="max-w-[calc(100%-2rem)] md:max-w-lg">
          <DialogHeader>
            <DialogTitle className="font-serif text-xl">
              {editingExam ? 'Edit Exam Schedule' : 'Schedule Law School Exam'}
            </DialogTitle>
            <DialogDescription className="text-xs">
              Record date, exam type, and covered topics from your professor's syllabus.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSave} className="space-y-4 py-2">
            <div className="space-y-2">
              <Label>Subject</Label>
              <Select value={subjectId} onValueChange={setSubjectId}>
                <SelectTrigger>
                  <SelectValue placeholder="Choose subject" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">-- General / Mock Bar --</SelectItem>
                  {subjects.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.subject_name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Exam Type</Label>
                <Select value={examType} onValueChange={(val: any) => setExamType(val)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="prelim">Preliminary Exam</SelectItem>
                    <SelectItem value="midterm">Midterm Examination</SelectItem>
                    <SelectItem value="finals">Final Examination</SelectItem>
                    <SelectItem value="quiz">Long Quiz</SelectItem>
                    <SelectItem value="mock_bar">Mock Bar Exam</SelectItem>
                    <SelectItem value="comprehensive">Comprehensive / Revalida</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label htmlFor="examDate">Examination Date *</Label>
                <Input
                  id="examDate"
                  type="date"
                  value={examDate}
                  onChange={(e) => setExamDate(e.target.value)}
                  required
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="topicsCovered">Syllabus Coverage / Topics</Label>
              <Textarea
                id="topicsCovered"
                value={topicsCovered}
                onChange={(e) => setTopicsCovered(e.target.value)}
                placeholder="e.g. Articles 1156 to 1230; landmark cases on quasi-delict and delay..."
                rows={3}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="examNotes">Reminders & Instructions</Label>
              <Input
                id="examNotes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g. 2 Legal pads, black ink only, open codal..."
              />
            </div>

            <DialogFooter className="pt-4 border-t border-border">
              <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? 'Saving...' : editingExam ? 'Update Exam' : 'Schedule Exam'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation */}
      <AlertDialog open={!!deleteExamId} onOpenChange={(open) => !open && setDeleteExamId(null)}>
        <AlertDialogContent className="max-w-[calc(100%-2rem)] md:max-w-lg">
          <AlertDialogHeader>
            <AlertDialogTitle className="font-serif">Delete Exam Schedule?</AlertDialogTitle>
            <AlertDialogDescription className="text-sm">
              Are you sure you want to delete this examination entry?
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
