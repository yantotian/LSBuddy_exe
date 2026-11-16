import type { Subject, SubjectSchedule, WeekDay } from '@/types/database';

export const WEEK_DAYS: WeekDay[] = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export function formatTime(hhmm: string): string {
  const [h, m] = (hhmm || '').split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return hhmm || '';
  const period = h >= 12 ? 'PM' : 'AM';
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12}:${String(m).padStart(2, '0')} ${period}`;
}

export function formatScheduleEntry(s: SubjectSchedule | null | undefined): string {
  if (!s || !s.day || !s.start || !s.end) return '';
  return `${s.day} ${formatTime(s.start)}–${formatTime(s.end)}`;
}

export function validateSchedule(entries: SubjectSchedule[] | null | undefined): string | null {
  if (!entries) return null;
  if (entries.length > 20) return 'Schedule supports at most 20 entries.';
  const days = new Set<string>(WEEK_DAYS);
  const seen = new Set<string>();
  for (const e of entries) {
    if (!days.has(e.day)) return `Invalid day "${e.day}".`;
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(e.start)) return 'Start time must be HH:MM.';
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(e.end)) return 'End time must be HH:MM.';
    if (e.end <= e.start) return `End time must be after start (${e.day} ${e.start}–${e.end}).`;
    const key = `${e.day}|${e.start}|${e.end}`;
    if (seen.has(key)) return `Duplicate entry: ${e.day} ${e.start}–${e.end}.`;
    seen.add(key);
  }
  for (const day of WEEK_DAYS) {
    const list = entries.filter((e) => e.day === day).sort((a, b) => a.start.localeCompare(b.start));
    for (let i = 1; i < list.length; i++) {
      if (list[i].start < list[i - 1].end) return `Schedule entries overlap on ${day}.`;
    }
  }
  return null;
}

/**
 * Single source of truth for "which subjects belong on the calendar".
 * Mirrors the AY/semester dropdowns on the Subjects page but intentionally
 * ignores free-text search, so typing in Search never silently narrows
 * the calendar (and its exports).
 */
export function filterSubjectsForCalendar(
  subjects: Subject[],
  opts: { academicYear?: string; semester?: string }
): Subject[] {
  const ay = opts.academicYear ?? 'all';
  const sem = opts.semester ?? 'all';
  return subjects.filter((s) => {
    const matchesAY = ay === 'all' || s.academic_year === ay;
    const matchesSem = sem === 'all' || s.semester === sem;
    return matchesAY && matchesSem;
  });
}

export function unscheduledSubjects(subjects: Subject[]): Subject[] {
  return subjects.filter((s) => normalizeSchedule(s.schedule).length === 0);
}

export function normalizeSchedule(raw: unknown): SubjectSchedule[] {
  let arr: unknown = raw;
  if (typeof raw === 'string') {
    try { arr = JSON.parse(raw || '[]'); } catch { arr = []; }
  }
  if (!Array.isArray(arr)) return [];
  const out: SubjectSchedule[] = [];
  for (const e of arr) {
    if (!e || typeof e !== 'object') continue;
    const dayRaw = String((e as any).day ?? '').trim();
    const canonical = WEEK_DAYS.find((d) => d.toLowerCase() === dayRaw.toLowerCase());
    if (!canonical) continue;
    const start = String((e as any).start ?? (e as any).start_time ?? '').trim();
    const end = String((e as any).end ?? (e as any).end_time ?? '').trim();
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(start)) continue;
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(end)) continue;
    if (end <= start) continue;
    out.push({ day: canonical, start, end });
  }
  return out;
}

/** Cross-subject overlaps for a day (server only checks within one subject). */
export function scheduleConflicts(subjects: Subject[]): { day: WeekDay; a: Subject; b: Subject; aEntry: SubjectSchedule; bEntry: SubjectSchedule }[] {
  const byDay = subjectsByDay(subjects);
  const out: { day: WeekDay; a: Subject; b: Subject; aEntry: SubjectSchedule; bEntry: SubjectSchedule }[] = [];
  for (const day of WEEK_DAYS) {
    const items = byDay[day];
    for (let i = 0; i < items.length; i++) {
      for (let j = i + 1; j < items.length; j++) {
        const { subject: sa, entry: ea } = items[i];
        const { subject: sb, entry: eb } = items[j];
        if (sa.id === sb.id) continue;
        if (ea.start < eb.end && eb.start < ea.end) {
          out.push({ day, a: sa, b: sb, aEntry: ea, bEntry: eb });
        }
      }
    }
  }
  return out;
}

export function subjectsByDay(subjects: Subject[]): Record<WeekDay, { subject: Subject; entry: SubjectSchedule }[]> {
  const out = Object.fromEntries(WEEK_DAYS.map((d) => [d, []])) as unknown as Record<WeekDay, { subject: Subject; entry: SubjectSchedule }[]>;
  for (const subject of subjects) {
    const schedule = normalizeSchedule(subject.schedule);
    for (const entry of schedule) {
      out[entry.day].push({ subject, entry });
    }
  }
  for (const day of WEEK_DAYS) out[day].sort((a, b) => a.entry.start.localeCompare(b.entry.start));
  return out;
}

function icsEscape(s: string): string {
  return String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
}

function nextWeekday(day: WeekDay, from: Date = new Date()): Date {
  const target = WEEK_DAYS.indexOf(day) + 1; // Monday=1
  const d = new Date(from.getFullYear(), from.getMonth(), from.getDate());
  let diff = (target - d.getDay() + 7) % 7;
  d.setDate(d.getDate() + diff);
  return d;
}

function icsDateTime(date: Date, hhmm: string): string {
  const [h, m] = hhmm.split(':').map(Number);
  const dt = new Date(date.getFullYear(), date.getMonth(), date.getDate(), h, m, 0);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${dt.getFullYear()}${pad(dt.getMonth() + 1)}${pad(dt.getDate())}T${pad(dt.getHours())}${pad(dt.getMinutes())}00`;
}

