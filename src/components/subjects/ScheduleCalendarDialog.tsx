import { AlertTriangle, CalendarDays, ChevronLeft, ChevronRight, Clock, Download, Printer } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import type { Subject, SubjectSchedule, WeekDay } from '@/types/database';
import { buildIcs, buildScheduleMarkdown, downloadText, formatTime, scheduleConflicts, subjectsByDay, unscheduledSubjects, WEEK_DAYS } from '@/utils/schedule';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  subjects: Subject[];
  academicYear: string;
  semester: string;
}

type DayItem = { subject: Subject; entry: SubjectSchedule };

function toMinutes(hhmm: string): number {
  const [h, m] = (hhmm || '').split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return Number.NaN;
  return h * 60 + m;
}

function durationLabel(start: string, end: string): string {
  const mins = toMinutes(end) - toMinutes(start);
  if (!Number.isFinite(mins) || mins <= 0) return '';
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h && m) return `${h}h ${m}m`;
  if (h) return `${h}h`;
  return `${m}m`;
}

function untilLabel(minutes: number): string {
  if (minutes < 1) return 'any moment now';
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}

function addDays(d: Date, n: number): Date {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}

function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function htmlEscape(s: string): string {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function ScheduleCalendarDialog({ open, onOpenChange, subjects, academicYear, semester }: Props) {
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

  // Week navigation + live clock (re-renders every 30s while open so the
  // "happening now / next class" countdown stays fresh).
  const [weekOffset, setWeekOffset] = useState(0);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!open) return;
    setWeekOffset(0);
    const id = window.setInterval(() => setTick((t) => t + 1), 30000);
    return () => window.clearInterval(id);
  }, [open]);
  const now = useMemo(() => new Date(), [tick]);

  const today = startOfDay(now);
  const mondayOffset = (today.getDay() + 6) % 7; // Monday-first
  const weekStart = addDays(today, -mondayOffset + weekOffset * 7);
  const weekDates = WEEK_DAYS.map((_, i) => addDays(weekStart, i));
  const weekEnd = weekDates[6];
  const viewingCurrentWeek = weekOffset === 0;

  const sameMonthYear = weekStart.getMonth() === weekEnd.getMonth() && weekStart.getFullYear() === weekEnd.getFullYear();
  const rangeLabel = sameMonthYear
    ? `${weekStart.toLocaleDateString(undefined, { month: 'long', day: 'numeric' })} – ${weekEnd.getDate()}, ${weekEnd.getFullYear()}`
    : `${weekStart.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} – ${weekEnd.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}`;

  // "Happening now / next class" status for today.
  const todayName = WEEK_DAYS[(now.getDay() + 6) % 7] as WeekDay;
  const todays: DayItem[] = byDay[todayName];
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const currentClass = todays.find(({ entry }) => nowMinutes >= toMinutes(entry.start) && nowMinutes < toMinutes(entry.end));
  const nextToday = todays.find(({ entry }) => nowMinutes < toMinutes(entry.start));
  const minsUntilNext = nextToday ? toMinutes(nextToday.entry.start) - nowMinutes : 0;
  let nextOverall: { day: WeekDay; item: DayItem; daysAhead: number } | null = null;
  if (!currentClass && !nextToday) {
    for (let i = 1; i <= 7 && !nextOverall; i++) {
      const d = addDays(today, i);
      const name = WEEK_DAYS[(d.getDay() + 6) % 7] as WeekDay;
      if (byDay[name].length > 0) nextOverall = { day: name, item: byDay[name][0], daysAhead: i };
    }
  }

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
    const w = window.open('', '_blank', 'width=900,height=700');
    if (!w) {
      window.print();
      return;
    }
    const esc = htmlEscape;
    const cols = WEEK_DAYS.map((day, i) => {
      const items =
        byDay[day]
          .map(({ subject, entry }) => {
            const conflict = conflictKeys.has(`${subject.id}|${day}|${entry.start}|${entry.end}`);
            const meta = [subject.course_code, subject.professor_name ? `Prof. ${subject.professor_name}` : null].filter(Boolean).join(' • ');
            const dur = durationLabel(entry.start, entry.end);
            return `<div class="slot${conflict ? ' conflict' : ''}"><div class="time">${formatTime(entry.start)} – ${formatTime(entry.end)}${dur ? ` · ${dur}` : ''}</div><div class="name">${esc(subject.subject_name)}</div>${meta ? `<div class="meta">${esc(meta)}</div>` : ''}${conflict ? '<div class="meta warn">⚠ overlap</div>' : ''}</div>`;
          })
          .join('') || '<div class="none">No classes</div>';
      const dateStr = weekDates[i].toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
      return `<div class="day"><h3>${day} <span class="date">${dateStr}</span></h3>${items}</div>`;
    }).join('');
    const conflictNote = conflicts.length
      ? `<div class="note warn">${conflicts.length} time conflict${conflicts.length === 1 ? '' : 's'}: ${conflicts.map((c) => `${c.day} — ${esc(c.a.subject_name)} / ${esc(c.b.subject_name)}`).join('; ')}</div>`
      : '';
    const unscheduledNote = unscheduled.length
      ? `<div class="note">Not yet scheduled: ${unscheduled.map((s) => esc(s.subject_name)).join(', ')}</div>`
      : '';
    w.document.write(
      `<!DOCTYPE html><html><head><title>${esc(title)}</title><style>body{font-family:system-ui,sans-serif;margin:24px;color:#111}h1{font-size:20px;margin:0 0 4px}h2{font-size:14px;margin:0 0 14px;color:#555;font-weight:500}.grid{display:grid;grid-template-columns:repeat(4,1fr);gap:12px}.day{border:1px solid #ddd;border-radius:8px;overflow:hidden;break-inside:avoid}.day h3{margin:0;padding:8px 10px;background:#f3f3f3;font-size:13px;display:flex;justify-content:space-between}.day h3 .date{color:#666;font-weight:400;font-size:12px}.slot{border-left:2px solid #8B1E1E;padding:6px 8px;margin:6px;background:#fafafa;border-radius:4px;font-size:12px}.slot.conflict{border-left-color:#dc2626}.time{font-family:monospace;font-weight:600;font-size:11px}.name{font-weight:600;margin-top:2px}.meta{color:#666;font-size:11px}.meta.warn{color:#dc2626;font-weight:600}.none{color:#999;font-size:11px;padding:8px 10px}.note{margin-top:12px;font-size:12px;color:#444;background:#f7f7f7;border:1px solid #eee;border-radius:6px;padding:8px 10px}.note.warn{color:#b91c1c;background:#fef2f2;border-color:#fecaca}@media print{.grid{grid-template-columns:repeat(4,1fr)}}</style></head><body><h1>${esc(title)}</h1><h2>${esc(rangeLabel)} · recurring weekly schedule · ${totalMeetings} meetings/week</h2><div class="grid">${cols}</div>${conflictNote}${unscheduledNote}</body></html>`
    );
    w.document.close();
    w.focus();
    setTimeout(() => {
      w.print();
      w.close();
    }, 250);
  };

  const goWeek = (offset: number) => setWeekOffset(offset);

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

        <div>
          {/* Live status: what's happening now / what's next */}
          {viewingCurrentWeek && (
            <div className="mb-3 rounded-xl border border-accent/40 bg-accent/10 px-3 py-2.5 text-xs flex items-start gap-2">
              <Clock className="h-4 w-4 text-accent shrink-0 mt-0.5" />
              <div className="leading-relaxed">
                {currentClass ? (
                  <>
                    <span className="font-semibold text-foreground">Happening now</span> — {currentClass.subject.subject_name} until{' '}
                    {formatTime(currentClass.entry.end)}
                    <span className="text-muted-foreground"> ({durationLabel(currentClass.entry.start, currentClass.entry.end)} class)</span>
                  </>
                ) : nextToday ? (
                  <>
                    <span className="font-semibold text-foreground">Next class</span> — {nextToday.subject.subject_name} at {formatTime(nextToday.entry.start)}
                    <span className="text-muted-foreground"> (in {untilLabel(minsUntilNext)})</span>
                  </>
                ) : nextOverall ? (
                  <>
                    <span className="font-semibold text-foreground">No more classes today</span> — next: {nextOverall.item.subject.subject_name}{' '}
                    {nextOverall.daysAhead === 1 ? 'tomorrow' : nextOverall.day} at {formatTime(nextOverall.item.entry.start)}
                  </>
                ) : (
                  <span className="font-semibold text-foreground">No more classes this week.</span>
                )}
              </div>
            </div>
          )}

          {/* Week navigation with real dates */}
          <div className="flex items-center justify-between pb-1 gap-2">
            <div className="min-w-0">
              <div className="text-base font-serif font-bold text-foreground truncate">{rangeLabel}</div>
              <div className="text-[11px] text-muted-foreground">
                {totalMeetings} meeting{totalMeetings === 1 ? '' : 's'} this week · recurring weekly schedule
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <Button variant="outline" size="sm" onClick={() => goWeek(weekOffset - 1)} aria-label="Previous week">
                <ChevronLeft className="h-3.5 w-3.5" />
              </Button>
              <Button variant="outline" size="sm" onClick={() => goWeek(0)} disabled={viewingCurrentWeek}>
                Today
              </Button>
              <Button variant="outline" size="sm" onClick={() => goWeek(weekOffset + 1)} aria-label="Next week">
                <ChevronRight className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>

          {conflicts.length > 0 && (
            <div className="mt-2 rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2.5 text-xs space-y-1">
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
            {WEEK_DAYS.map((day, i) => {
              const dayDate = weekDates[i];
              const isToday = dayDate.getTime() === today.getTime();
              return (
                <div
                  key={day}
                  className={`rounded-xl border border-border bg-card overflow-hidden ${isToday ? 'ring-1 ring-accent' : ''}`}
                >
                  <div className={`px-3 py-2 border-b border-border ${isToday ? 'bg-accent/15' : 'bg-muted/60'}`}>
                    <div className="flex items-center justify-between gap-2">
                      <div className="font-serif font-bold text-sm">{day}</div>
                      {isToday && (
                        <span className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-accent text-accent-foreground">TODAY</span>
                      )}
                    </div>
                    <div className="text-[11px] text-muted-foreground">
                      {dayDate.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} • {byDay[day].length} {byDay[day].length === 1 ? 'class' : 'classes'}
                    </div>
                  </div>
                  <div className="p-2 space-y-2 min-h-[96px]">
                    {byDay[day].length === 0 ? (
                      <p className="text-xs text-muted-foreground">No classes</p>
                    ) : (
                      byDay[day].map(({ subject, entry }) => {
                        const conflict = conflictKeys.has(`${subject.id}|${day}|${entry.start}|${entry.end}`);
                        const isNow = isToday && nowMinutes >= toMinutes(entry.start) && nowMinutes < toMinutes(entry.end);
                        const dur = durationLabel(entry.start, entry.end);
                        const timeBadge = isNow ? (
                          <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-accent text-accent-foreground">NOW</span>
                        ) : dur ? (
                          <span className="text-[9px] font-mono text-muted-foreground">{dur}</span>
                        ) : null;
                        return (
                          <div
                            key={`${subject.id}-${day}-${entry.start}-${entry.end}`}
                            className={`rounded-lg border-l px-2.5 py-2 text-xs ${isNow ? 'ring-1 ring-accent' : ''}`}
                            style={{ borderLeftColor: conflict ? '#dc2626' : subject.color_tag || '#8B1E1E', background: `${subject.color_tag || '#8B1E1E'}14` }}
                          >
                            <div className="flex items-center justify-between gap-1">
                              <span className="font-mono font-semibold text-[11px]">
                                {formatTime(entry.start)} – {formatTime(entry.end)}
                              </span>
                              {timeBadge}
                            </div>
                            {conflict && <div className="text-[10px] text-destructive font-semibold">⚠ overlap</div>}
                            <div className="font-medium leading-tight mt-0.5">{subject.subject_name}</div>
                            {subject.course_code && <div className="text-[11px] text-muted-foreground">{subject.course_code}</div>}
                            {subject.professor_name && <div className="text-[11px] text-muted-foreground truncate">Prof. {subject.professor_name}</div>}
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              );
            })}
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
