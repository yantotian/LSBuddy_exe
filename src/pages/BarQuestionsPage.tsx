import { Plus, Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { BarQuestionCard } from '@/components/bar-questions/BarQuestionCard';
import {
  BarQuestionDialog,
  DeleteBarQuestionDialog,
} from '@/components/bar-questions/BarQuestionDialog';
import { EmptyState } from '@/components/common/EmptyState';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useAuth } from '@/contexts/AuthContext';
import { fetchSubjects, supabase } from '@/db/client';
import type { BarQuestion, Subject } from '@/types/database';

export default function BarQuestionsPage() {
  const { user } = useAuth();
  const [searchParams] = useSearchParams();

  const [questions, setQuestions] = useState<BarQuestion[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [loading, setLoading] = useState(true);

  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');
  const [subjectFilter, setSubjectFilter] = useState(searchParams.get('subject_id') || 'all');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<BarQuestion | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<BarQuestion | null>(null);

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
    setModalOpen(true);
  };

  const handleOpenEdit = (q: BarQuestion) => {
    setEditing(q);
    setModalOpen(true);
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
          {filtered.map((q) => (
            <BarQuestionCard
              key={q.id}
              question={q}
              expanded={expandedId === q.id}
              onToggleExpand={() => setExpandedId(expandedId === q.id ? null : q.id)}
              onEdit={() => handleOpenEdit(q)}
              onDelete={() => setDeleteTarget(q)}
            />
          ))}
        </div>
      )}

      <BarQuestionDialog
        open={modalOpen}
        onOpenChange={setModalOpen}
        editing={editing}
        subjects={subjects}
        onSaved={fetchData}
      />

      <DeleteBarQuestionDialog
        question={deleteTarget}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        onDeleted={(id) => setQuestions((prev) => prev.filter((q) => q.id !== id))}
      />
    </div>
  );
}
