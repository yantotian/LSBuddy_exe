import {
  ChevronLeft,
  ChevronRight,
  Download,
  Edit2,
  GripVertical,
  LayoutGrid,
  List,
  Maximize2,
  Minimize2,
  Plus,
  Printer,
  Search,
  ShieldCheck,
  Tag,
  Trash2,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { EmptyState } from '@/components/common/EmptyState';
import { RichTextEditor } from '@/components/common/RichTextEditor';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useAuth } from '@/contexts/AuthContext';
import { fetchSubjects, supabase } from '@/db/client';
import type { CaseDigest, StudyNote, Subject } from '@/types/database';
import { exportNoteAsMarkdown } from '@/utils/noteExport';

type NoteViewMode = 'list' | 'grid';

const NOTE_VIEW_MODE_KEY = 'lexstudious.studyNotes.viewMode';

function readNoteViewMode(): NoteViewMode {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(NOTE_VIEW_MODE_KEY) === 'grid'
      ? 'grid'
      : 'list';
  } catch {
    return 'list';
  }
}

const noteContentHtml = (value: string | null | undefined) => {
  const raw = value ?? '';
  if (!/<[a-z][\s\S]*>/i.test(raw)) {
    return raw
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/\n/g, '<br />');
  }
  return raw;
};

interface NoteContentProps {
  value: string | null | undefined;
  preview?: boolean;
  className?: string;
}

function NoteContent({ value, preview = false, className = '' }: NoteContentProps) {
  const tone = preview ? 'text-muted-foreground' : 'text-foreground print:text-black';
  const sizing = preview
    ? 'study-note-preview !text-xs !leading-relaxed'
    : '!p-0 !text-sm !leading-relaxed font-sans';

  return (
    <div className={`ql-snow ${tone} ${className}`}>
      <div
        className={`study-note-content ql-editor ${sizing}`}
        dangerouslySetInnerHTML={{ __html: noteContentHtml(value) }}
      />
    </div>
  );
}

