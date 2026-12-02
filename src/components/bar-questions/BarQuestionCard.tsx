import { ChevronDown, ChevronUp, Edit2, HelpCircle, Trash2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import type { BarDifficulty, BarQuestion, BarQuestionType } from '@/types/database';

export const TYPE_LABELS: Record<BarQuestionType, string> = {
  essay: 'Essay',
  multiple_choice: 'MC',
  problem: 'Problem',
  recall: 'Recall',
};

export const DIFFICULTY_LABELS: Record<BarDifficulty, string> = {
  easy: 'Easy',
  medium: 'Medium',
  hard: 'Hard',
};

interface Props {
  question: BarQuestion;
  expanded: boolean;
  onToggleExpand: () => void;
  onEdit: () => void;
  onDelete: () => void;
  showSubject?: boolean;
}

export function BarQuestionCard({
  question,
  expanded,
  onToggleExpand,
  onEdit,
  onDelete,
  showSubject = true,
}: Props) {
  return (
    <Card className="border-border hover:shadow-xs transition-shadow">
      <CardHeader className="pb-2">
        <div className="flex items-start justify-between gap-2">
          <div className="space-y-1 flex-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline" className="text-[10px] font-mono">
                {TYPE_LABELS[question.question_type] || question.question_type}
              </Badge>
              <Badge
                variant="secondary"
                className={`text-[10px] ${
                  question.difficulty === 'hard'
                    ? 'bg-destructive/15 text-destructive'
                    : question.difficulty === 'easy'
                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                      : ''
                }`}
              >
                {DIFFICULTY_LABELS[question.difficulty] || question.difficulty}
              </Badge>
              {showSubject && question.subjects && (
                <span className="text-[11px] font-mono text-muted-foreground">
                  {question.subjects.course_code || question.subjects.subject_name}
                </span>
              )}
            </div>
            <CardTitle className="font-serif text-base leading-snug pt-1">
              {question.question_text}
            </CardTitle>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7 text-muted-foreground hover:text-foreground"
              onClick={onToggleExpand}
              aria-label={expanded ? 'Collapse answer' : 'Expand answer'}
            >
              {expanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7 text-muted-foreground hover:text-foreground"
              onClick={onEdit}
              aria-label="Edit question"
            >
              <Edit2 className="h-3.5 w-3.5" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7 text-muted-foreground hover:text-destructive"
              onClick={onDelete}
              aria-label="Delete question"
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
            {question.preferred_answer}
          </p>
        </div>
        {expanded && question.notes && (
          <div className="text-xs text-muted-foreground leading-relaxed whitespace-pre-wrap">
            <span className="font-semibold uppercase tracking-wide">Notes: </span>
            {question.notes}
          </div>
        )}
        {!expanded && question.notes && (
          <button
            type="button"
            className="text-[11px] text-accent hover:underline inline-flex items-center gap-1"
            onClick={onToggleExpand}
          >
            <HelpCircle className="h-3 w-3" /> Show notes
          </button>
        )}
      </CardContent>
    </Card>
  );
}
