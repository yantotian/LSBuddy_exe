import { useMemo } from 'react';
import type { Examination } from '@/types/database';
import { ArrowLeft, ArrowRight, Clock } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface ExamCalendarProps {
  examinations: Examination[];
  month: number; // 0-11
  year: number;
  onMonthChange: (month: number, year: number) => void;
  onExamClick?: (exam: Examination) => void;
}

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

export function ExamCalendar({ examinations, month, year, onMonthChange, onExamClick }: ExamCalendarProps) {
  const firstDay = new Date(year, month, 1);
  const lastDay = new Date(year, month + 1, 0);
  const startOffset = firstDay.getDay() === 0 ? 6 : firstDay.getDay() - 1; // Monday start
  const totalDays = lastDay.getDate();
  const prevMonthLast = new Date(year, month, 0).getDate();

  const examsByDay = useMemo(() => {
    const map = new Map<string, Examination[]>();
    for (const exam of examinations) {
      const d = new Date(exam.examination_date);
      if (Number.isNaN(d.getTime())) continue;
      const key = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
      (map.get(key) || []).push(exam);
      map.set(key, (map.get(key) || []));
    }
    return map;
  }, [examinations]);

  const prevMonth = month === 0 ? 11 : month - 1;
  const prevYear = month === 0 ? year - 1 : year;
  const nextMonth = month === 11 ? 0 : month + 1;
  const nextYear = month === 11 ? year + 1 : year;

  const days: Array<{ day: number; inMonth: boolean; date: string; exams: Examination[] }> = [];
  for (let i = 0; i < startOffset; i++) {
    days.push({ day: prevMonthLast - startOffset + i + 1, inMonth: false, date: '', exams: [] });
  }
  for (let d = 1; d <= totalDays; d++) {
    const date = `${year}-${pad(month + 1)}-${pad(d)}`;
    days.push({ day: d, inMonth: true, date, exams: examsByDay.get(date) || [] });
  }
  let filler = 1;
  while (days.length % 7 !== 0) {
    days.push({ day: filler++, inMonth: false, date: '', exams: [] });
  }

  const today = new Date();
  const isToday = (d: number, m: number, y: number) =>
    d === today.getDate() && m === today.getMonth() && y === today.getFullYear();

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-serif font-bold text-foreground">
            {MONTHS[month]} {year}
          </h2>
          <p className="text-xs text-muted-foreground">
            {examinations.length} scheduled examination{examinations.length !== 1 ? 's' : ''}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => onMonthChange(prevMonth, prevYear)} disabled={false}>
            <ArrowLeft className="h-3.5 w-3.5" />
          </Button>
          <Button variant="outline" size="sm" onClick={() => onMonthChange(nextMonth, nextYear)}>
            <ArrowRight className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      <div className="rounded-xl border border-border bg-card">
        <div className="grid grid-cols-7 border-b border-border">
          {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((dayLabel) => (
            <div key={dayLabel} className="px-2 py-2 text-[10px] font-semibold text-muted-foreground uppercase tracking-wider text-center">
              {dayLabel}
            </div>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-0 p-1 min-h-[420px]">
          {days.map((day, i) => {
            const ex = day.exams;
            const todayFlag = isToday(day.day, month, year);
            const hasExams = ex.length > 0;
            return (
              <div
                key={i}
                className={`border border-border/40 p-1.5 text-xs min-h-[64px] ${todayFlag ? 'bg-accent/20 ring-1 ring-accent' : ''} ${!day.inMonth ? 'text-muted-foreground bg-muted/20' : ''} flex flex-col justify-start items-start`}
              >
                {day.inMonth && (
                  <div className="flex items-center justify-between w-full mb-1">
                    <span className={`font-semibold ${todayFlag ? 'text-accent font-bold' : 'text-foreground'}`}>{day.day}</span>
                    {hasExams && (
                      <span className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-accent text-accent-foreground">
                        {ex.length}
                      </span>
                    )}
                  </div>
                )}
                {hasExams && day.inMonth && (
                  <div className="space-y-0.5 w-full">
                    {ex.slice(0, 3).map((e) => {
                      const subjectName = e.subjects?.subject_name || 'General';
                      return (
                        <button
                          key={e.id}
                          type="button"
                          onClick={() => onExamClick?.(e)}
                          className="w-full text-left truncate px-1.5 py-0.5 rounded hover:bg-accent/40 transition-colors text-[9px]"
                        >
                          <div className="flex items-center gap-1">
                            <Clock className="h-3 w-3 fill-current shrink-0" />
                            <span className="font-mono text-[9px]">{e.examination_type}</span>
                          </div>
                          <div className="text-[8.5px] truncate text-foreground/80">{subjectName}</div>
                        </button>
                      );
                    })}
                    {ex.length > 3 && (
                      <div className="text-[8.5px] text-muted-foreground italic ml-1">
                        +{ex.length - 3} more
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
