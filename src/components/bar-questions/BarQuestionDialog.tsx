import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/db/client';
import type { BarDifficulty, BarQuestion, BarQuestionType, Subject } from '@/types/database';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editing: BarQuestion | null;
  subjects: Subject[];
  defaultSubjectId?: string | null;
  onSaved?: () => void | Promise<void>;
}

export function BarQuestionDialog({
  open,
  onOpenChange,
  editing,
  subjects,
  defaultSubjectId,
  onSaved,
}: Props) {
  const { user } = useAuth();

  const [questionText, setQuestionText] = useState('');
  const [preferredAnswer, setPreferredAnswer] = useState('');
  const [questionType, setQuestionType] = useState<BarQuestionType>('essay');
  const [difficulty, setDifficulty] = useState<BarDifficulty>('medium');
  const [subjectId, setSubjectId] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setQuestionText(editing?.question_text ?? '');
    setPreferredAnswer(editing?.preferred_answer ?? '');
    setQuestionType(editing?.question_type ?? 'essay');
    setDifficulty(editing?.difficulty ?? 'medium');
    setSubjectId(editing?.subject_id ?? defaultSubjectId ?? '');
    setNotes(editing?.notes ?? '');
  }, [open, editing, defaultSubjectId]);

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

      onOpenChange(false);
      await onSaved?.();
    } catch (err: any) {
      toast.error('Error saving bar question: ' + err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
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
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? 'Saving...' : editing ? 'Update Question' : 'Save Question'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

interface DeleteProps {
  question: BarQuestion | null;
  onOpenChange: (open: boolean) => void;
  onDeleted?: (id: string) => void;
}

export function DeleteBarQuestionDialog({ question, onOpenChange, onDeleted }: DeleteProps) {
  const handleDelete = async () => {
    if (!question) return;
    try {
      const { error } = await supabase.from('bar_questions').delete().eq('id', question.id);
      if (error) throw error;
      toast.success('Bar question deleted');
      onDeleted?.(question.id);
    } catch (err: any) {
      toast.error('Failed to delete bar question: ' + err.message);
    }
  };

  return (
    <AlertDialog open={!!question} onOpenChange={onOpenChange}>
      <AlertDialogContent className="max-w-[calc(100%-2rem)] md:max-w-lg">
        <AlertDialogHeader>
          <AlertDialogTitle className="font-serif">Delete Bar Question?</AlertDialogTitle>
          <AlertDialogDescription className="text-sm">
            This will permanently remove the question and your preferred answer.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            onClick={handleDelete}
            className="bg-destructive text-destructive-foreground"
          >
            Delete
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