export default function StudyNotesPage() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const initialSubject = searchParams.get('subject_id') || 'all';
  const noteIdParam = searchParams.get('id');

  const [notes, setNotes] = useState<StudyNote[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [digests, setDigests] = useState<CaseDigest[]>([]);
  const [loading, setLoading] = useState(true);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSubject, setSelectedSubject] = useState(initialSubject);

  // Create / Edit modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingNote, setEditingNote] = useState<StudyNote | null>(null);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [subjectId, setSubjectId] = useState<string>('');
  const [digestId, setDigestId] = useState<string>('');
  const [tagInput, setTagInput] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  // Selected note detail view
  const [activeNote, setActiveNote] = useState<StudyNote | null>(null);
  const [deleteNoteId, setDeleteNoteId] = useState<string | null>(null);
  const [exportingNote, setExportingNote] = useState(false);
  const [draggingNoteId, setDraggingNoteId] = useState<string | null>(null);
  const [dragOverNoteId, setDragOverNoteId] = useState<string | null>(null);
  const [reorderBusy, setReorderBusy] = useState(false);
  const [noteExpanded, setNoteExpanded] = useState(false);
  const [viewMode, setViewMode] = useState<NoteViewMode>(readNoteViewMode);
  const keepExpandedRef = useRef(false);
  const expandedContentRef = useRef<HTMLDivElement | null>(null);
  const touchStartXRef = useRef<number | null>(null);
  const autoOpenedNoteIdRef = useRef<string | null>(null);

  const changeViewMode = (mode: NoteViewMode) => {
    setViewMode(mode);
    setNoteExpanded(false);
    try {
      localStorage.setItem(NOTE_VIEW_MODE_KEY, mode);
    } catch {}
  };

  const syncActiveNoteIdParam = (id: string) => {
    if (!noteIdParam) return;
    setSearchParams(
      (prev) => {
        const params = new URLSearchParams(prev);
        params.set('id', id);
        return params;
      },
      { replace: true }
    );
  };

  const openExpandedNote = (note: StudyNote) => {
    if (activeNote?.id !== note.id) keepExpandedRef.current = true;
    setActiveNote(note);
    setNoteExpanded(true);
    const noteSubject = note.subject_id || 'all';
    if (noteSubject !== selectedSubject) setSelectedSubject(noteSubject);
    syncActiveNoteIdParam(note.id);
  };

  const handlePrintNote = () => {
    if (!activeNote) return;
    const doPrint = () => {
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          window.print();
        });
      });
    };
    if (noteExpanded) {
      setNoteExpanded(false);
      window.setTimeout(doPrint, 150);
    } else {
      doPrint();
    }
  };

  const handleExportNote = () => {
    if (!activeNote) return;
    setExportingNote(true);
    try {
      const res = exportNoteAsMarkdown(activeNote, activeNote.subjects?.subject_name);
      if (res.success) {
        toast.success(res.message);
      } else {
        toast.error(res.message);
      }
    } catch (err: any) {
      toast.error('Note export failed: ' + err.message);
    } finally {
      setExportingNote(false);
    }
  };

  const fetchData = async () => {
    if (!user) return;
    setLoading(true);
    try {
      const [{ data: sData }, { data: dData }, { data: nData, error }] = await Promise.all([
        fetchSubjects(user.id),
        supabase.from('case_digests').select('id, case_title, gr_number, subject_id').eq('user_id', user.id),
        supabase
          .from('study_notes')
          .select('id, subject_id, case_digest_id, title, content, note_type, tags, sort_order, created_at, updated_at, subjects(subject_name, course_code, color_tag), case_digests(case_title, gr_number)')
          .eq('user_id', user.id)
          .order('sort_order', { ascending: true }),
      ]);

      if (error) throw error;
      setSubjects(sData || []);
      setDigests((dData as any) || []);
      setNotes(nData || []);
    } catch (err: any) {
      toast.error('Failed to load study notes: ' + err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [user]);

  useEffect(() => {
    if (keepExpandedRef.current) {
      keepExpandedRef.current = false;
      return;
    }
    setNoteExpanded(false);
  }, [activeNote?.id]);

  useEffect(() => {
    if (noteExpanded) expandedContentRef.current?.scrollTo({ top: 0 });
  }, [noteExpanded, activeNote?.id]);

  const handleOpenCreate = () => {
    setEditingNote(null);
    setTitle('');
    setContent('');
    setSubjectId(selectedSubject !== 'all' ? selectedSubject : '');
    setDigestId('');
    setTags([]);
    setTagInput('');
    setModalOpen(true);
  };

  const handleOpenEdit = (note: StudyNote) => {
    setEditingNote(note);
    setTitle(note.title);
    setContent(noteContentHtml(note.content));
    setSubjectId(note.subject_id || '');
    setDigestId(note.case_digest_id || '');
    setTags(note.tags || []);
    setTagInput('');
    setModalOpen(true);
  };

  const handleSubjectChange = (value: string) => {
    setSubjectId(value);
    setDigestId((prev) => {
      if (!prev) return prev;
      const nextSubject = value === 'none' ? '' : value;
      const stillValid = digests.some((d) => d.id === prev && (!nextSubject || d.subject_id === nextSubject));
      return stillValid ? prev : '';
    });
  };

  const handleAddTag = () => {
    if (tagInput.trim() && !tags.includes(tagInput.trim())) {
      setTags([...tags, tagInput.trim()]);
      setTagInput('');
    }
  };

  const handleRemoveTag = (t: string) => {
    setTags(tags.filter((item) => item !== t));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !content.trim()) {
      toast.error('Note Title and Content are required');
      return;
    }
    if (title.trim().length > 200) {
      toast.error('Title must be 200 characters or fewer');
      return;
    }
    if (!user) return;

    setSaving(true);
    try {
      if (editingNote) {
        const { data: updated, error } = await supabase
          .from('study_notes')
          .update({
            title: title.trim(),
            content,
            subject_id: subjectId === 'none' ? null : (subjectId || null),
            case_digest_id: digestId === 'none' ? null : (digestId || null),
            tags,
            updated_at: new Date().toISOString(),
          })
          .eq('id', editingNote.id)
          .select('*, subjects(subject_name, course_code, color_tag), case_digests(case_title, gr_number)')
          .single();

        if (error) throw error;
        if (updated) setActiveNote(updated as StudyNote);
        toast.success('Study note updated');
      } else {
        const newSubjectId = subjectId === 'none' ? null : (subjectId || null);
        const subjectNotes = notes.filter((n) => (n.subject_id ?? '__none__') === (newSubjectId ?? '__none__'));
        const maxSort = subjectNotes.length > 0 ? Math.max(...subjectNotes.map((n) => n.sort_order ?? 0)) : 0;
        const { data: inserted, error } = await supabase.from('study_notes').insert({
          user_id: user.id,
          title: title.trim(),
          content,
          subject_id: newSubjectId,
          case_digest_id: digestId === 'none' ? null : (digestId || null),
          tags,
          sort_order: maxSort + 1,
        }).select('*, subjects(subject_name, course_code, color_tag), case_digests(case_title, gr_number)').single();

        if (error) throw error;
        if (inserted) {
          setActiveNote(inserted as StudyNote);
          const insertedSubject = (inserted as StudyNote).subject_id || 'all';
          if (insertedSubject !== selectedSubject) setSelectedSubject(insertedSubject);
        }
        toast.success('Study note created');
      }

      setModalOpen(false);
      await fetchData();
    } catch (err: any) {
      toast.error('Error saving note: ' + err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteNoteId) return;
    try {
      const { error } = await supabase.from('study_notes').delete().eq('id', deleteNoteId);
      if (error) throw error;
      toast.success('Note deleted');
      setDeleteNoteId(null);
      if (activeNote?.id === deleteNoteId) {
        setActiveNote(null);
      }
      await fetchData();
    } catch (err: any) {
      toast.error('Failed to delete note: ' + err.message);
    }
  };

  const matchesFilters = (n: StudyNote) => {
    const q = searchQuery.toLowerCase();
    const matchesSearch =
      (n.title ?? "").toLowerCase().includes(q) ||
      (n.content ?? "").toLowerCase().includes(q) ||
      (n.tags && n.tags.some((t) => t.toLowerCase().includes(q)));
    const matchesSubject = selectedSubject === 'all' || n.subject_id === selectedSubject;
    return matchesSearch && matchesSubject;
  };

  const filteredNotes = notes.filter(matchesFilters);

  const subjectKeyOf = (n: StudyNote) => n.subject_id ?? '__none__';

  const groupedNotes = (() => {
    const groups = new Map<string, { key: string; label: string; color?: string | null; notes: StudyNote[] }>();
    for (const n of filteredNotes) {
      const key = subjectKeyOf(n);
      if (!groups.has(key)) {
        const subj = subjects.find((s) => s.id === n.subject_id) || n.subjects;
        groups.set(key, {
          key,
          label: subj ? (subj.subject_name || (subj as any).course_code || 'Subject') : 'General / No Subject',
          color: (subj as any)?.color_tag,
          notes: [],
        });
      }
      groups.get(key)!.notes.push(n);
    }
    // preserve subject order by subjects list, then general
    const ordered: { key: string; label: string; color?: string | null; notes: StudyNote[] }[] = [];
    for (const s of subjects) {
      const g = groups.get(s.id);
      if (g) { g.notes.sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0)); ordered.push(g); groups.delete(s.id); }
    }
    const general = groups.get('__none__');
    if (general) { general.notes.sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0)); ordered.push(general); groups.delete('__none__'); }
    for (const g of groups.values()) { g.notes.sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0)); ordered.push(g); }
    return ordered;
  })();

  // Expanded view navigation: follows the same order as the visible (grouped) list
  const visibleNotes = groupedNotes.flatMap((g) => g.notes);
  const activeNoteIndex = activeNote ? visibleNotes.findIndex((n) => n.id === activeNote.id) : -1;
  const canGoPrevNote = activeNoteIndex > 0;
  const canGoNextNote = activeNoteIndex >= 0 && activeNoteIndex < visibleNotes.length - 1;

  const goToAdjacentNote = (direction: 1 | -1) => {
    if (activeNoteIndex === -1) return;
    const next = visibleNotes[activeNoteIndex + direction];
    if (!next) return;
    keepExpandedRef.current = true;
    setActiveNote(next);
    syncActiveNoteIdParam(next.id);
  };

  const handleExpandedTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    touchStartXRef.current = e.touches[0]?.clientX ?? null;
  };

  const handleExpandedTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    const startX = touchStartXRef.current;
    touchStartXRef.current = null;
    if (startX == null) return;
    const deltaX = (e.changedTouches[0]?.clientX ?? startX) - startX;
    if (Math.abs(deltaX) < 60) return;
    goToAdjacentNote(deltaX < 0 ? 1 : -1);
  };

  const availableDigests = (() => {
    if (!subjectId || subjectId === 'none') return digests;
    return digests.filter((d) => d.subject_id === subjectId || d.id === digestId);
  })();

  useEffect(() => {
    if (noteIdParam) {
      const target = notes.find((n) => n.id === noteIdParam);
      if (target) {
        setActiveNote((prev) => (prev?.id === target.id ? prev : target));
        const targetSubject = target.subject_id || 'all';
        if (targetSubject !== selectedSubject) {
          setSelectedSubject(targetSubject);
        }
      } else if (!loading) {
        setActiveNote(null);
      }
      return;
    }

    if (filteredNotes.length === 0) {
      setActiveNote(null);
      return;
    }
    setActiveNote((prev) => {
      if (prev && filteredNotes.some((n) => n.id === prev.id)) return prev;
      return filteredNotes[0];
    });
  }, [notes, selectedSubject, searchQuery, noteIdParam, loading]);

  useEffect(() => {
    autoOpenedNoteIdRef.current = null;
  }, [noteIdParam]);

  useEffect(() => {
    if (viewMode !== 'grid' || !noteIdParam || loading) return;
    const target = notes.find((n) => n.id === noteIdParam);
    if (!target || autoOpenedNoteIdRef.current === noteIdParam) return;
    autoOpenedNoteIdRef.current = noteIdParam;
    openExpandedNote(target);
  }, [viewMode, noteIdParam, notes, loading]);

  const persistSubjectOrder = async (_subjectKey: string, orderedIds: string[]) => {
    if (reorderBusy) return;
    setReorderBusy(true);
    const updates = orderedIds.map((id, idx) => ({ id, sort_order: idx + 1 }));
    const previous = notes;
    setNotes((prev) => {
      const map = new Map(updates.map((u) => [u.id, u.sort_order]));
      return prev.map((n) => (map.has(n.id) ? { ...n, sort_order: map.get(n.id)! } : n));
    });
    try {
      const now = new Date().toISOString();
      const results = await Promise.all(
        updates.map((u) =>
          supabase.from('study_notes').update({ sort_order: u.sort_order, updated_at: now }).eq('id', u.id)
        )
      );
      const failed = results.find((r) => r.error);
      if (failed?.error) throw failed.error;
    } catch (err: any) {
      setNotes(previous);
      toast.error('Failed to reorder notes: ' + (err.message || err));
    } finally {
      setReorderBusy(false);
    }
  };

  const handleDropOnNote = async (targetId: string) => {
    const sourceId = draggingNoteId;
    setDraggingNoteId(null);
    setDragOverNoteId(null);
    if (!sourceId || sourceId === targetId) return;
    const source = notes.find((n) => n.id === sourceId);
    const target = notes.find((n) => n.id === targetId);
    if (!source || !target) return;
    const sKey = subjectKeyOf(source);
    const tKey = subjectKeyOf(target);
    if (sKey !== tKey) {
      toast.error('Notes can only be reordered within the same subject.');
      return;
    }
    // only allow reorder when operating on the full visible set for that subject to avoid surprising jumps
    const visibleGroup = groupedNotes.find((g) => g.key === sKey)?.notes || [];
    const allInSubject = notes.filter((n) => subjectKeyOf(n) === sKey);
    const base = (searchQuery.trim() || selectedSubject !== 'all')
      ? visibleGroup
      : [...allInSubject].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
    const fromIdx = base.findIndex((n) => n.id === sourceId);
    const toIdx = base.findIndex((n) => n.id === targetId);
    if (fromIdx === -1 || toIdx === -1) return;
    const ids = base.map((n) => n.id);
    const [moved] = ids.splice(fromIdx, 1);
    ids.splice(toIdx, 0, moved);
    // if reordering a filtered subset, merge new relative order back into full subject order
    let finalIds = ids;
    if (ids.length !== allInSubject.length) {
      const idSet = new Set(ids);
      const fullSorted = [...allInSubject].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0)).map((n) => n.id);
      const queue = [...ids];
      finalIds = fullSorted.map((id) => (idSet.has(id) ? queue.shift()! : id));
    }
    await persistSubjectOrder(sKey, finalIds);
  };

  const noteDragProps = (note: StudyNote) => ({
    draggable: !reorderBusy,
    onDragStart: (e: React.DragEvent<HTMLDivElement>) => {
      if (reorderBusy) return;
      setDraggingNoteId(note.id);
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', note.id);
    },
    onDragOver: (e: React.DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      if (draggingNoteId && dragOverNoteId !== note.id) setDragOverNoteId(note.id);
    },
    onDragEnter: (e: React.DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      if (draggingNoteId) setDragOverNoteId(note.id);
    },
    onDragLeave: (e: React.DragEvent<HTMLDivElement>) => {
      const related = e.relatedTarget as Node | null;
      if (related && (e.currentTarget as Node).contains(related)) return;
      setDragOverNoteId((id) => (id === note.id ? null : id));
    },
    onDrop: (e: React.DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      void handleDropOnNote(note.id);
    },
    onDragEnd: () => {
      setDraggingNoteId(null);
      setDragOverNoteId(null);
    },
  });

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12 print:p-0 print:m-0 print:w-full">
      {/* Header - Hidden during print */}
      <div className="print:hidden flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border pb-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl sm:text-3xl font-serif font-bold tracking-tight text-foreground">
              Study Notes & Outlines
            </h1>
            <Badge variant="outline" className="text-[10px] font-mono text-emerald-600 dark:text-emerald-400 border-emerald-500/30 bg-emerald-50/40 dark:bg-emerald-950/20">
              <ShieldCheck className="h-3 w-3 mr-1" />
              RLS Protected Storage
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            Author and organize law lecture notes, bar review pointers, and statutory distinctions without AI generation.
          </p>
        </div>
        <Button onClick={handleOpenCreate} className="self-start sm:self-auto font-medium">
          <Plus className="h-4 w-4 mr-1.5" />
          Create Note
        </Button>
      </div>

      {/* Filters - Hidden during print */}
      <div className="print:hidden flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search notes, doctrines, or legal tags..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-9"
          />
        </div>
        <Select value={selectedSubject} onValueChange={setSelectedSubject}>
          <SelectTrigger className="w-full sm:w-60">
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
        <div className="flex items-center gap-1 self-start sm:self-auto rounded-md border border-border p-1" role="group" aria-label="Notes layout">
          <Button
            type="button"
            size="sm"
            variant={viewMode === 'list' ? 'secondary' : 'ghost'}
            aria-pressed={viewMode === 'list'}
            aria-label="List view"
            title="List view"
            onClick={() => changeViewMode('list')}
            className="h-8 px-2.5"
          >
            <List className="h-4 w-4" />
            <span className="hidden sm:inline">List</span>
          </Button>
          <Button
            type="button"
            size="sm"
            variant={viewMode === 'grid' ? 'secondary' : 'ghost'}
            aria-pressed={viewMode === 'grid'}
            aria-label="Grid view"
            title="Grid view"
            onClick={() => changeViewMode('grid')}
            className="h-8 px-2.5"
          >
            <LayoutGrid className="h-4 w-4" />
            <span className="hidden sm:inline">Grid</span>
          </Button>
        </div>
      </div>

      {viewMode === 'list' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-5 space-y-3 print:hidden">
            {loading ? (
              <div className="space-y-3">
                {[1, 2, 3].map((n) => (
                  <Card key={n} className="animate-pulse h-28 bg-muted/30" />
                ))}
              </div>
            ) : filteredNotes.length === 0 ? (
              <EmptyState
                iconType="notes"
                title="No study notes found"
                description={
                  searchQuery || selectedSubject !== 'all'
                    ? 'No notes matched your search query or subject filter.'
                    : 'Capture lecture doctrines, statutory codal cross-references, and exam memory aids.'
                }
                actionLabel="Add Study Note"
                onAction={handleOpenCreate}
              />
            ) : (
              groupedNotes.map((group) => (
                <div key={group.key} className="space-y-2">
                  <div className="flex items-center gap-2 px-1 pt-1">
                    <Badge variant="outline" className="text-[10px] font-mono border-l-2 pl-1.5" style={{ borderLeftColor: group.color || '#8B1E1E' }}>
                      {group.label}
                    </Badge>
                    <span className="text-[10px] text-muted-foreground">{group.notes.length} note{group.notes.length === 1 ? '' : 's'}</span>
                    <span className="text-[10px] text-muted-foreground/70">drag to reorder within subject</span>
                  </div>
                  {group.notes.map((note) => {
                    const isSelected = activeNote?.id === note.id;
                    const isDragOver = dragOverNoteId === note.id;
                    return (
                      <Card
                        key={note.id}
                        {...noteDragProps(note)}
                        className={`transition-all border-border hover:shadow-xs ${isSelected ? 'ring-2 ring-primary border-primary bg-card' : 'bg-card/70'} ${isDragOver ? 'ring-2 ring-accent' : ''} ${draggingNoteId === note.id ? 'opacity-50' : ''} ${reorderBusy ? 'cursor-default' : 'cursor-grab active:cursor-grabbing'}`}
                        onClick={() => {
                          setActiveNote(note);
                          const noteSubject = note.subject_id || 'all';
                          if (noteSubject !== selectedSubject) setSelectedSubject(noteSubject);
                        }}
                      >
                        <CardHeader className="py-3 px-4">
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-start gap-2 flex-1 min-w-0">
                              <GripVertical className="h-4 w-4 mt-0.5 text-muted-foreground/60 shrink-0" />
                              <div className="space-y-0.5 flex-1 min-w-0">
                                <CardTitle className="font-serif text-base line-clamp-1">{note.title}</CardTitle>
                              </div>
                            </div>
                            <span className="text-[10px] font-mono text-muted-foreground shrink-0">{new Date(note.updated_at).toLocaleDateString()}</span>
                          </div>
                        </CardHeader>
                        <CardContent className="py-0 px-4 pb-3 text-xs text-muted-foreground">
                          <NoteContent value={note.content} preview />
                          {note.tags && note.tags.length > 0 && (
                            <div className="flex flex-wrap gap-1 mt-2">
                              {note.tags.map((t) => (
                                <span key={t} className="text-[10px] bg-muted px-1.5 py-0.5 rounded">#{t}</span>
                              ))}
                            </div>
                          )}
                        </CardContent>
                      </Card>
                    );
                  })}
                </div>
              ))
            )}
          </div>

          <div className="lg:col-span-7 print:col-span-12 print:w-full print:block">
            {activeNote ? (
              <Card className="border-border sticky top-20 shadow-xs print:static print:border-none print:shadow-none print:p-0 study-note-isolated-print">
                <CardHeader className="border-b border-border/70 pb-4 print:pb-2 print:border-b-2 print:border-black">
                  <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                    {activeNote.subjects && (
                      <Badge variant="outline" className="font-mono text-xs min-w-0 max-w-full whitespace-normal break-words print:border-black print:text-black">
                        {activeNote.subjects.subject_name}
                      </Badge>
                    )}

                    <div className="ml-auto flex items-center gap-1 shrink-0 print:hidden">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setNoteExpanded((prev) => !prev)}
                        className="text-xs h-8"
                        title="Expand screen size"
                        aria-label="Expand fullscreen view"
                        data-testid="expand-note-view"
                      >
                        {noteExpanded ? (
                          <>
                            <Minimize2 className="h-3.5 w-3.5 mr-1" />
                            Collapse
                          </>
                        ) : (
                          <>
                            <Maximize2 className="h-3.5 w-3.5 mr-1" />
                            Expand
                          </>
                        )}
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={handleExportNote}
                        disabled={exportingNote}
                        className="text-xs h-8"
                        title="Download note as Markdown"
                      >
                        <Download className="h-3.5 w-3.5 mr-1 text-accent" />
                        Download .md
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => window.print()}
                        className="text-xs h-8"
                        title="Print Note (Isolated Print View)"
                      >
                        <Printer className="h-3.5 w-3.5 mr-1" />
                        Print Note
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => handleOpenEdit(activeNote)}
                        className="h-8 w-8 text-muted-foreground hover:text-foreground"
                        title="Edit Note"
                      >
                        <Edit2 className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => setDeleteNoteId(activeNote.id)}
                        className="h-8 w-8 text-muted-foreground hover:text-destructive"
                        title="Delete Note"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>

                    <div className="w-full min-w-0 space-y-1">
                      <CardTitle className="font-semibold min-w-0 break-words font-serif text-2xl tracking-tight print:text-2xl print:text-black">
                        {activeNote.title}
                      </CardTitle>
                      <div className="text-xs font-mono text-muted-foreground print:text-black/70 flex flex-wrap items-center gap-x-3 gap-y-0.5">
                        <span>Last updated: {new Date(activeNote.updated_at).toLocaleDateString()}</span>
                        {activeNote.case_digests && (
                          <span>&bull; Linked Case: {activeNote.case_digests.case_title}</span>
                        )}
                      </div>
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="p-6 print:p-0 print:pt-4">
                  <NoteContent value={activeNote.content} />

                  {activeNote.tags && activeNote.tags.length > 0 && (
                    <div className="mt-8 pt-4 border-t border-border print:border-black/30 flex flex-wrap gap-1.5">
                      {activeNote.tags.map((t) => (
                        <Badge key={t} variant="secondary" className="text-xs print:border print:border-black print:text-black print:bg-white">
                          <Tag className="h-3 w-3 mr-1" />
                          {t}
                        </Badge>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            ) : (
              <Card className="p-12 text-center border-dashed print:hidden">
                <p className="text-sm text-muted-foreground">Select a note to read or edit its contents.</p>
              </Card>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-4 print:hidden">
          {loading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <Card key={n} className="animate-pulse h-52 bg-muted/30" />
              ))}
            </div>
          ) : filteredNotes.length === 0 ? (
            <EmptyState
              iconType="notes"
              title="No study notes found"
              description={
                searchQuery || selectedSubject !== 'all'
                  ? 'No notes matched your search query or subject filter.'
                  : 'Capture lecture doctrines, statutory codal cross-references, and exam memory aids.'
              }
              actionLabel="Add Study Note"
              onAction={handleOpenCreate}
            />
          ) : (
            groupedNotes.map((group) => (
              <section key={group.key} className="space-y-3">
                <div className="flex items-center gap-2 px-1 pt-1">
                  <Badge variant="outline" className="text-[10px] font-mono border-l-2 pl-1.5" style={{ borderLeftColor: group.color || '#8B1E1E' }}>
                    {group.label}
                  </Badge>
                  <span className="text-[10px] text-muted-foreground">{group.notes.length} note{group.notes.length === 1 ? '' : 's'}</span>
                  <span className="text-[10px] text-muted-foreground/70">click a tile to expand • drag to reorder</span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                  {group.notes.map((note) => {
                    const isDragOver = dragOverNoteId === note.id;
                    const isSelected = activeNote?.id === note.id;
                    return (
                      <Card
                        key={note.id}
                        {...noteDragProps(note)}
                        role="button"
                        tabIndex={0}
                        aria-label={`Open note ${note.title}`}
                        onClick={() => openExpandedNote(note)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            openExpandedNote(note);
                          }
                        }}
                        className={`h-full flex flex-col border-border hover:shadow-md transition-shadow cursor-pointer ${isSelected ? 'ring-2 ring-primary border-primary' : ''} ${isDragOver ? 'ring-2 ring-accent' : ''} ${draggingNoteId === note.id ? 'opacity-50' : ''}`}
                      >
                        <div className="h-1.5 w-full rounded-t-xl" style={{ backgroundColor: group.color || '#8B1E1E' }} />
                        <CardHeader className="pb-2">
                          <div className="flex items-start justify-between gap-2">
                            <CardTitle className="font-serif text-base line-clamp-2 break-words min-w-0">{note.title}</CardTitle>
                            <span className="text-[10px] font-mono text-muted-foreground shrink-0">{new Date(note.updated_at).toLocaleDateString()}</span>
                          </div>
                        </CardHeader>
                        <CardContent className="flex-1 pt-0 pb-3 text-xs text-muted-foreground">
                          <NoteContent value={note.content} preview />
                          {note.tags && note.tags.length > 0 && (
                            <div className="flex flex-wrap gap-1 mt-2">
                              {note.tags.slice(0, 4).map((t) => (
                                <span key={t} className="text-[10px] bg-muted px-1.5 py-0.5 rounded">#{t}</span>
                              ))}
                              {note.tags.length > 4 && (
                                <span className="text-[10px] text-muted-foreground">+{note.tags.length - 4}</span>
                              )}
                            </div>
                          )}
                        </CardContent>
                      </Card>
                    );
                  })}
                </div>
              </section>
            ))
          )}
        </div>
      )}

      {viewMode === 'grid' && activeNote && (
        <Card className="hidden print:block study-note-isolated-print border-none shadow-none">
          <CardHeader className="pb-4 border-b border-black">
            {activeNote.subjects && (
              <Badge variant="outline" className="font-mono text-xs w-fit print:border-black print:text-black">
                {activeNote.subjects.subject_name}
              </Badge>
            )}
            <CardTitle className="font-serif text-2xl tracking-tight print:text-black">
              {activeNote.title}
            </CardTitle>
            <div className="text-xs font-mono text-black/70 flex flex-wrap items-center gap-x-3 gap-y-0.5">
              <span>Last updated: {new Date(activeNote.updated_at).toLocaleDateString()}</span>
              {activeNote.case_digests && <span>&bull; Linked Case: {activeNote.case_digests.case_title}</span>}
            </div>
          </CardHeader>
          <CardContent className="pt-4">
            <NoteContent value={activeNote.content} />
            {activeNote.tags && activeNote.tags.length > 0 && (
              <div className="mt-6 pt-4 border-t border-black/30 flex flex-wrap gap-1.5">
                {activeNote.tags.map((t) => (
                  <Badge key={t} variant="secondary" className="text-xs print:border print:border-black print:text-black print:bg-white">
                    <Tag className="h-3 w-3 mr-1" />
                    {t}
                  </Badge>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Create / Edit Modal */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="max-w-[calc(100%-2rem)] md:max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="font-serif text-xl">
              {editingNote ? 'Edit Study Note' : 'Create Study Note'}
            </DialogTitle>
            <DialogDescription className="text-xs">
              Record outlines, case distinctions, or statutory summaries in your own words.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSave} className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="noteTitle">Note Title *</Label>
              <Input
                id="noteTitle"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Requisites of Judicial Review (Constitutional Law)"
                required
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Associated Subject</Label>
                <Select value={subjectId} onValueChange={handleSubjectChange}>
                  <SelectTrigger>
                    <SelectValue placeholder="Choose subject" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">-- General / No Subject --</SelectItem>
                    {subjects.map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        {s.subject_name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label>Associated Case Digest (Optional)</Label>
                <Select value={digestId} onValueChange={setDigestId}>
                  <SelectTrigger>
                    <SelectValue placeholder={subjectId && subjectId !== 'none' ? 'Link to case digest (filtered by subject)' : 'Link to case digest'} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">-- None --</SelectItem>
                    {availableDigests.map((d) => (
                      <SelectItem key={d.id} value={d.id}>
                        {d.case_title}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="noteContent">Note Content *</Label>
              <RichTextEditor
                value={content}
                onChange={setContent}
                placeholder="Detailed explanations, articles, numbered requisites..."
                editorClassName="[&_.ql-editor]:min-h-[16rem]"
              />
            </div>

            {/* Tags */}
            <div className="space-y-2">
              <Label>Tags</Label>
              <div className="flex gap-2">
                <Input
                  value={tagInput}
                  onChange={(e) => setTagInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddTag();
                    }
                  }}
                  placeholder="Type tag and press Add"
                  className="flex-1"
                />
                <Button type="button" variant="outline" size="sm" onClick={handleAddTag}>
                  Add
                </Button>
              </div>
              {tags.length > 0 && (
                <div className="flex flex-wrap gap-1 pt-1">
                  {tags.map((t) => (
                    <Badge key={t} variant="secondary" className="text-xs gap-1">
                      {t}
                      <button type="button" onClick={() => handleRemoveTag(t)}>
                        &times;
                      </button>
                    </Badge>
                  ))}
                </div>
              )}
            </div>

            <DialogFooter className="pt-4 border-t border-border">
              <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? 'Saving...' : editingNote ? 'Update Note' : 'Create Note'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Expanded Note View */}
      <Dialog open={noteExpanded && !!activeNote} onOpenChange={setNoteExpanded}>
        <DialogContent
          ref={expandedContentRef}
          onTouchStart={handleExpandedTouchStart}
          onTouchEnd={handleExpandedTouchEnd}
          className="max-w-[calc(100%-2rem)] md:max-w-6xl w-[95vw] max-h-[90vh] overflow-y-auto"
        >
          <DialogHeader>
            <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
              {activeNote?.subjects && (
                <Badge variant="outline" className="font-mono text-xs min-w-0 max-w-full whitespace-normal break-words shrink-0">
                  {activeNote.subjects.subject_name}
                </Badge>
              )}
              <div
                className="ml-auto flex flex-wrap items-center justify-end gap-1.5 pr-6 print:hidden"
                data-testid="expanded-note-nav"
              >
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => goToAdjacentNote(-1)}
                  disabled={!canGoPrevNote}
                  className="text-xs h-8 px-2"
                  title="Previous note (swipe right)"
                  aria-label="Previous note"
                  data-testid="prev-note-view"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </Button>
                <span className="text-[10px] font-mono text-muted-foreground tabular-nums">
                  {activeNoteIndex >= 0 ? `${activeNoteIndex + 1}/${visibleNotes.length}` : ''}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => goToAdjacentNote(1)}
                  disabled={!canGoNextNote}
                  className="text-xs h-8 px-2"
                  title="Next note (swipe left)"
                  aria-label="Next note"
                  data-testid="next-note-view"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleExportNote}
                  disabled={exportingNote}
                  className="text-xs h-8"
                  title="Download note as Markdown"
                  aria-label="Download note"
                >
                  <Download className="h-3.5 w-3.5 mr-1 text-accent" />
                  Download
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handlePrintNote}
                  className="text-xs h-8"
                  title="Print note"
                  aria-label="Print note"
                >
                  <Printer className="h-3.5 w-3.5 mr-1" />
                  Print
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => { if (activeNote) { setNoteExpanded(false); handleOpenEdit(activeNote); } }}
                  className="h-8 w-8 text-muted-foreground hover:text-foreground"
                  title="Edit note"
                  aria-label="Edit note"
                >
                  <Edit2 className="h-4 w-4" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => { if (activeNote) { setNoteExpanded(false); setDeleteNoteId(activeNote.id); } }}
                  className="h-8 w-8 text-muted-foreground hover:text-destructive"
                  title="Delete note"
                  aria-label="Delete note"
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setNoteExpanded(false)}
                  className="text-xs h-8"
                  aria-label="Collapse fullscreen view"
                  title="Collapse screen size"
                >
                  <Minimize2 className="h-3.5 w-3.5 mr-1" />
                  Collapse
                </Button>
              </div>
              <div className="w-full min-w-0 space-y-1">
                <DialogTitle className="min-w-0 break-words font-serif text-2xl tracking-tight">
                  {activeNote?.title}
                </DialogTitle>
                <DialogDescription className="text-xs font-mono">
                  Last updated: {activeNote ? new Date(activeNote.updated_at).toLocaleDateString() : ''}
                  {activeNote?.case_digests ? ` • Linked Case: ${activeNote.case_digests.case_title}` : ''}
                  {visibleNotes.length > 1 && (
                    <span className="block text-[10px] text-muted-foreground/70 mt-0.5">
                      Swipe left or right, or use the arrows, to move between notes
                    </span>
                  )}
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>
          <NoteContent value={activeNote?.content} />
          {activeNote?.tags && activeNote.tags.length > 0 && (
            <div className="mt-6 pt-4 border-t border-border flex flex-wrap gap-1.5">
              {activeNote.tags.map((t) => (
                <Badge key={t} variant="secondary" className="text-xs">
                  <Tag className="h-3 w-3 mr-1" />
                  {t}
                </Badge>
              ))}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation */}
      <AlertDialog open={!!deleteNoteId} onOpenChange={(open) => !open && setDeleteNoteId(null)}>
        <AlertDialogContent className="max-w-[calc(100%-2rem)] md:max-w-lg">
          <AlertDialogHeader>
            <AlertDialogTitle className="font-serif">Delete Study Note?</AlertDialogTitle>
            <AlertDialogDescription className="text-sm">
              Are you sure you want to delete this study note?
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
