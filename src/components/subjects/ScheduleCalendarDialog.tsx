import { useRef } from 'react';
import { WEEK_DAYS, subjectsByDay, formatTime, buildIcs, buildScheduleMarkdown, downloadText, unscheduledSubjects, scheduleConflicts } from '@/utils/schedule';
import type { Subject } from '@/types/database';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { CalendarDays, Download, Printer, AlertTriangle, Clock } from 'lucide-react';
import { toast } from 'sonner';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  subjects: Subject[];
  academicYear: string;
  semester: string;
}

export function ScheduleCalendarDialog({ open, onOpenChange, subjects, academicYear, semester }: Props) {
  const printRef = useRef<HTMLDivElement>(null);
  const byDay = subjectsByDay(subjects);
  const unscheduled = unscheduledSubjects(subjects);
  const conflicts = scheduleConflicts(subjects);
  const totalMeetings = WEEK_DAYS.reduce((n, d) => n + byDay[d].length, 0);
  const conflictKeys = new Set<string>();
  for (const c of conflicts) {
    conflictKeys.add(`${c.a.id}|${c.day}|${c.aEntry.start}|${c.aEntry.end}`);
    conflictKeys.add(`${c.b.id}|${c.day}|${c.bEntry.start}|${c.bEntry.end}`);
  }
  const title = `Class Schedule${academicYear && academicYear !== 'all' ? ` • S.Y. ${academicYear}` : ''}${semester && semester !== 'all' ? ` • ${semester}` : ''}`;

  const exportIcs = () => {
    const ics = buildIcs(subjects);
    if (!ics.includes('BEGIN:VEVENT')) {
      toast.error('No scheduled classes to export. Add Day and Time to your subjects first.');
      return;
    }
    downloadText('lexstudious-schedule.ics', ics, 'text/calendar;charset=utf-8');
    toast.success('Calendar (.ics) downloaded — import it into Google/Apple Calendar.');
  };

  const exportMarkdown = () => {
    downloadText('lexstudious-schedule.md', buildScheduleMarkdown(subjects), 'text/markdown;charset=utf-8');
    toast.success('Schedule (.md) downloaded.');
  };

  const handlePrint = () => {
    const node = printRef.current;
    if (!node) { window.print(); return; }
    const w = window.open('', '_blank', 'width=900,height=700');
    if (!w) { window.print(); return; }
    w.document.write(`<!DOCTYPE html><html><head><title>${title}</title><style>body{font-family:system-ui,sans-serif;margin:24px;color:#111}h1{font-size:20px;margin:0 0 8px}.grid{display:grid;grid-template-columns:repeat(4,1fr);gap:12px}.day{border:1px solid #ddd;border-radius:8px;overflow:hidden}.day h3{margin:0;padding:8px 10px;background:#f3f3f3;font-size:13px}.slot{border-left:1px solid #8B1E1E;padding:6px 8px;margin:6px;background:#fafafa;border-radius:4px;font-size:12px}.time{font-family:monospace;font-weight:600;font-size:11px}.name{font-weight:600;margin-top:2px}.meta{color:#666;font-size:11px}ul{padding-left:18px;font-size:12px}</style></head><body><h1>${title}</h1>${node.innerHTML}</body></html>`);
    w.document.close();
    w.focus();
    setTimeout(() => { w.print(); w.close(); }, 250);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[calc(100%-2rem)] md:max-w-5xl max-h-[92vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="font-serif text-xl flex items-center gap-2">
            <CalendarDays className="h-5 w-5 text-accent" /> {title}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {subjects.length} subjects • {totalMeetings} meetings/week{unscheduled.length > 0 ? ` • ${unscheduled.length} unscheduled` : ''}. Built from each subject&apos;s Day &amp; Time entries — search text does not affect this view or its exports.
          </DialogDescription>
        </DialogHeader>

        <div ref={printRef}>
        {conflicts.length > 0 && (
          <div className="rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2.5 text-xs space-y-1">
            <div className="flex items-center gap-1.5 font-semibold text-destructive"><AlertTriangle className="h-4 w-4" /> {conflicts.length} time {conflicts.length === 1 ? 'conflict' : 'conflicts'} — classes overlap</div>
            {conflicts.slice(0, 3).map((c, i) => (
              <div key={i} className="text-muted-foreground">
                {c.day}: <strong className="text-foreground">{c.a.subject_name}</strong> ({formatTime(c.aEntry.start)}–{formatTime(c.aEntry.end)}) overlaps <strong className="text-foreground">{c.b.subject_name}</strong> ({formatTime(c.bEntry.start)}–{formatTime(c.bEntry.end)})
              </div>
            ))}
            {conflicts.length > 3 && <div className="text-muted-foreground">+ {conflicts.length - 3} more — edit a subject&apos;s Day &amp; Time to fix.</div>}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 py-2">
          {WEEK_DAYS.map((day) => (
            <div key={day} className="rounded-xl border border-border bg-card overflow-hidden">
              <div className="px-3 py-2 bg-muted/60 border-b border-border">
                <div className="font-serif font-bold text-sm">{day}</div>
                <div className="text-[11px] text-muted-foreground">{byDay[day].length} {byDay[day].length === 1 ? 'class' : 'classes'}</div>
              </div>
              <div className="p-2 space-y-2 min-h-[96px]">
                {byDay[day].length === 0 ? (
                  <p className="text-xs text-muted-foreground">No classes</p>
                ) : (
                  byDay[day].map(({ subject, entry }) => {
                    const conflict = conflictKeys.has(`${subject.id}|${day}|${entry.start}|${entry.end}`);
                    return (
                      <div
                        key={`${subject.id}-${day}-${entry.start}-${entry.end}`}
                        className="rounded-lg border-l px-2.5 py-2 text-xs"
                        style={{ borderLeftColor: conflict ? '#dc2626' : subject.color_tag || '#8B1E1E', background: `${subject.color_tag || '#8B1E1E'}14` }}
                      >
                        <div className="font-mono font-semibold text-[11px]">
                          {formatTime(entry.start)} – {formatTime(entry.end)}
                          {conflict && <span className="ml-1 text-destructive">⚠ overlap</span>}
                        </div>
                        <div className="font-medium leading-tight mt-0.5">{subject.subject_name}</div>
                        {subject.course_code && <div className="text-[11px] text-muted-foreground">{subject.course_code}</div>}
                        {subject.professor_name && <div className="text-[11px] text-muted-foreground truncate">Prof. {subject.professor_name}</div>}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          ))}
        </div>

        {unscheduled.length > 0 && (
          <div className="rounded-xl border border-border bg-muted/40 px-3 py-2.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground"><Clock className="h-4 w-4" /> Not yet scheduled ({unscheduled.length})</div>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {unscheduled.map((s) => (
                <span key={s.id} className="rounded-full border border-border bg-card px-2.5 py-1 text-[11px]">
                  {s.subject_name}{s.course_code ? ` (${s.course_code})` : ''}
                </span>
              ))}
            </div>
            <p className="mt-1.5 text-[11px] text-muted-foreground">Add Day &amp; Time in Edit Subject so they appear on the calendar.</p>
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
