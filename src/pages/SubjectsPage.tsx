import { ArrowRight, CalendarDays, Clock, Edit2, FileText, HelpCircle, Layers, Plus, Scale, Search, Trash2, UserCheck, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { EmptyState } from '@/components/common/EmptyState';
import { ScheduleCalendarDialog } from '@/components/subjects/ScheduleCalendarDialog';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/contexts/AuthContext';
import { invalidateSubjectsCache, supabase } from '@/db/client';
import type { Subject, SubjectSchedule, WeekDay } from '@/types/database';
import { filterSubjectsForCalendar, formatScheduleEntry, normalizeSchedule, validateSchedule, WEEK_DAYS } from '@/utils/schedule';

const PRESET_COLORS = [
  '#8B1E1E', // Editorial deep red
  '#2A52BE', // Royal blue
  '#2E6F40', // Forest green
  '#6B21A8', // Regal purple
  '#C2410C', // Rust orange
  '#475569', // Slate
];

export default function SubjectsPage() {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [countsMap, setCountsMap] = useState<Record<string, { digests: number; notes: number; tasks: number; barQuestions: number; codals: number; exams: number }>>({});
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
const [filterSemester, setFilterSemester] = useState('all');
const [filterSchoolYear, setFilterSchoolYear] = useState('all');
const [schoolYearFilterInitialized, setSchoolYearFilterInitialized] = useState(false);

  // Create / Edit modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingSubject, setEditingSubject] = useState<Subject | null>(null);
  const [saving, setSaving] = useState(false);

  // Form fields
  const [subjectName, setSubjectName] = useState('');
  const [courseCode, setCourseCode] = useState('');
  const [professorName, setProfessorName] = useState('');
  const [academicYear, setAcademicYear] = useState('2026-2027');
  const [semester, setSemester] = useState('1st Semester');
  const [description, setDescription] = useState('');
  const [colorTag, setColorTag] = useState('#8B1E1E');
  const [schedule, setSchedule] = useState<SubjectSchedule[]>([]);
  const [dayDraft, setDayDraft] = useState<WeekDay>('Monday');
  const [startDraft, setStartDraft] = useState('08:00');
  const [endDraft, setEndDraft] = useState('09:30');
  const [calendarOpen, setCalendarOpen] = useState(false);

  // Delete dialog
  const [deleteSubjectId, setDeleteSubjectId] = useState<string | null>(null);

  const fetchSubjects = async () => {
    if (!user) return;
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('subjects')
        .select('*')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false });

      if (error) throw error;
      setSubjects((data || []).map((s: Subject) => ({ ...s, schedule: normalizeSchedule(s.schedule) })));

      // Fetch related counts for each subject
      if (data && data.length > 0) {
        const subjectIds = data.map((s: Subject) => s.id);
        const [
          { data: digestCounts },
          { data: noteCounts },
          { data: taskCounts },
          { data: barCounts },
          { data: codalCounts },
          { data: examCounts },
        ] = await Promise.all([
          supabase.from('case_digests').select('id, subject_id').in('subject_id', subjectIds),
          supabase.from('study_notes').select('id, subject_id').in('subject_id', subjectIds),
          supabase.from('study_tasks').select('id, subject_id').in('subject_id', subjectIds),
          supabase.from('bar_questions').select('id, subject_id').in('subject_id', subjectIds),
          supabase.from('flashcards').select('id, subject_id').in('subject_id', subjectIds),
          supabase.from('examinations').select('id, subject_id').in('subject_id', subjectIds),
        ]);

        const map: Record<string, { digests: number; notes: number; tasks: number; barQuestions: number; codals: number; exams: number }> = {};
        subjectIds.forEach((id: string) => {
          map[id] = { digests: 0, notes: 0, tasks: 0, barQuestions: 0, codals: 0, exams: 0 };
        });

        digestCounts?.forEach((d: { subject_id?: string | null }) => {
          if (d.subject_id && map[d.subject_id]) map[d.subject_id].digests++;
        });
        noteCounts?.forEach((n: { subject_id?: string | null }) => {
          if (n.subject_id && map[n.subject_id]) map[n.subject_id].notes++;
        });
        taskCounts?.forEach((t: { subject_id?: string | null }) => {
          if (t.subject_id && map[t.subject_id]) map[t.subject_id].tasks++;
        });
        barCounts?.forEach((b: { subject_id?: string | null }) => {
          if (b.subject_id && map[b.subject_id]) map[b.subject_id].barQuestions++;
        });
        codalCounts?.forEach((c: { subject_id?: string | null }) => {
          if (c.subject_id && map[c.subject_id]) map[c.subject_id].codals++;
        });
        examCounts?.forEach((e: { subject_id?: string | null }) => {
          if (e.subject_id && map[e.subject_id]) map[e.subject_id].exams++;
        });

        setCountsMap(map);
      }
    } catch (err: any) {
      toast.error('Failed to load subjects: ' + err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchSubjects();
  }, [user]);

  useEffect(() => {
    if (schoolYearFilterInitialized || loading) return;
    const latestSchoolYear = Array.from(
      new Set(
        subjects
          .map((s) => s.academic_year)
          .filter((y): y is string => !!y && y.trim().length > 0)
          .concat(['2026-2027', '2025-2026', '2024-2025'])
      )
    ).sort().reverse()[0];
    if (latestSchoolYear) {
      setFilterSchoolYear(latestSchoolYear);
    }
    setSchoolYearFilterInitialized(true);
  }, [subjects, loading, schoolYearFilterInitialized]);

  const handleOpenCreate = () => {
    setEditingSubject(null);
    setSubjectName('');
    setCourseCode('');
    setProfessorName('');
    setAcademicYear('2026-2027');
    setSemester('1st Semester');
    setDescription('');
    setColorTag('#8B1E1E');
    setSchedule([]);
    setDayDraft('Monday');
    setStartDraft('08:00');
    setEndDraft('09:30');
    setModalOpen(true);
  };

  const handleOpenEdit = (subject: Subject) => {
    setEditingSubject(subject);
    setSubjectName(subject.subject_name);
    setCourseCode(subject.course_code || '');
    setProfessorName(subject.professor_name || '');
    setAcademicYear(subject.academic_year || '2026-2027');
    setSemester(subject.semester || '1st Semester');
    setDescription(subject.description || '');
    setColorTag(subject.color_tag || '#8B1E1E');
    setSchedule(normalizeSchedule(subject.schedule));
    setModalOpen(true);
  };

  const handleSaveSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subjectName.trim()) {
      toast.error('Please enter a subject name');
      return;
    }
    const schedErr = validateSchedule(schedule);
    if (schedErr) {
      toast.error(schedErr);
      return;
    }
    if (!user) return;

    setSaving(true);
    try {
      if (editingSubject) {
        const { error } = await supabase
          .from('subjects')
          .update({
            subject_name: subjectName.trim(),
            course_code: courseCode.trim() || null,
            professor_name: professorName.trim() || null,
            academic_year: academicYear.trim() || null,
            semester: semester || null,
            description: description.trim() || null,
            color_tag: colorTag,
            schedule,
            updated_at: new Date().toISOString(),
          })
          .eq('id', editingSubject.id);

        if (error) throw error;
        toast.success('Subject updated successfully');
      } else {
        const { error } = await supabase.from('subjects').insert({
          user_id: user.id,
          subject_name: subjectName.trim(),
          course_code: courseCode.trim() || null,
          professor_name: professorName.trim() || null,
          academic_year: academicYear.trim() || null,
          semester: semester || null,
          description: description.trim() || null,
          color_tag: colorTag,
          schedule,
        });

        if (error) throw error;
        toast.success('Subject created successfully');
      }

      invalidateSubjectsCache();
      setModalOpen(false);
      await fetchSubjects();
    } catch (err: any) {
      toast.error('Error saving subject: ' + err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteSubject = async () => {
    if (!deleteSubjectId) return;
    try {
      const { error } = await supabase
        .from('subjects')
        .delete()
        .eq('id', deleteSubjectId);

      if (error) throw error;
      invalidateSubjectsCache();
      toast.success('Subject deleted. (Associated digests and notes have been retained without subject tag)');
      setDeleteSubjectId(null);
      await fetchSubjects();
    } catch (err: any) {
      toast.error('Failed to delete subject: ' + err.message);
    }
  };

  const distinctSchoolYears = Array.from(
    new Set(
      subjects
        .map((s) => s.academic_year)
        .filter((y): y is string => !!y && y.trim().length > 0)
        .concat(['2026-2027', '2025-2026', '2024-2025'])
    )
  ).sort().reverse();

  const filteredSubjects = subjects.filter((s) => {
    const matchesSearch =
      (s.subject_name ?? "").toLowerCase().includes(searchQuery.toLowerCase()) ||
      (s.course_code && s.course_code.toLowerCase().includes(searchQuery.toLowerCase())) ||
      (s.professor_name && s.professor_name.toLowerCase().includes(searchQuery.toLowerCase()));

    const matchesSemester = filterSemester === 'all' || s.semester === filterSemester;
    const matchesSchoolYear = filterSchoolYear === 'all' || s.academic_year === filterSchoolYear;

    return matchesSearch && matchesSemester && matchesSchoolYear;
  });

  // Calendar is harmonized with subject data: same AY/semester filters as the
  // page, but free-text search never narrows the calendar or its exports.
  const calendarSubjects = filterSubjectsForCalendar(subjects, {
    academicYear: filterSchoolYear,
    semester: filterSemester,
  });

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      {/* Top Banner / Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border pb-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-serif font-bold tracking-tight text-foreground">My Law School Subjects</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Organize course syllabi, assign case digests, track task deadlines, and monitor exam dates per subject.
          </p>
        </div>
        <div className="flex gap-2 self-start sm:self-auto">
          <Button variant="outline" onClick={() => setCalendarOpen(true)} disabled={subjects.length === 0} className="self-start sm:self-auto">
            <CalendarDays className="h-4 w-4 mr-1.5" />
            Calendar
          </Button>
          <Button onClick={handleOpenCreate} className="self-start sm:self-auto">
            <Plus className="h-4 w-4 mr-1.5" />
            Add Subject
          </Button>
        </div>
      </div>

      {/* Filters and Search */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search subjects, course codes, or professors..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-9"
          />
        </div>

        <Select value={filterSchoolYear} onValueChange={setFilterSchoolYear}>
          <SelectTrigger className="w-full sm:w-44">
            <SelectValue placeholder="School Year" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All School Years</SelectItem>
            {distinctSchoolYears.map((sy) => (
              <SelectItem key={sy} value={sy}>
                S.Y. {sy}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select value={filterSemester} onValueChange={setFilterSemester}>
          <SelectTrigger className="w-full sm:w-44">
            <SelectValue placeholder="Filter Semester" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Semesters</SelectItem>
            <SelectItem value="1st Semester">1st Semester</SelectItem>
            <SelectItem value="2nd Semester">2nd Semester</SelectItem>
            <SelectItem value="Summer">Summer Term</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {/* Subjects Grid */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {[1, 2, 3].map((n) => (
            <Card key={n} className="animate-pulse h-52 bg-muted/30" />
          ))}
        </div>
      ) : filteredSubjects.length === 0 ? (
        <EmptyState
          iconType="books"
          title="No law subjects found"
          description={
            searchQuery || filterSemester !== 'all' || filterSchoolYear !== 'all'
              ? 'No subjects matched your search or school year filter criteria.'
              : 'Add your law school courses (e.g. Constitutional Law, Obligations & Contracts, Criminal Law) to organize case briefs and syllabus outlines.'
          }
          actionLabel="Add Law Subject"
          onAction={handleOpenCreate}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {filteredSubjects.map((subject) => {
            const counts = countsMap[subject.id] || { digests: 0, notes: 0, tasks: 0, barQuestions: 0, codals: 0 };
            return (
              <Card
                key={subject.id}
                className="h-full flex flex-col justify-between hover:shadow-md transition-shadow duration-200 border-border group"
              >
                <div>
                  {/* Color Accent Bar */}
                  <div
                    className="h-2 w-full rounded-t-xl"
                    style={{ backgroundColor: subject.color_tag || '#8B1E1E' }}
                  />
                  <CardHeader className="pb-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex-1 min-w-0">
                        {subject.course_code && (
                          <Badge variant="outline" className="mb-1 text-[11px] font-mono">
                            {subject.course_code}
                          </Badge>
                        )}
                        <CardTitle
                          className="font-serif text-xl cursor-pointer hover:text-accent transition-colors line-clamp-1"
                          onClick={() => navigate(`/subjects/${subject.id}`)}
                        >
                          {subject.subject_name}
                        </CardTitle>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 text-muted-foreground hover:text-foreground"
                          onClick={() => handleOpenEdit(subject)}
                          title="Edit Subject"
                        >
                          <Edit2 className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 text-muted-foreground hover:text-destructive"
                          onClick={() => setDeleteSubjectId(subject.id)}
                          title="Delete Subject"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>

                    {subject.professor_name && (
                      <CardDescription className="flex items-center gap-1.5 text-xs text-foreground/80 mt-1">
                        <UserCheck className="h-3.5 w-3.5 text-accent shrink-0" />
                        <span className="truncate">{subject.professor_name}</span>
                      </CardDescription>
                    )}
                  </CardHeader>

                  <CardContent className="space-y-3 text-xs text-muted-foreground">
                    {subject.description && (
                      <p className="line-clamp-2 leading-relaxed text-foreground/75">
                        {subject.description}
                      </p>
                    )}

                    {(normalizeSchedule(subject.schedule)).length > 0 && (
                      <div className="rounded-md bg-muted/50 px-2.5 py-2 space-y-1">
                        <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                           <Clock className="h-3.5 w-3.5" /> {normalizeSchedule(subject.schedule).length} {normalizeSchedule(subject.schedule).length === 1 ? 'meeting' : 'meetings'}/week
                        </div>
                        {normalizeSchedule(subject.schedule).slice(0, 2).map((s, i) => (
                          <div key={i} className="text-[11px] text-foreground/80">{formatScheduleEntry(s)}</div>
                        ))}
                        {normalizeSchedule(subject.schedule).length > 2 && <div className="text-[11px] text-muted-foreground">+ {normalizeSchedule(subject.schedule).length - 2} more</div>}
                      </div>
                    )}

                    <div className="flex items-center gap-3 text-[11px] font-mono text-muted-foreground pt-1">
                      {subject.semester && <span>{subject.semester}</span>}
                      {subject.academic_year && <span>&bull; {subject.academic_year}</span>}
                    </div>
                  </CardContent>
                </div>

                {/* Footer with counts and direct link */}
                <CardFooter className="border-t border-border/60 pt-3 pb-3 flex items-center justify-between text-xs bg-muted/20">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="flex items-center gap-1 font-medium text-foreground">
                      <Scale className="h-3.5 w-3.5 text-accent" />
                      {counts.digests} {counts.digests === 1 ? 'Digest' : 'Digests'}
                    </span>
                    <span className="flex items-center gap-1 text-muted-foreground">
                      <FileText className="h-3.5 w-3.5" />
                      {counts.notes}
                    </span>
                    <span className="flex items-center gap-1 text-muted-foreground">
                      <HelpCircle className="h-3.5 w-3.5" />
                      {counts.barQuestions}
                    </span>
                    <button
                      type="button"
                      className={`inline-flex items-center gap-1 rounded-sm px-1 -mx-1 transition-colors ${counts.exams > 0 ? 'text-accent hover:bg-accent/10 hover:text-accent' : 'text-muted-foreground hover:bg-muted hover:text-foreground'}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        navigate(`/exams?subject_id=${subject.id}`);
                      }}
                      title={counts.exams > 0 ? `View ${counts.exams} scheduled examination${counts.exams === 1 ? '' : 's'} for ${subject.subject_name}` : `View scheduled examinations for ${subject.subject_name}`}
                      aria-label={`View scheduled examinations for ${subject.subject_name}`}
                    >
                      <CalendarDays className="h-3.5 w-3.5" />
                      <span className="font-medium">{counts.exams}</span>
                      <span>{counts.exams === 1 ? 'Exam' : 'Exams'}</span>
                    </button>
                    <button
                      type="button"
                      className={`inline-flex items-center gap-1 rounded-sm px-1 -mx-1 transition-colors ${counts.codals > 0 ? 'text-accent hover:bg-accent/10 hover:text-accent' : 'text-muted-foreground hover:bg-muted hover:text-foreground'}`}
                      onClick={(e) => { e.stopPropagation(); navigate(`/flashcards?subject=${subject.id}`); }}
                      title={counts.codals > 0 ? `View ${counts.codals} codal provision${counts.codals === 1 ? '' : 's'} for ${subject.subject_name}` : `Open Codal Provisions for ${subject.subject_name}`}
                      aria-label={`Open codal provisions for ${subject.subject_name}`}
                    >
                      <Layers className="h-3.5 w-3.5" />
                      <span className="font-medium">{counts.codals}</span>
                      <span>{counts.codals === 1 ? 'Codal' : 'Codals'}</span>
                    </button>
                  </div>

                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-xs h-7 px-2 font-medium group-hover:text-accent"
                    onClick={() => navigate(`/subjects/${subject.id}`)}
                  >
                    View Hub
                    <ArrowRight className="h-3.5 w-3.5 ml-1 transition-transform group-hover:translate-x-0.5" />
                  </Button>
                </CardFooter>
              </Card>
            );
          })}
        </div>
      )}

      {/* Create / Edit Subject Modal */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="max-w-[calc(100%-2rem)] md:max-w-lg">
          <DialogHeader>
            <DialogTitle className="font-serif text-xl">
              {editingSubject ? 'Edit Subject' : 'Add Law School Subject'}
            </DialogTitle>
            <DialogDescription className="text-xs">
              Record subject details, syllabus coverage, and assigned professor.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSaveSubject} className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="subjectName">Subject Name *</Label>
              <Input
                id="subjectName"
                value={subjectName}
                onChange={(e) => setSubjectName(e.target.value)}
                placeholder="e.g. Constitutional Law I"
                required
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="courseCode">Course Code</Label>
                <Input
                  id="courseCode"
                  value={courseCode}
                  onChange={(e) => setCourseCode(e.target.value)}
                  placeholder="e.g. CONSTI-101"
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="professorName">Professor's Name</Label>
                <Input
                  id="professorName"
                  value={professorName}
                  onChange={(e) => setProfessorName(e.target.value)}
                  placeholder="e.g. Atty. Maria Santos"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="academicYear">Academic Year</Label>
                <Input
                  id="academicYear"
                  value={academicYear}
                  onChange={(e) => setAcademicYear(e.target.value)}
                  placeholder="2026-2027"
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="semester">Semester</Label>
                <Select value={semester} onValueChange={setSemester}>
                  <SelectTrigger id="semester">
                    <SelectValue placeholder="Select semester" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="1st Semester">1st Semester</SelectItem>
                    <SelectItem value="2nd Semester">2nd Semester</SelectItem>
                    <SelectItem value="Summer">Summer Term</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="description">Course Description / Syllabus Scope</Label>
              <Textarea
                id="description"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Key topics, exam guidelines, or reference textbooks..."
                rows={3}
              />
            </div>

            <div className="space-y-2 rounded-lg border border-border p-3">
              <div className="flex items-center justify-between">
                <Label className="flex items-center gap-1.5"><Clock className="h-4 w-4 text-accent" /> Day &amp; Time (Class Schedule)</Label>
                <span className="text-[11px] text-muted-foreground">{schedule.length} {schedule.length === 1 ? 'entry' : 'entries'}</span>
              </div>
              <p className="text-xs text-muted-foreground">Add as many days/times as the school assigned (e.g. Mon/Wed 8:00–9:30, Fri 1:00–3:00). They appear in the Calendar.</p>

              {schedule.length > 0 && (
                <ul className="space-y-1">
                  {schedule.map((s, i) => (
                    <li key={`${s.day}-${s.start}-${i}`} className="flex items-center justify-between gap-2 rounded-md bg-muted/60 px-2.5 py-1.5 text-xs">
                      <span>{formatScheduleEntry(s)}</span>
                      <button type="button" aria-label={`Remove ${s.day} ${s.start}`} onClick={() => setSchedule(schedule.filter((_, idx) => idx !== i))} className="text-muted-foreground hover:text-destructive">
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <Select value={dayDraft} onValueChange={(v) => setDayDraft(v as WeekDay)}>
                  <SelectTrigger><SelectValue placeholder="Day" /></SelectTrigger>
                  <SelectContent>
                    {WEEK_DAYS.map((d) => <SelectItem key={d} value={d}>{d}</SelectItem>)}
                  </SelectContent>
                </Select>
                <div className="grid grid-cols-2 gap-2">
                  <Input type="time" value={startDraft} onChange={(e) => setStartDraft(e.target.value)} aria-label="Start time" />
                  <Input type="time" value={endDraft} onChange={(e) => setEndDraft(e.target.value)} aria-label="End time" />
                </div>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="w-full"
                onClick={() => {
                  const entry: SubjectSchedule = { day: dayDraft, start: startDraft, end: endDraft };
                  if (endDraft <= startDraft) {
                    toast.error('End time must be after start time');
                    return;
                  }
                  const err = validateSchedule([...schedule, entry]);
                  if (err) {
                    toast.error(err);
                    return;
                  }
                  setSchedule([...schedule, entry]);
                }}
              >
                <Plus className="h-3.5 w-3.5 mr-1" /> Add Day &amp; Time
              </Button>
            </div>

            <div className="space-y-2">
              <Label>Color Code Tag</Label>
              <div className="flex items-center gap-3">
                {PRESET_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setColorTag(c)}
                    className={`h-7 w-7 rounded-full transition-transform ${
                      colorTag === c ? 'ring-2 ring-primary ring-offset-2 scale-110' : 'opacity-80 hover:opacity-100'
                    }`}
                    style={{ backgroundColor: c }}
                    aria-label={`Select color ${c}`}
                  />
                ))}
              </div>
            </div>

            <DialogFooter className="pt-4 border-t border-border">
              <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? 'Saving...' : editingSubject ? 'Update Subject' : 'Create Subject'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ScheduleCalendarDialog
        open={calendarOpen}
        onOpenChange={setCalendarOpen}
        subjects={calendarSubjects}
        academicYear={filterSchoolYear}
        semester={filterSemester}
      />

      {/* Delete Confirmation Alert */}
      <AlertDialog open={!!deleteSubjectId} onOpenChange={(open) => !open && setDeleteSubjectId(null)}>
        <AlertDialogContent className="max-w-[calc(100%-2rem)] md:max-w-lg">
          <AlertDialogHeader>
            <AlertDialogTitle className="font-serif">Delete Subject?</AlertDialogTitle>
            <AlertDialogDescription className="text-sm">
              Are you sure you want to delete this subject? Your existing case digests, notes, and tasks will NOT be deleted, but their association with this subject will be cleared.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleDeleteSubject} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
