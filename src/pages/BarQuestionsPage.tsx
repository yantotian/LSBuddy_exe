import { useState, useEffect } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { fetchSubjects, supabase } from '@/db/client';
import type { BarQuestion, BarQuestionType, BarDifficulty, Subject } from '@/types/database';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { EmptyState } from '@/components/common/EmptyState';
import { toast } from 'sonner';
import { Plus, Search, Trash2, Edit2, HelpCircle, ChevronDown, ChevronUp } from 'lucide-react';

const TYPE_LABELS: Record<BarQuestionType, string> = {
  essay: 'Essay',
  multiple_choice: 'MC',
  problem: 'Problem',
  recall: 'Recall',
};

const DIFFICULTY_LABELS: Record<BarDifficulty, string> = {
  easy: 'Easy',
  medium: 'Medium',
  hard: 'Hard',
};

export default function BarQuestionsPage() {
  const { user } = useAuth();

  const [questions, setQuestions] = useState<BarQuestion[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [loading, setLoading] = useState(true);

  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');
  const [subjectFilter, setSubjectFilter] = useState('all');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<BarQuestion | null>(null);
  const [questionText, setQuestionText] = useState('');
  const [preferredAnswer, setPreferredAnswer] = useState('');
  const [questionType, setQuestionType] = useState<BarQuestionType>('essay');
  const [difficulty, setDifficulty] = useState<BarDifficulty>('medium');
  const [subjectId, setSubjectId] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const [deleteId, setDeleteId] = useState<string | null>(null);

  const fetchData = async () => {
    if (!user) return;
    setLoading(true);
    try {
      const [{ data: sData }, { data: qData, error }] = await Promise.all([
        fetchSubjects(user.id),
        supabase
          .from('bar_questions')
          .select('*, subjects(subject_name, course_code, color_tag)')
          .eq('user_id', user.id)
          .order('updated_at', { ascending: false }),
      ]);

      if (error) throw error;
      setSubjects(sData || []);
      setQuestions(qData || []);
    } catch (err: any) {
      toast.error('Failed to load bar questions: ' + err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [user]);

  const handleOpenCreate = () => {
    setEditing(null);
    setQuestionText('');
    setPreferredAnswer('');
    setQuestionType('essay');
    setDifficulty('medium');
    setSubjectId('');
    setNotes('');
    setModalOpen(true);
  };

  const handleOpenEdit = (q: BarQuestion) => {
    setEditing(q);
    setQuestionText(q.question_text);
    setPreferredAnswer(q.preferred_answer);
    setQuestionType(q.question_type || 'essay');
    setDifficulty(q.difficulty || 'medium');
    setSubjectId(q.subject_id || '');
    setNotes(q.notes || '');
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!questionText.trim()) {
      toast.error('Question text is required');
      return;
    }
    if (!preferredAnswer.trim()) {
      toast.error('Preferred answer is required');
      return;
    }
    if (!user) return;

    setSaving(true);
    try {
      const payload = {
        question_text: questionText.trim(),
        preferred_answer: preferredAnswer.trim(),
        question_type: questionType,
        difficulty,
        subject_id: subjectId === 'none' ? null : subjectId || null,
        notes: notes.trim() || null,
      };

      if (editing) {
        const { error } = await supabase
          .from('bar_questions')
          .update({ ...payload, updated_at: new Date().toISOString() })
          .eq('id', editing.id);
        if (error) throw error;
        toast.success('Bar question updated');
      } else {
        const { error } = await supabase.from('bar_questions').insert({
          user_id: user.id,
          ...payload,
        });
        if (error) throw error;
        toast.success('Bar question saved');
      }

      setModalOpen(false);
      await fetchData();
    } catch (err: any) {
      toast.error('Error saving bar question: ' + err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteId) return;
    try {
      const { error } = await supabase.from('bar_questions').delete().eq('id', deleteId);
      if (error) throw error;
      toast.success('Bar question deleted');
      setDeleteId(null);
      setQuestions((prev) => prev.filter((q) => q.id !== deleteId));
    } catch (err: any) {
      toast.error('Failed to delete bar question: ' + err.message);
    }
  };

  const filtered = questions.filter((q) => {
    const search = searchQuery.toLowerCase();
    const matchesSearch =
      q.question_text.toLowerCase().includes(search) ||
      q.preferred_answer.toLowerCase().includes(search) ||
      (q.notes && q.notes.toLowerCase().includes(search));
    const matchesType = typeFilter === 'all' || q.question_type === typeFilter;
    const matchesSubject = subjectFilter === 'all' || q.subject_id === subjectFilter;
    return matchesSearch && matchesType && matchesSubject;
  });

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border pb-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-serif font-bold tracking-tight text-foreground">
            Bar Questions
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Enter bar exam questions and your preferred model answers for review.
          </p>
        </div>
        <Button onClick={handleOpenCreate}>
          <Plus className="h-4 w-4 mr-1.5" />
          Add Question
        </Button>
      </div>

      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search questions, answers, notes..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-9"
          />
        </div>

        <Select value={typeFilter} onValueChange={setTypeFilter}>
          <SelectTrigger className="w-full sm:w-44">
            <SelectValue placeholder="All Types" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Types</SelectItem>
            <SelectItem value="essay">Essay</SelectItem>
            <SelectItem value="multiple_choice">Multiple Choice</SelectItem>
            <SelectItem value="problem">Problem</SelectItem>
            <SelectItem value="recall">Recall</SelectItem>
          </SelectContent>
        </Select>

        <Select value={subjectFilter} onValueChange={setSubjectFilter}>
          <SelectTrigger className="w-full sm:w-52">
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

      {loading ? (
        <div className="grid grid-cols-1 gap-4">
          {[1, 2, 3].map((n) => (
            <Card key={n} className="animate-pulse h-28 bg-muted/30" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState
          iconType="citations"
          title="No bar questions yet"
          description={
            searchQuery || typeFilter !== 'all' || subjectFilter !== 'all'
              ? 'No questions matched your search or filters.'
              : 'Record bar questions with your preferred answers to build a personal review bank.'
          }
          actionLabel="Add Bar Question"
          onAction={handleOpenCreate}
        />
      ) : (
        <div className="space-y-3">
          {filtered.map((q) => {
            const isExpanded = expandedId === q.id;
            return (
              <Card key={q.id} className="border-border hover:shadow-xs transition-shadow">
                <CardHeader className="pb-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-1 flex-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant="outline" className="text-[10px] font-mono">
                          {TYPE_LABELS[q.question_type] || q.question_type}
                        </Badge>
                        <Badge
                          variant="secondary"
                          className={`text-[10px] ${
                            q.difficulty === 'hard'
                              ? 'bg-destructive/15 text-destructive'
                              : q.difficulty === 'easy'
                                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                                : ''
                          }`}
                        >
                          {DIFFICULTY_LABELS[q.difficulty] || q.difficulty}
                        </Badge>
                        {q.subjects && (
                          <span className="text-[11px] font-mono text-muted-foreground">
                            {q.subjects.course_code || q.subjects.subject_name}
                          </span>
                        )}
                      </div>
                      <CardTitle className="font-serif text-base leading-snug pt-1">
                        {q.question_text}
                      </CardTitle>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 text-muted-foreground hover:text-foreground"
                        onClick={() => setExpandedId(isExpanded ? null : q.id)}
                        aria-label={isExpanded ? 'Collapse answer' : 'Expand answer'}
                      >
                        {isExpanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 text-muted-foreground hover:text-foreground"
                        onClick={() => handleOpenEdit(q)}
                      >
                        <Edit2 className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 text-muted-foreground hover:text-destructive"
                        onClick={() => setDeleteId(q.id)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="pb-3 space-y-2">
                  <div className="rounded-md bg-muted/40 border border-border/60 p-3">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground mb-1">
                      Preferred answer
                    </p>
                    <p className="text-sm leading-relaxed text-foreground/90 whitespace-pre-wrap">
                      {q.preferred_answer}
                    </p>
                  </div>
                  {isExpanded && q.notes && (
                    <div className="text-xs text-muted-foreground leading-relaxed whitespace-pre-wrap">
                      <span className="font-semibold uppercase tracking-wide">Notes: </span>
                      {q.notes}
                    </div>
                  )}
                  {!isExpanded && q.notes && (
                    <button
                      type="button"
                      className="text-[11px] text-accent hover:underline inline-flex items-center gap-1"
                      onClick={() => setExpandedId(q.id)}
                    >
                      <HelpCircle className="h-3 w-3" /> Show notes
                    </button>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="max-w-[calc(100%-2rem)] md:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="font-serif text-xl">
              {editing ? 'Edit Bar Question' : 'Add Bar Question'}
            </DialogTitle>
            <DialogDescription className="text-xs">
              Enter the bar question and the answer you prefer to give during review.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSave} className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="questionText">Question *</Label>
              <Textarea
                id="questionText"
                value={questionText}
                onChange={(e) => setQuestionText(e.target.value)}
                placeholder="e.g. Define double jeopardy and state its exceptions under the 1987 Constitution."
                rows={4}
                required
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="preferredAnswer">Preferred Answer *</Label>
              <Textarea
                id="preferredAnswer"
                value={preferredAnswer}
                onChange={(e) => setPreferredAnswer(e.target.value)}
                placeholder="Your model answer — outline, elements, doctrines, and authorities you want to recite."
                rows={6}
                required
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="space-y-2">
                <Label>Type</Label>
                <Select value={questionType} onValueChange={(v) => setQuestionType(v as BarQuestionType)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="essay">Essay</SelectItem>
                    <SelectItem value="multiple_choice">Multiple Choice</SelectItem>
                    <SelectItem value="problem">Problem</SelectItem>
                    <SelectItem value="recall">Recall</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label>Difficulty</Label>
                <Select value={difficulty} onValueChange={(v) => setDifficulty(v as BarDifficulty)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="easy">Easy</SelectItem>
                    <SelectItem value="medium">Medium</SelectItem>
                    <SelectItem value="hard">Hard</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label>Subject</Label>
                <Select value={subjectId} onValueChange={setSubjectId}>
                  <SelectTrigger>
                    <SelectValue placeholder="Choose subject" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">-- General --</SelectItem>
                    {subjects.map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        {s.subject_name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="bqNotes">Notes (optional)</Label>
              <Textarea
                id="bqNotes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Traps, mnemonics, or follow-up points..."
                rows={2}
              />
            </div>

            <DialogFooter className="pt-4 border-t border-border">
              <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? 'Saving...' : editing ? 'Update Question' : 'Save Question'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deleteId} onOpenChange={(open) => !open && setDeleteId(null)}>
        <AlertDialogContent className="max-w-[calc(100%-2rem)] md:max-w-lg">
          <AlertDialogHeader>
            <AlertDialogTitle className="font-serif">Delete Bar Question?</AlertDialogTitle>
            <AlertDialogDescription className="text-sm">
              This will permanently remove the question and your preferred answer.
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
