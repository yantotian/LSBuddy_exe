import { CalendarDays, ChevronLeft, ChevronRight, Clock, Download, Printer } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import type { Examination, ExamType } from '@/types/database';
import { downloadText } from '@/utils/fileExport';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  examinations: Examination[];
  subjectLabel?: string;
  onExamClick?: (exam: Examination) => void;
}

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const DAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const EXAM_TYPE_LABELS: Record<ExamType, string> = {
  prelim: 'Prelim',
  midterm: 'Midterm',
  finals: 'Finals',
  quiz: 'Long Quiz',
  mock_bar: 'Mock Bar',
  comprehensive: 'Comprehensive',
};

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

function parseExamDate(exam: Examination): Date | null {
  const d = new Date(exam.examination_date);
  return Number.isNaN(d.getTime()) ? null : d;
}

function typeLabel(type: ExamType): string {
  return EXAM_TYPE_LABELS[type] || type;
}

function statusLabel(status: string): string {
  return status.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

function startOfToday(): Date {
  const t = new Date();
  return new Date(t.getFullYear(), t.getMonth(), t.getDate());
}

function dateKey(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function icsEscape(s: string): string {
  return String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
}

function htmlEscape(s: string): string {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function icsUtcStamp(date: Date): string {
  return `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}00Z`;
}

function icsDate(date: Date): string {
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`;
}

function buildExamIcs(examinations: Examination[]): string {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//LexStudious//Examination Schedule//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH'];
  const now = new Date();
  for (const exam of examinations) {
    const d = parseExamDate(exam);
    if (!d) continue;
    const nextDay = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
    const subjectName = exam.subjects?.subject_name || 'General Examination';
    const summary = `${typeLabel(exam.examination_type)} — ${subjectName}`;
    const description = [exam.topics_covered, exam.notes, `Status: ${statusLabel(exam.status)}`].filter(Boolean).join(' • ');
    lines.push(
      'BEGIN:VEVENT',
      `UID:${exam.id}@lexstudious`,
      `DTSTAMP:${icsUtcStamp(now)}`,
      `DTSTART;VALUE=DATE:${icsDate(d)}`,
      `DTEND;VALUE=DATE:${icsDate(nextDay)}`,
      `SUMMARY:${icsEscape(summary)}`,
      `DESCRIPTION:${icsEscape(description)}`,
      'END:VEVENT'
    );
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

function buildExamMarkdown(examinations: Examination[]): string {
  const lines: string[] = ['# LexStudious PH — Examination Schedule', '', `Generated ${new Date().toLocaleString()}`, ''];
  const dated = examinations
    .map((e) => ({ exam: e, date: parseExamDate(e) }))
    .filter((x): x is { exam: Examination; date: Date } => !!x.date)
    .sort((a, b) => a.date.getTime() - b.date.getTime());

  let currentMonth = '';
  for (const { exam, date } of dated) {
    const monthLabel = `${MONTHS[date.getMonth()]} ${date.getFullYear()}`;
    if (monthLabel !== currentMonth) {
      currentMonth = monthLabel;
      lines.push('', `## ${monthLabel}`);
    }
    const subjectName = exam.subjects?.subject_name || 'General Examination';
    const courseCode = exam.subjects?.course_code;
    const weekday = DAY_LABELS[(date.getDay() + 6) % 7];
    const meta = [courseCode, `Status: ${statusLabel(exam.status)}`, exam.topics_covered].filter(Boolean).join(' • ');
    lines.push(
      `- **${MONTHS[date.getMonth()].slice(0, 3)} ${date.getDate()} (${weekday})** — ${typeLabel(exam.examination_type)} — ${subjectName}${meta ? ` (${meta})` : ''}`
    );
  }
  if (dated.length === 0) lines.push('', '- No examinations scheduled.');
  return lines.join('\n');
}

export function ExamScheduleDialog({ open, onOpenChange, examinations, subjectLabel, onExamClick }: Props) {
  const now = new Date();
  const [month, setMonth] = useState(now.getMonth());
  const [year, setYear] = useState(now.getFullYear());

  const sorted = useMemo(
    () =>
      [...examinations].sort((a, b) => {
        const da = parseExamDate(a)?.getTime() ?? 0;
        const db = parseExamDate(b)?.getTime() ?? 0;
        return da - db;
      }),
    [examinations]
  );

  const today = startOfToday();
  const upcoming = sorted.filter((e) => {
    const d = parseExamDate(e);
    return d && d.getTime() >= today.getTime();
  });
  const pastCount = examinations.length - upcoming.length;

  // When opened on a month with no exams, jump to the nearest month that has one.
  useEffect(() => {
    if (!open || sorted.length === 0) return;
    const hasInMonth = sorted.some((e) => {
      const d = parseExamDate(e);
      return !!d && d.getMonth() === month && d.getFullYear() === year;
    });
    if (hasInMonth) return;
    const target =
      upcoming.length > 0
        ? parseExamDate(upcoming[0])
        : parseExamDate(sorted[sorted.length - 1]);
    if (target) {
      setMonth(target.getMonth());
      setYear(target.getFullYear());
    }
  }, [open]);

  const examsByDay = useMemo(() => {
    const map = new Map<string, Examination[]>();
    for (const exam of sorted) {
      const d = parseExamDate(exam);
      if (!d) continue;
      const key = dateKey(d);
      const bucket = map.get(key);
      if (bucket) bucket.push(exam);
      else map.set(key, [exam]);
    }
    return map;
  }, [sorted]);

  const firstDay = new Date(year, month, 1);
  const startOffset = firstDay.getDay() === 0 ? 6 : firstDay.getDay() - 1; // Monday start
  const totalDays = new Date(year, month + 1, 0).getDate();
  const prevMonthLast = new Date(year, month, 0).getDate();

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

  const monthExamCount = days.reduce((n, d) => n + (d.inMonth ? d.exams.length : 0), 0);

  const prevMonth = month === 0 ? 11 : month - 1;
  const prevYear = month === 0 ? year - 1 : year;
  const nextMonth = month === 11 ? 0 : month + 1;
  const nextYear = month === 11 ? year + 1 : year;

  const isTodayCell = (d: number, m: number, y: number) =>
    d === today.getDate() && m === today.getMonth() && y === today.getFullYear();

  const title = `Examination Schedule${subjectLabel ? ` • ${subjectLabel}` : ''}`;

  const exportIcs = () => {
    if (sorted.length === 0) {
      toast.error('No examinations to export. Schedule an exam first.');
      return;
    }
    downloadText('lexstudious-exam-schedule.ics', buildExamIcs(sorted), 'text/calendar;charset=utf-8');
    toast.success('Calendar (.ics) downloaded — import it into Google/Apple Calendar.');
  };

  const exportMarkdown = () => {
    downloadText('lexstudious-exam-schedule.md', buildExamMarkdown(sorted), 'text/markdown;charset=utf-8');
    toast.success('Exam schedule (.md) downloaded.');
  };

  const handlePrint = () => {
    const w = window.open('', '_blank', 'width=900,height=700');
    if (!w) {
      window.print();
      return;
    }
    const header = DAY_LABELS.map((l) => `<th>${l}</th>`).join('');
    const rows: string[] = [];
    for (let i = 0; i < days.length; i += 7) {
      const cells = days.slice(i, i + 7).map((cell) => {
        if (!cell.inMonth) return '<td class="out"></td>';
        const items = cell.exams
          .map((e) => {
            const subjectName = htmlEscape(e.subjects?.subject_name || 'General Examination');
            const status = e.status !== 'scheduled' ? ` — ${statusLabel(e.status)}` : '';
            return `<div class="ex"><span class="t">${typeLabel(e.examination_type)}</span> ${subjectName}${status}</div>`;
          })
          .join('');
        const count = cell.exams.length > 0 ? ` <b>(${cell.exams.length})</b>` : '';
        return `<td><div class="dnum">${cell.day}${count}</div>${items}</td>`;
      });
      rows.push(`<tr>${cells.join('')}</tr>`);
    }
    w.document.write(
      `<!DOCTYPE html><html><head><title>${htmlEscape(title)}</title><style>body{font-family:system-ui,sans-serif;margin:24px;color:#111}h1{font-size:20px;margin:0 0 4px}h2{font-size:15px;margin:0 0 12px;color:#444}table{border-collapse:collapse;width:100%}th{background:#f3f3f3;font-size:11px;text-transform:uppercase;letter-spacing:.05em;padding:6px;border:1px solid #ddd}td{border:1px solid #ddd;vertical-align:top;height:70px;padding:4px 6px;font-size:11px}td.out{background:#fafafa}.dnum{font-weight:700;font-size:12px;margin-bottom:3px}.ex{border-left:2px solid #8B1E1E;padding:2px 5px;margin-bottom:3px;background:#fafafa;border-radius:3px}.t{font-family:monospace;font-weight:600;font-size:10px}</style></head><body><h1>${htmlEscape(title)}</h1><h2>${MONTHS[month]} ${year} — ${monthExamCount} examination${monthExamCount === 1 ? '' : 's'}</h2><table><thead><tr>${header}</tr></thead><tbody>${rows.join('')}</tbody></table></body></html>`
    );
    w.document.close();
    w.focus();
    setTimeout(() => {
      w.print();
      w.close();
    }, 250);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[calc(100%-2rem)] md:max-w-5xl max-h-[92vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="font-serif text-xl flex items-center gap-2">
            <CalendarDays className="h-5 w-5 text-accent" /> {title}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {examinations.length} examination{examinations.length !== 1 ? 's' : ''} • {upcoming.length} upcoming •{' '}
            {pastCount} past. Built from your examination entries — the subject filter on this page applies here.
          </DialogDescription>
        </DialogHeader>

        <div>
          <div className="flex items-center justify-between pb-1">
            <div>
              <div className="text-base font-serif font-bold text-foreground">
                {MONTHS[month]} {year}
              </div>
              <div className="text-[11px] text-muted-foreground">
                {monthExamCount} examination{monthExamCount === 1 ? '' : 's'} this month
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setMonth(prevMonth);
                  setYear(prevYear);
                }}
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setMonth(nextMonth);
                  setYear(nextYear);
                }}
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>

          <div className="rounded-xl border border-border bg-card">
            <div className="grid grid-cols-7 border-b border-border">
              {DAY_LABELS.map((dayLabel) => (
                <div key={dayLabel} className="px-2 py-2 text-[10px] font-semibold text-muted-foreground uppercase tracking-wider text-center">
                  {dayLabel}
                </div>
              ))}
            </div>
            <div className="grid grid-cols-7 gap-0 p-1 min-h-[420px]">
              {days.map((day, i) => {
                const ex = day.exams;
                const todayFlag = day.inMonth && isTodayCell(day.day, month, year);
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
                      <div className="space-y-1 w-full">
                        {ex.slice(0, 3).map((e) => {
                          const subjectName = e.subjects?.subject_name || 'General Examination';
                          const color = e.subjects?.color_tag || '#8B1E1E';
                          const isPast = (parseExamDate(e)?.getTime() ?? 0) < today.getTime();
                          return (
                            <button
                              key={e.id}
                              type="button"
                              onClick={() => onExamClick?.(e)}
                              className={`w-full text-left rounded-lg border-l px-1.5 py-1 transition-opacity hover:opacity-80 ${isPast ? 'opacity-60' : ''}`}
                              style={{ borderLeftColor: color, background: `${color}14` }}
                            >
                              <div className="font-mono font-semibold text-[9px] uppercase tracking-wide">{typeLabel(e.examination_type)}</div>
                              <div className="text-[9px] truncate text-foreground/80 leading-tight">{subjectName}</div>
                              {e.status !== 'scheduled' && (
                                <div
                                  className={`text-[8.5px] font-semibold ${e.status === 'cancelled' ? 'text-destructive' : e.status === 'completed' ? 'text-muted-foreground' : 'text-accent'}`}
                                >
                                  {statusLabel(e.status)}
                                </div>
                              )}
                            </button>
                          );
                        })}
                        {ex.length > 3 && (
                          <div className="text-[9px] text-muted-foreground italic ml-1">+{ex.length - 3} more</div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {upcoming.length > 0 && (
            <div className="mt-3 rounded-xl border border-border bg-muted/40 px-3 py-2.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                <Clock className="h-4 w-4" /> Upcoming examinations ({upcoming.length})
              </div>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {upcoming.slice(0, 8).map((e) => {
                  const d = parseExamDate(e)!;
                  const subjectName = e.subjects?.subject_name || 'General Examination';
                  return (
                    <span key={e.id} className="rounded-full border border-border bg-card px-2.5 py-1 text-[11px]">
                      {MONTHS[d.getMonth()].slice(0, 3)} {d.getDate()} • {typeLabel(e.examination_type)} • {subjectName}
                    </span>
                  );
                })}
                {upcoming.length > 8 && (
                  <span className="rounded-full border border-border bg-card px-2.5 py-1 text-[11px] text-muted-foreground">
                    +{upcoming.length - 8} more
                  </span>
                )}
              </div>
            </div>
          )}
        </div>

        <DialogFooter className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-border">
          <Button variant="outline" onClick={handlePrint} className="w-full sm:w-auto">
            <Printer className="h-4 w-4 mr-1.5" /> Print / Save PDF
          </Button>
          <Button variant="outline" onClick={exportMarkdown} className="w-full sm:w-auto">
            <Download className="h-4 w-4 mr-1.5" /> Download .md
          </Button>
          <Button onClick={exportIcs} className="w-full sm:w-auto">
            <Download className="h-4 w-4 mr-1.5" /> Download .ics Calendar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