function icsUtcStamp(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}00Z`;
}

export function buildIcs(subjects: Subject[]): string {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//LexStudious//Schedule//EN', 'CALSCALE:GREGORIAN'];
  const now = new Date();
  for (const subject of subjects) {
    for (const entry of normalizeSchedule(subject.schedule)) {
      const date = nextWeekday(entry.day);
      const summary = `${subject.subject_name}${subject.course_code ? ` (${subject.course_code})` : ''}`;
      const location = subject.professor_name ? `Prof. ${subject.professor_name}` : '';
      const description = [subject.semester, subject.academic_year].filter(Boolean).join(' • ');
      lines.push(
        'BEGIN:VEVENT',
        `UID:${subject.id}-${entry.day}-${entry.start}@lexstudious`,
        `DTSTAMP:${icsUtcStamp(now)}`,
        `DTSTART:${icsDateTime(date, entry.start)}`,
        `DTEND:${icsDateTime(date, entry.end)}`,
        'RRULE:FREQ=WEEKLY',
        `SUMMARY:${icsEscape(summary)}`,
        `DESCRIPTION:${icsEscape(description)}`,
        ...(location ? [`LOCATION:${icsEscape(location)}`] : []),
        'END:VEVENT'
      );
    }
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

export { downloadText } from './fileExport';

export function buildScheduleMarkdown(subjects: Subject[]): string {
  const byDay = subjectsByDay(subjects);
  const unscheduled = unscheduledSubjects(subjects);
  const lines: string[] = ['# LexStudious PH — Weekly Class Schedule', '', `Generated ${new Date().toLocaleString()}`, ''];
  if (unscheduled.length > 0) {
    lines.push(`> Note: ${unscheduled.length} subject${unscheduled.length === 1 ? '' : 's'} have no Day & Time yet and do not appear on the calendar: ${unscheduled.map((s) => s.subject_name).join(', ')}`, '');
  }
  for (const day of WEEK_DAYS) {
    lines.push(`## ${day}`);
    const items = byDay[day];
    if (items.length === 0) {
      lines.push('- No classes', '');
    } else {
      for (const { subject, entry } of items) {
        const meta = [subject.course_code, subject.professor_name ? `Prof. ${subject.professor_name}` : null, subject.semester, subject.academic_year].filter(Boolean).join(' • ');
        lines.push(`- **${formatTime(entry.start)} – ${formatTime(entry.end)}** — ${subject.subject_name}${meta ? ` (${meta})` : ''}`);
      }
      lines.push('');
    }
  }
  return lines.join('\n');
}
