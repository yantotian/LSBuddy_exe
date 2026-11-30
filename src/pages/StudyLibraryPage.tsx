import { useState, useEffect, useRef } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { fetchSubjects, supabase } from '@/db/client';
import { runOcr } from '@/utils/ocrClient';
import type { StudyDocument, Subject, CaseDigest, LegalMaxim } from '@/types/database';
import { Card, CardContent, CardHeader, CardTitle, CardFooter } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { EmptyState } from '@/components/common/EmptyState';
import {
  PHILIPPINE_LEGAL_PAPERS_CATALOG,
} from '@/utils/googleScholar';
import { isSafeUrl, safeHref } from '@/utils/safeUrl';
import { downloadText } from '@/utils/fileExport';
import { isImageFile, resizeImageFile } from '@/utils/imageResize';
import { toast } from 'sonner';
import {
  FolderOpen,
  Plus,
  Search,
  ExternalLink,
  Trash2,
  Edit2,
  Link as LinkIcon,
  CheckCircle2,
  ScanText,
  CloudUpload,
  HardDriveDownload,
  FileCheck2,
  Loader2,
  Copy,
  Maximize2,
  Minimize2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';

export default function StudyLibraryPage() {
  const { user } = useAuth();

  const [documents, setDocuments] = useState<StudyDocument[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [userDigests, setUserDigests] = useState<CaseDigest[]>([]);
  const [maxims, setMaxims] = useState<LegalMaxim[]>([]);
  const [loading, setLoading] = useState(true);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedType, setSelectedType] = useState('all');
  const [maximSearchQuery, setMaximSearchQuery] = useState('');

  // Resource Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingDoc, setEditingDoc] = useState<StudyDocument | null>(null);
  const [title, setTitle] = useState('');
  const [documentType, setDocumentType] = useState<StudyDocument['document_type']>('outline');
  const [subjectId, setSubjectId] = useState('');
  const [externalUrl, setExternalUrl] = useState('');
  const [notes, setNotes] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);

  // View document details state
  const [viewingDoc, setViewingDoc] = useState<StudyDocument | null>(null);
  const [viewingFileUrl, setViewingFileUrl] = useState<string | null>(null);
  const [viewingFileLoading, setViewingFileLoading] = useState(false);
  const [pdfExpanded, setPdfExpanded] = useState(false);
const [fileZoom, setFileZoom] = useState(1);
  const [deleteDocId, setDeleteDocId] = useState<string | null>(null);

  // Legal Maxims state
  const [maximModalOpen, setMaximModalOpen] = useState(false);
  const [editingMaxim, setEditingMaxim] = useState<LegalMaxim | null>(null);
  const [maximText, setMaximText] = useState('');
  const [maximMeaning, setMaximMeaning] = useState('');
  const [maximSource, setMaximSource] = useState('');
  const [maximNotes, setMaximNotes] = useState('');
  const [maximSubjectId, setMaximSubjectId] = useState('');
  const [maximSaving, setMaximSaving] = useState(false);
  const [deleteMaximId, setDeleteMaximId] = useState<string | null>(null);
  const [viewingMaxim, setViewingMaxim] = useState<LegalMaxim | null>(null);

    // OCR Modal State
  const [ocrModalOpen, setOcrModalOpen] = useState(false);
  const [ocrLoading, setOcrLoading] = useState(false);
  const [ocrImageUrl, setOcrImageUrl] = useState('');
  const [ocrExtractedText, setOcrExtractedText] = useState('');
  const [ocrTargetSubjectId, setOcrTargetSubjectId] = useState('');
  const [ocrNoteTitle, setOcrNoteTitle] = useState('');
  const [ocrSavingNote, setOcrSavingNote] = useState(false);
  const [ocrImagePreviewUrl, setOcrImagePreviewUrl] = useState<string | null>(null);
  const ocrFileInputRef = useRef<HTMLInputElement>(null);
  const safeOcrImagePreviewUrl = ocrImagePreviewUrl && ocrImagePreviewUrl.startsWith('blob:')
    ? ocrImagePreviewUrl
    : null;

  // Local backup modal state
  const [backupModalOpen, setBackupModalOpen] = useState(false);
  const [backupMarkdown, setBackupMarkdown] = useState('');

  const fetchData = async () => {
    if (!user) return;
    setLoading(true);
    try {
      // Two sequential batches of two: peak backend concurrency is 2 (free-tier memory).
      const [sData, dData] = await Promise.all([
        fetchSubjects(user.id),
        supabase
          .from('study_documents')
          .select('*, subjects(subject_name, course_code, color_tag)')
          .eq('user_id', user.id)
          .order('created_at', { ascending: false }),
      ]);
      const [userCases, mData] = await Promise.all([
        supabase
          .from('case_digests')
          .select('id, case_title, gr_number, ponente, area_of_law, decision_date, court, doctrine, facts, ratio_decidendi, updated_at, subjects(subject_name, course_code)')
          .eq('user_id', user.id)
          .order('updated_at', { ascending: false }),
        supabase
          .from('legal_maxims')
          .select('*')
          .eq('user_id', user.id)
          .order('maxim', { ascending: true }),
      ]);

      if (dData.error) throw dData.error;
      setSubjects(sData.data || []);
      setDocuments(dData.data || []);
      setUserDigests((userCases.data as CaseDigest[]) || []);
      setMaxims((mData.data as LegalMaxim[]) || []);
    } catch (err: any) {
      toast.error('Failed to load study library: ' + err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [user]);

  useEffect(() => {
    setPdfExpanded(false);
setFileZoom(1);
    if (!viewingDoc?.file_path) {
      if (viewingFileUrl) URL.revokeObjectURL(viewingFileUrl);
      setViewingFileUrl(null);
      setViewingFileLoading(false);
      return;
    }
    let active = true;
    setViewingFileLoading(true);
    setViewingFileUrl(null);
    supabase.storage
      .from('study_attachments')
      .download(viewingDoc.file_path)
      .then(({ data, error }) => {
        if (!active) return;
        if (error || !data) {
          toast.error('Failed to load file: ' + (error?.message || 'Unknown error'));
          setViewingFileUrl(null);
          return;
        }
        const blob = data.type ? data : new Blob([data], { type: viewingDoc.file_type || 'application/octet-stream' });
        const url = URL.createObjectURL(blob);
        setViewingFileUrl(url);
      })
      .finally(() => {
        if (active) setViewingFileLoading(false);
      });
    return () => {
      active = false;
    };
  }, [viewingDoc?.id]);

  useEffect(() => {
    return () => {
      if (viewingFileUrl) URL.revokeObjectURL(viewingFileUrl);
    };
  }, [viewingFileUrl]);

  const handleOpenCreate = () => {
    setEditingDoc(null);
    setTitle('');
    setDocumentType('outline');
    setSubjectId('');
    setExternalUrl('');
    setNotes('');
    setSelectedFile(null);
    setModalOpen(true);
  };

  const handleOpenEdit = (doc: StudyDocument) => {
    setEditingDoc(doc);
    setTitle(doc.title);
    setDocumentType(doc.document_type);
    setSubjectId(doc.subject_id || '');
    setExternalUrl(doc.external_url || '');
    setNotes(doc.notes || '');
    setSelectedFile(null);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      toast.error('Title is required');
      return;
    }
    if (externalUrl.trim() && !isSafeUrl(externalUrl)) {
      toast.error('Resource URL must start with http:// or https://');
      return;
    }
    if (!user) return;

    setSaving(true);
    try {
      let uploadedPath: string | null = editingDoc?.file_path || null;
      let uploadedType: string | null = editingDoc?.file_type || null;
      let uploadedSize: number | null = editingDoc?.file_size || null;

      if (selectedFile) {
        const objectPath = `${user.id}/study_resources/${Date.now()}_${selectedFile.name}`;
        const { data: uploadData, error: uploadErr } = await supabase.storage
          .from('study_attachments')
          .upload(objectPath, selectedFile, { upsert: true });
        if (uploadErr) throw uploadErr;
        uploadedPath = uploadData?.path || objectPath;
        uploadedType = selectedFile.type || null;
        uploadedSize = selectedFile.size;
      }

      if (editingDoc) {
        const { error } = await supabase
          .from('study_documents')
          .update({
            title: title.trim(),
            document_type: documentType,
            subject_id: subjectId === 'none' ? null : (subjectId || null),
            external_url: externalUrl.trim() || null,
            notes: notes.trim() || null,
            file_path: uploadedPath,
            file_type: uploadedType,
            file_size: uploadedSize,
            updated_at: new Date().toISOString(),
          })
          .eq('id', editingDoc.id);

        if (error) throw error;
        toast.success('Document updated');
      } else {
        const { error } = await supabase.from('study_documents').insert({
          user_id: user.id,
          title: title.trim(),
          document_type: documentType,
          subject_id: subjectId === 'none' ? null : (subjectId || null),
          external_url: externalUrl.trim() || null,
          notes: notes.trim() || null,
          file_path: uploadedPath,
          file_type: uploadedType,
          file_size: uploadedSize,
        });

        if (error) throw error;
        toast.success('Document recorded');
      }

      setSelectedFile(null);
      setModalOpen(false);
      await fetchData();
    } catch (err: any) {
      toast.error('Error saving document: ' + err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteDocId) return;
    try {
      const { error } = await supabase.from('study_documents').delete().eq('id', deleteDocId);
      if (error) throw error;
      toast.success('Document entry removed');
      setDeleteDocId(null);
      setDocuments((prev) => prev.filter((d) => d.id !== deleteDocId));
    } catch (err: any) {
      toast.error('Failed to delete document: ' + err.message);
    }
  };

  const handleOpenCreateMaxim = () => {
    setEditingMaxim(null);
    setMaximText('');
    setMaximMeaning('');
    setMaximSource('');
    setMaximNotes('');
    setMaximSubjectId('');
    setMaximModalOpen(true);
  };

  const handleOpenEditMaxim = (m: LegalMaxim) => {
    setEditingMaxim(m);
    setMaximText(m.maxim);
    setMaximMeaning(m.meaning || '');
    setMaximSource(m.source || '');
    setMaximNotes(m.notes || '');
    setMaximSubjectId(m.subject_id || '');
    setMaximModalOpen(true);
  };

  const handleSaveMaxim = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!maximText.trim()) {
      toast.error('Maxim is required');
      return;
    }
    if (!user) return;
    setMaximSaving(true);
    try {
      if (editingMaxim) {
        const { error } = await supabase
          .from('legal_maxims')
          .update({
            maxim: maximText.trim(),
            meaning: maximMeaning.trim() || null,
            source: maximSource.trim() || null,
            notes: maximNotes.trim() || null,
            subject_id: maximSubjectId === 'none' ? null : (maximSubjectId || null),
            updated_at: new Date().toISOString(),
          })
          .eq('id', editingMaxim.id);
        if (error) throw error;
        toast.success('Legal maxim updated');
      } else {
        const { error } = await supabase.from('legal_maxims').insert({
          user_id: user.id,
          maxim: maximText.trim(),
          meaning: maximMeaning.trim() || null,
          source: maximSource.trim() || null,
          notes: maximNotes.trim() || null,
          subject_id: maximSubjectId === 'none' ? null : (maximSubjectId || null),
        });
        if (error) throw error;
        toast.success('Legal maxim added');
      }
      setMaximModalOpen(false);
      await fetchData();
    } catch (err: any) {
      toast.error('Error saving legal maxim: ' + err.message);
    } finally {
      setMaximSaving(false);
    }
  };

  const handleDeleteMaxim = async () => {
    if (!deleteMaximId) return;
    try {
      const { error } = await supabase.from('legal_maxims').delete().eq('id', deleteMaximId);
      if (error) throw error;
      toast.success('Legal maxim removed');
      setDeleteMaximId(null);
      setMaxims((prev) => prev.filter((m) => m.id !== deleteMaximId));
    } catch (err: any) {
      toast.error('Failed to delete legal maxim: ' + err.message);
    }
  };

  const filteredMaxims = maxims.filter((m) => {
    const q = maximSearchQuery.toLowerCase();
    return (
      (m.maxim ?? '').toLowerCase().includes(q) ||
      (m.meaning && m.meaning.toLowerCase().includes(q)) ||
      (m.source && m.source.toLowerCase().includes(q)) ||
      (m.notes && m.notes.toLowerCase().includes(q))
    );
  });


  // OCR Processing Handler
  const handleOcrFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 5 * 1024 * 1024) {
      toast.error('File size exceeds 5MB limit');
      return;
    }

    const allowedPreviewMimeTypes = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
    if (!allowedPreviewMimeTypes.has(file.type)) {
      toast.error('Unsupported image type. Please upload PNG, JPEG, WEBP, or GIF.');
      return;
    }

    let ocrFile = file;
    if (isImageFile(file)) {
      ocrFile = await resizeImageFile(file);
      setOcrImagePreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return URL.createObjectURL(ocrFile);
      });
    }
    setOcrLoading(true);
    setOcrExtractedText('');

    try {
      const reader = new FileReader();
      reader.onload = async () => {
        const base64Image = reader.result as string;
        try {
          const { text } = await runOcr({ base64Image, language: 'eng', isTable: false });
          if (!text.trim()) {
            toast.warning('OCR completed, but no readable text was detected.');
          } else {
            toast.success('Text extracted successfully from scanned page!');
            setOcrExtractedText(text);
            if (!ocrNoteTitle) {
              setOcrNoteTitle(`Case Extract: ${file.name.replace(/\.[^/.]+$/, '')}`);
            }
          }
        } catch (callErr: any) {
          toast.error('OCR Extraction failed: ' + callErr.message);
        } finally {
          setOcrLoading(false);
        }
      };
      reader.readAsDataURL(ocrFile);
    } catch (err: any) {
      toast.error('Error reading file: ' + err.message);
      setOcrLoading(false);
    }
  };

  const handleOcrUrlSubmit = async () => {
    if (!ocrImageUrl.trim()) {
      toast.error('Please enter a public image or PDF URL');
      return;
    }

    setOcrImagePreviewUrl(null);
    setOcrLoading(true);
    setOcrExtractedText('');
    try {
      const { text } = await runOcr({ imageUrl: ocrImageUrl.trim(), language: 'eng' });
      if (!text.trim()) {
        toast.warning('No readable text detected from the specified URL.');
      } else {
        toast.success('Text extracted successfully!');
        setOcrExtractedText(text);
        if (!ocrNoteTitle) {
          setOcrNoteTitle('Extracted Case Notes (OCR)');
        }
      }
    } catch (err: any) {
      toast.error('OCR Extraction failed: ' + err.message);
    } finally {
      setOcrLoading(false);
    }
  };

  const handleSaveOcrAsStudyNote = async () => {
    if (!ocrExtractedText.trim()) {
      toast.error('No extracted text to save');
      return;
    }
    if (!ocrNoteTitle.trim()) {
      toast.error('Please enter a note title');
      return;
    }
    if (!user) return;

    setOcrSavingNote(true);
    try {
      const { error } = await supabase.from('study_notes').insert({
        user_id: user.id,
        title: ocrNoteTitle.trim(),
        content: ocrExtractedText.trim(),
        subject_id: ocrTargetSubjectId || null,
        note_type: 'case_brief',
        tags: ['OCR Scanned', 'Case Notes', 'Philippine Law'],
      });

      if (error) throw error;
      toast.success('Extracted text saved directly into your Study Notes!');
      setOcrModalOpen(false);
      setOcrExtractedText('');
      setOcrNoteTitle('');
    } catch (err: any) {
      toast.error('Failed to save study note: ' + err.message);
    } finally {
      setOcrSavingNote(false);
    }
  };

  // Local backup: compile everything into a Markdown snapshot on the device.
  const buildBackupMarkdown = () => {
    return [
      '# LexStudious PH - Jurisprudence & Case Digest Backup',
      `Backup Date: ${new Date().toLocaleString()}`,
      `Account: ${user?.email || 'Authenticated Law Student'}`,
      '',
      '## 1. Saved Case Digests',
      ...userDigests.map((cd, idx) => `
### ${idx + 1}. ${cd.case_title}
- **G.R. Number**: ${cd.gr_number || 'N/A'}
- **Ponente**: ${cd.ponente || 'Unspecified'}
- **Area of Law**: ${cd.area_of_law || 'General'}
- **Decision Date**: ${cd.decision_date || 'N/A'}
- **Court**: ${cd.court || 'Supreme Court of the Philippines'}
- **Doctrine**:
> ${cd.doctrine || 'No doctrine recorded.'}

**Material Facts**:
${cd.facts || 'No facts recorded.'}

**Issue & Ratio Decidendi**:
${cd.ratio_decidendi || 'No ratio recorded.'}
---`),
      '',
      '## 2. Study Library Resources & Outlines',
      ...documents.map((doc, idx) => `
### ${idx + 1}. ${doc.title} (${doc.document_type})
- **Link**: ${doc.external_url || 'N/A'}
- **Notes**: ${doc.notes || 'None'}
---`),
      '',
      '## 3. Official Philippine Legal Citations Catalog',
      ...PHILIPPINE_LEGAL_PAPERS_CATALOG.map((p, idx) => `
${idx + 1}. **${p.title}** (${p.grNumber || 'SC'})
- Portal: ${p.sourcePortalName} (${p.sourceUrl})
- Doctrine: ${p.doctrine}
`),
    ].join('\n');
  };

  const handleOpenBackup = () => {
    setBackupMarkdown(buildBackupMarkdown());
    setBackupModalOpen(true);
  };

  const handleDownloadLocalBackup = () => {
    if (!backupMarkdown) return;
    const fileName = `LexStudious_Jurisprudence_Backup_${new Date().toISOString().slice(0, 10)}.md`;
    downloadText(fileName, backupMarkdown, 'text/markdown;charset=utf-8');
    toast.success('Backup file downloaded to your device!');
  };


  // Filtered resources
  const filteredDocs = documents.filter((doc) => {
    const matchesSearch =
      (doc.title ?? "").toLowerCase().includes(searchQuery.toLowerCase()) ||
      (doc.notes && doc.notes.toLowerCase().includes(searchQuery.toLowerCase()));

    const matchesType = selectedType === 'all' || doc.document_type === selectedType;

    return matchesSearch && matchesType;
  });


  return (
    <div className="space-y-8 max-w-7xl mx-auto pb-12">
      {/* Hero header */}
      <section className="relative overflow-hidden rounded-3xl border border-border bg-gradient-to-br from-card via-card to-muted/40 px-6 py-7 sm:px-8 sm:py-9 shadow-sm">
        <div className="absolute inset-0 pointer-events-none opacity-60 [mask-image:radial-gradient(circle_at_80%_20%,black,transparent_60%)]">
          <div className="h-full w-full bg-[radial-gradient(circle_at_20%_80%,hsl(var(--accent)/0.12),transparent_55%)]" />
        </div>
        <div className="relative flex flex-col lg:flex-row lg:items-end lg:justify-between gap-6">
          <div className="max-w-2xl space-y-3">
            <span className="inline-flex items-center gap-2 text-[11px] font-mono uppercase tracking-[0.32em] text-accent font-bold">
              <FolderOpen className="h-3.5 w-3.5" /> Study Library
            </span>
            <h1 className="font-serif text-3xl sm:text-4xl font-bold tracking-tight text-foreground leading-tight">
              Every outline, syllabus, and reference in one place.
            </h1>
            <p className="text-sm text-muted-foreground leading-relaxed">
              Keep your reading compendiums, course syllabi, and juridical authorities organized.
              Scan documents with OCR, download a full backup, and pull them up before class or review.
            </p>
            <div className="flex flex-wrap gap-3 pt-2">
              <div className="rounded-xl border border-border bg-background/70 backdrop-blur px-4 py-3 min-w-[110px]">
                <div className="font-serif text-2xl font-bold">{documents.length}</div>
                <div className="text-[11px] font-mono text-muted-foreground uppercase tracking-wide">Resources</div>
              </div>
              <div className="rounded-xl border border-border bg-background/70 backdrop-blur px-4 py-3 min-w-[110px]">
                <div className="font-serif text-2xl font-bold">{subjects.length}</div>
                <div className="text-[11px] font-mono text-muted-foreground uppercase tracking-wide">Subjects</div>
              </div>
              <div className="rounded-xl border border-border bg-background/70 backdrop-blur px-4 py-3 min-w-[110px]">
                <div className="font-serif text-2xl font-bold">{userDigests.length}</div>
                <div className="text-[11px] font-mono text-muted-foreground uppercase tracking-wide">Digests</div>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 self-start lg:self-end">
            <Button
              variant="outline"
              onClick={() => setOcrModalOpen(true)}
              className="font-medium text-xs border-accent/40 text-accent hover:bg-accent/10"
            >
              <ScanText className="h-3.5 w-3.5 mr-1.5" />
              OCR Document
            </Button>

            <Button
              variant="outline"
              onClick={handleOpenBackup}
              className="font-medium text-xs border-border"
            >
              <CloudUpload className="h-3.5 w-3.5 mr-1.5" />
              Backup
            </Button>

            <Button onClick={handleOpenCreate} className="font-medium text-xs">
              <Plus className="h-3.5 w-3.5 mr-1.5" />
              Add Resource
            </Button>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6 items-start">
      <section className="space-y-6 xl:col-span-2">
        <header className="flex flex-col gap-1">
          <span className="text-xs font-mono uppercase tracking-[0.25em] text-accent font-semibold">Library</span>
          <h2 className="font-serif text-2xl font-bold tracking-tight flex items-center gap-2">
            <FolderOpen className="h-5 w-5 text-accent" />
            My Study Resources
            <span className="ml-2 inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-mono font-semibold bg-muted text-foreground border border-border">
              {documents.length}
            </span>
          </h2>
        </header>
          {/* Filters */}
          <div className="rounded-2xl border border-border bg-card/80 backdrop-blur-sm p-4 sm:p-5 shadow-xs">
            <div className="mb-3 flex items-center justify-between">
              <span className="text-xs font-mono uppercase tracking-wider text-muted-foreground">Filter resources</span>
              {(searchQuery || selectedType !== 'all') && (
                <button
                  type="button"
                  onClick={() => { setSearchQuery(''); setSelectedType('all'); }}
                  className="text-[11px] font-mono text-accent hover:underline"
                >
                  Clear all
                </button>
              )}
            </div>
            <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Search library resources and syllabus outlines..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-9"
              />
            </div>

            <Select value={selectedType} onValueChange={setSelectedType}>
              <SelectTrigger className="w-full sm:w-56">
                <SelectValue placeholder="All Categories" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Categories</SelectItem>
                <SelectItem value="outline">Bar Reviewer / Outline</SelectItem>
                <SelectItem value="syllabus">Course Syllabus</SelectItem>
                <SelectItem value="case_compilation">Case Compilation</SelectItem>
                <SelectItem value="link">Official Legal Link</SelectItem>
                <SelectItem value="other">Other Material</SelectItem>
              </SelectContent>
            </Select>
            </div>
          </div>

          {/* Grid */}
          {loading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {[1, 2, 3].map((n) => (
                <Card key={n} className="animate-pulse h-40 bg-muted/30" />
              ))}
            </div>
          ) : filteredDocs.length === 0 ? (
            <EmptyState
              iconType="library"
              title="No study resources recorded"
              description={
                searchQuery || selectedType !== 'all'
                  ? 'No library resources matched your query or category filter.'
                  : 'Organize reference links, syllabus outlines, and reading compendiums for each law subject.'
              }
              actionLabel="Add Resource Entry"
              onAction={handleOpenCreate}
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {filteredDocs.map((doc) => (
                <Card
                  key={doc.id}
                  className="group h-full flex flex-col justify-between rounded-2xl border border-border/70 bg-card hover:border-accent/60 hover:shadow-lg hover:shadow-accent/5 transition-all duration-200 ease-out overflow-hidden"
                >
                  <div>
                    <CardHeader className="pb-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-2">
                            <Badge className="bg-accent/12 text-accent border-accent/30 text-[10px] uppercase font-mono font-semibold">
                              {doc.document_type.replace('_', ' ')}
                            </Badge>
                            {doc.subjects && (
                              <span className="text-[11px] font-mono text-muted-foreground">
                                {doc.subjects.course_code || doc.subjects.subject_name}
                              </span>
                            )}
                          </div>
                          <CardTitle
                            className="font-serif text-lg pt-1 line-clamp-2 cursor-pointer hover:text-accent transition-colors"
                            onClick={() => setViewingDoc(doc)}
                            title="View details"
                          >
                            {doc.title}
                          </CardTitle>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 text-muted-foreground hover:text-foreground"
                            onClick={() => handleOpenEdit(doc)}
                          >
                            <Edit2 className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 text-muted-foreground hover:text-destructive"
                            onClick={() => setDeleteDocId(doc.id)}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </div>
                    </CardHeader>

                    <CardContent className="space-y-2 text-xs text-muted-foreground pb-3">
                      {doc.notes && (
                        <p className="line-clamp-3 leading-relaxed text-foreground/80">
                          {doc.notes}
                        </p>
                      )}
                      {safeHref(doc.external_url) ? (
                        <a
                          href={safeHref(doc.external_url)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 text-accent hover:underline font-mono text-[11px] pt-1"
                        >
                          <LinkIcon className="h-3 w-3" />
                          Open Resource Link <ExternalLink className="h-3 w-3" />
                        </a>
                      ) : doc.external_url ? (
                        <span className="text-[11px] text-muted-foreground">Unsafe URL hidden</span>
                      ) : null}
                    </CardContent>
                  </div>

                  <CardFooter className="border-t border-border/60 pt-2 pb-2 text-[10px] font-mono text-muted-foreground bg-muted/20 flex justify-between">
                    <span>Date Added</span>
                    <span>{new Date(doc.created_at).toLocaleDateString()}</span>
                  </CardFooter>
                </Card>
              ))}
            </div>
          )}
      </section>

      {/* Legal Maxims Section */}
      <section className="space-y-6 xl:col-span-1">
        <header className="flex flex-col gap-1">
          <span className="text-xs font-mono uppercase tracking-[0.25em] text-accent font-semibold">Maxims</span>
          <h2 className="font-serif text-2xl font-bold tracking-tight flex items-center gap-2">
            Legal Maxims
            <span className="ml-2 inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-mono font-semibold bg-muted text-foreground border border-border">
              {maxims.length}
            </span>
          </h2>
        </header>

        <div className="rounded-2xl border border-border bg-card/80 backdrop-blur-sm p-4 sm:p-5 shadow-xs">
          <div className="relative">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search legal maxims, meanings, or sources..."
              value={maximSearchQuery}
              onChange={(e) => setMaximSearchQuery(e.target.value)}
              className="pl-9"
            />
          </div>
        </div>

        {loading ? (
          <div className="space-y-3">
            {[1, 2, 3].map((n) => (
              <div key={n} className="h-20 rounded-xl bg-muted/30 animate-pulse" />
            ))}
          </div>
        ) : filteredMaxims.length === 0 ? (
          <EmptyState
            iconType="library"
            title="No legal maxims recorded"
            description={
              maximSearchQuery
                ? 'No legal maxims matched your search.'
                : 'Add Latin or legal maxims with their meanings and link them to subjects.'
            }
            actionLabel="Add Legal Maxim"
            onAction={handleOpenCreateMaxim}
          />
        ) : (
          <div className="space-y-3">
            {filteredMaxims.map((m) => {
              const subj = subjects.find((s) => s.id === m.subject_id);
              return (
                <Card key={m.id} className="rounded-2xl border border-border/70 bg-card">
                  <CardHeader className="pb-2">
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setViewingMaxim(m)}
                        className="text-left flex-1"
                      >
                        <CardTitle className="font-serif text-lg pt-1 hover:text-accent transition-colors">
                          {m.maxim}
                        </CardTitle>
                        {subj && (
                          <span className="text-[11px] font-mono text-muted-foreground">
                            {subj.course_code || subj.subject_name}
                          </span>
                        )}
                      </button>
                      <div className="flex items-center gap-1 shrink-0">
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 text-muted-foreground hover:text-foreground"
                          onClick={() => handleOpenEditMaxim(m)}
                        >
                          <Edit2 className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 text-muted-foreground hover:text-destructive"
                          onClick={() => setDeleteMaximId(m.id)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>
                  </CardHeader>
                </Card>
              );
            })}
          </div>
        )}

        <div className="flex justify-end">
          <Button onClick={handleOpenCreateMaxim} className="font-medium text-xs">
            <Plus className="h-3.5 w-3.5 mr-1.5" />
            Add Legal Maxim
          </Button>
        </div>
      </section>
      </div>

      {/* Legal Maxim Modal */}
      <Dialog open={maximModalOpen} onOpenChange={setMaximModalOpen}>
        <DialogContent className="max-w-[calc(100%-2rem)] md:max-w-lg">
          <form onSubmit={handleSaveMaxim}>
            <DialogHeader>
              <DialogTitle className="font-serif">
                {editingMaxim ? 'Edit Legal Maxim' : 'Add Legal Maxim'}
              </DialogTitle>
              <DialogDescription className="text-xs">
                Record a legal maxim with its meaning and link it to a subject.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-4">
              <div className="space-y-1.5">
                <Label htmlFor="maxim-text" className="text-xs font-semibold">
                  Maxim *
                </Label>
                <Input
                  id="maxim-text"
                  placeholder="e.g. Dura lex sed lex"
                  value={maximText}
                  onChange={(e) => setMaximText(e.target.value)}
                  maxLength={200}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="maxim-meaning" className="text-xs font-semibold">
                  Meaning / Explanation
                </Label>
                <Textarea
                  id="maxim-meaning"
                  placeholder="Explain the maxim in your own words..."
                  value={maximMeaning}
                  onChange={(e) => setMaximMeaning(e.target.value)}
                  rows={3}
                  maxLength={1000}
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="maxim-source" className="text-xs font-semibold">
                    Source
                  </Label>
                  <Input
                    id="maxim-source"
                    placeholder="e.g. Civil Code, Art. 4"
                    value={maximSource}
                    onChange={(e) => setMaximSource(e.target.value)}
                    maxLength={150}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold">Linked Subject</Label>
                  <Select value={maximSubjectId} onValueChange={setMaximSubjectId}>
                    <SelectTrigger>
                      <SelectValue placeholder="Select Subject" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">No Specific Subject</SelectItem>
                      {subjects.map((s) => (
                        <SelectItem key={s.id} value={s.id}>
                          {s.subject_name} ({s.course_code || 'Law'})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="maxim-notes" className="text-xs font-semibold">
                  Notes
                </Label>
                <Textarea
                  id="maxim-notes"
                  placeholder="Exam pointers, related cases..."
                  value={maximNotes}
                  onChange={(e) => setMaximNotes(e.target.value)}
                  rows={2}
                  maxLength={1000}
                />
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setMaximModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={maximSaving}>
                {maximSaving ? 'Saving...' : editingMaxim ? 'Update Maxim' : 'Save Maxim'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* View Maxim Modal */}
      <Dialog open={!!viewingMaxim} onOpenChange={(open) => !open && setViewingMaxim(null)}>
        <DialogContent className="max-w-[calc(100%-2rem)] md:max-w-lg">
          <DialogHeader>
            <DialogTitle className="font-serif text-xl">{viewingMaxim?.maxim}</DialogTitle>
            <DialogDescription className="text-xs">
              Legal maxim details
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2 text-sm">
            <div>
              <span className="text-xs font-mono uppercase text-muted-foreground">Connected Subject</span>
              <p className="text-foreground/90">
                {viewingMaxim && subjects.find((s) => s.id === viewingMaxim.subject_id)
                  ? `${subjects.find((s) => s.id === viewingMaxim.subject_id)?.subject_name}${
                      subjects.find((s) => s.id === viewingMaxim.subject_id)?.course_code
                        ? ` (${subjects.find((s) => s.id === viewingMaxim.subject_id)?.course_code})`
                        : ''
                    }`
                  : 'General'}
              </p>
            </div>
            {viewingMaxim?.source && (
              <div>
                <span className="text-xs font-mono uppercase text-muted-foreground">Source</span>
                <p className="text-foreground/90">{viewingMaxim.source}</p>
              </div>
            )}
            {viewingMaxim?.meaning && (
              <div>
                <span className="text-xs font-mono uppercase text-muted-foreground">Meaning</span>
                <p className="leading-relaxed text-foreground/90 whitespace-pre-wrap">{viewingMaxim.meaning}</p>
              </div>
            )}
            {viewingMaxim?.notes && (
              <div>
                <span className="text-xs font-mono uppercase text-muted-foreground">Notes</span>
                <p className="leading-relaxed text-foreground/80 whitespace-pre-wrap">{viewingMaxim.notes}</p>
              </div>
            )}
            {!viewingMaxim?.meaning && !viewingMaxim?.notes && !viewingMaxim?.source && (
              <p className="text-muted-foreground text-xs">No additional details recorded.</p>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setViewingMaxim(null)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Maxim Confirmation */}
      <AlertDialog open={!!deleteMaximId} onOpenChange={(open) => !open && setDeleteMaximId(null)}>
        <AlertDialogContent className="max-w-[calc(100%-2rem)] md:max-w-lg">
          <AlertDialogHeader>
            <AlertDialogTitle className="font-serif">Remove Legal Maxim?</AlertDialogTitle>
            <AlertDialogDescription className="text-sm">
              Are you sure you want to delete this legal maxim from your library?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDeleteMaxim}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* OCR EXTRACT TEXT TO CASE NOTES MODAL */}
      <Dialog open={ocrModalOpen} onOpenChange={setOcrModalOpen}>
        <DialogContent className="max-w-[calc(100%-2rem)] md:max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="font-serif text-xl flex items-center gap-2">
              <ScanText className="h-5 w-5 text-accent" />
              OCR Text Extraction for Scanned Case Documents
            </DialogTitle>
            <DialogDescription className="text-xs">
              Upload scanned case PDF pages, textbook photocopies, or decision clippings to extract text directly into your Case Notes.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-3">
            {/* Input options */}
            <div className="p-4 rounded-xl border border-border/80 bg-muted/20 space-y-3">
              <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                1. Select Document Image or Scanned Page
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="file"
                  ref={ocrFileInputRef}
                  onChange={handleOcrFileUpload}
                  accept="image/*,application/pdf"
                  className="hidden"
                />

                <Button
                  type="button"
                  onClick={() => ocrFileInputRef.current?.click()}
                  disabled={ocrLoading}
                  className="w-full sm:w-auto font-medium text-xs"
                >
                  {ocrLoading ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                      Scanning Document with OCR...
                    </>
                  ) : (
                    <>
                      <CloudUpload className="h-3.5 w-3.5 mr-1.5" />
                      Upload Scanned Image / PDF
                    </>
                  )}
                </Button>

                <span className="text-xs text-muted-foreground flex items-center justify-center">
                  or provide public image URL:
                </span>
              </div>

              <div className="flex gap-2">
                <Input
                  placeholder="https://example.com/scanned-decision-page.png"
                  value={ocrImageUrl}
                  onChange={(e) => setOcrImageUrl(e.target.value)}
                  className="text-xs"
                />
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleOcrUrlSubmit}
                  disabled={ocrLoading}
                  className="text-xs shrink-0"
                >
                  Extract from URL
                </Button>
              </div>
            </div>

            {/* Extracted Text Preview & Note Details */}
            {safeOcrImagePreviewUrl ? (
              <div className="space-y-2 border-t border-border pt-3">
                <div className="text-xs font-mono font-bold text-accent uppercase flex items-center gap-1.5">
                  <ScanText className="h-4 w-4" /> Uploaded Image Preview
                </div>
                <img
                  src={safeOcrImagePreviewUrl}
                  alt="Uploaded scanned document preview"
                  data-testid="ocr-image-preview"
                  className="max-w-full w-auto h-auto max-h-[60vh] border border-border rounded bg-muted/30"
                />
              </div>
            ) : null}
            {ocrExtractedText ? (
              <div className="space-y-3 border-t border-border pt-3">
                <div className="flex items-center justify-between">
                  <div className="text-xs font-mono font-bold text-accent uppercase flex items-center gap-1.5">
                    <FileCheck2 className="h-4 w-4" /> Extracted Text Result:
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-6 text-[10px] px-2 text-muted-foreground hover:text-foreground"
                    onClick={() => {
                      navigator.clipboard.writeText(ocrExtractedText);
                      toast.success('Copied extracted text to clipboard');
                    }}
                  >
                    <Copy className="h-3 w-3 mr-1" /> Copy Text
                  </Button>
                </div>

                <Textarea
                  value={ocrExtractedText}
                  onChange={(e) => setOcrExtractedText(e.target.value)}
                  rows={8}
                  className="font-mono text-xs leading-relaxed"
                  placeholder="Extracted text will appear here. You can edit before saving..."
                />

                {/* Save Direct to Study Notes */}
                <div className="p-4 rounded-xl border border-accent/40 bg-accent/5 space-y-3">
                  <div className="text-xs font-serif font-bold text-foreground">
                    Save Directly to Your Study Notes Module
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <Label className="text-xs font-semibold">Note Title *</Label>
                      <Input
                        value={ocrNoteTitle}
                        onChange={(e) => setOcrNoteTitle(e.target.value)}
                        placeholder="e.g. People v. Malngan - Custodial Rights"
                        className="text-xs"
                      />
                    </div>

                    <div className="space-y-1">
                      <Label className="text-xs font-semibold">Assign Course Subject</Label>
                      <Select value={ocrTargetSubjectId} onValueChange={setOcrTargetSubjectId}>
                        <SelectTrigger className="text-xs">
                          <SelectValue placeholder="Select Course" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none">General / No Subject</SelectItem>
                          {subjects.map((s) => (
                            <SelectItem key={s.id} value={s.id}>
                              {s.subject_name} ({s.course_code || 'Law'})
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  <Button
                    onClick={handleSaveOcrAsStudyNote}
                    disabled={ocrSavingNote}
                    className="w-full font-medium text-xs mt-2"
                  >
                    {ocrSavingNote ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                        Saving to Study Notes...
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="h-3.5 w-3.5 mr-1.5" />
                        Save Directly into Study Notes
                      </>
                    )}
                  </Button>
                </div>
              </div>
            ) : ocrLoading ? (
              <div className="p-8 text-center text-xs text-muted-foreground space-y-2">
                <Loader2 className="h-6 w-6 animate-spin mx-auto text-accent" />
                <p>Analyzing characters and typography via OCR Engine...</p>
              </div>
            ) : null}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setOcrModalOpen(false)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* LOCAL BACKUP MODAL */}
      <Dialog open={backupModalOpen} onOpenChange={setBackupModalOpen}>
        <DialogContent className="max-w-[calc(100%-2rem)] md:max-w-lg">
          <DialogHeader>
            <DialogTitle className="font-serif text-xl flex items-center gap-2">
              <HardDriveDownload className="h-5 w-5 text-accent" />
              Backup Jurisprudence & Digests
            </DialogTitle>
            <DialogDescription className="text-xs">
              Download a complete Markdown snapshot of your saved case digests, doctrines, and study library references. The file stays on your device.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-3">
            <div className="p-4 rounded-xl border border-border text-xs space-y-3">
              <p className="text-foreground leading-relaxed">
                Your backup includes {userDigests.length} saved case digests, {documents.length} library outlines, and the landmark Philippine Supreme Court citation catalog.
              </p>
              <Button
                onClick={handleDownloadLocalBackup}
                className="w-full text-xs font-semibold"
                disabled={!backupMarkdown}
              >
                <HardDriveDownload className="h-3.5 w-3.5 mr-1.5" />
                Download Complete Backup File (.md)
              </Button>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setBackupModalOpen(false)}>
              Done
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit / Create Resource Modal */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="max-w-[calc(100%-2rem)] md:max-w-lg">
          <form onSubmit={handleSave}>
            <DialogHeader>
              <DialogTitle className="font-serif">
                {editingDoc ? 'Edit Study Resource' : 'Add Study Resource Material'}
              </DialogTitle>
              <DialogDescription className="text-xs">
                Catalog study outlines, syllabi, reading lists, or online case compendiums.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4 py-4">
              <div className="space-y-1.5">
                <Label htmlFor="doc-title" className="text-xs font-semibold">
                  Material Title *
                </Label>
                <Input
                  id="doc-title"
                  placeholder="e.g. Constitutional Law I - Bill of Rights Outline"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  maxLength={150}
                  required
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="doc-type" className="text-xs font-semibold">
                    Category
                  </Label>
                  <Select
                    value={documentType}
                    onValueChange={(v: any) => setDocumentType(v)}
                  >
                    <SelectTrigger id="doc-type">
                      <SelectValue placeholder="Category" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="outline">Bar Reviewer / Outline</SelectItem>
                      <SelectItem value="syllabus">Course Syllabus</SelectItem>
                      <SelectItem value="case_compilation">Case Compilation</SelectItem>
                      <SelectItem value="link">Official Legal Link</SelectItem>
                      <SelectItem value="other">Other Material</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="doc-subject" className="text-xs font-semibold">
                    Linked Subject
                  </Label>
                  <Select value={subjectId} onValueChange={setSubjectId}>
                    <SelectTrigger id="doc-subject">
                      <SelectValue placeholder="Select Subject" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">No Specific Course</SelectItem>
                      {subjects.map((s) => (
                        <SelectItem key={s.id} value={s.id}>
                          {s.subject_name} ({s.course_code || 'Law'})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="doc-url" className="text-xs font-semibold">
                  External URL / Cloud Link (Optional)
                </Label>
                <Input
                  id="doc-url"
                  placeholder="https://..."
                  value={externalUrl}
                  onChange={(e) => setExternalUrl(e.target.value)}
                  type="url"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="doc-file" className="text-xs font-semibold">
                  Upload File (Optional)
                </Label>
                <Input
                  id="doc-file"
                  type="file"
                  onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                />
                {selectedFile && (
                  <p className="text-[11px] text-muted-foreground">
                    Selected: {selectedFile.name} ({Math.round(selectedFile.size / 1024)} KB)
                  </p>
                )}
                {editingDoc?.file_path && !selectedFile && (
                  <p className="text-[11px] text-muted-foreground">
                    Existing file: {editingDoc.file_path.split('/').pop()}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="doc-notes" className="text-xs font-semibold">
                  Notes & Key Concepts
                </Label>
                <Textarea
                  id="doc-notes"
                  placeholder="Summary of topics covered, professor tips, exam pointers..."
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  rows={3}
                  maxLength={1000}
                />
              </div>
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? 'Saving...' : editingDoc ? 'Update Entry' : 'Save Resource'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* View Study Resource Details */}
      <Dialog open={!!viewingDoc} onOpenChange={(open) => !open && setViewingDoc(null)}>
        <DialogContent className={`max-w-[calc(100%-2rem)] ${pdfExpanded ? 'md:max-w-6xl w-[95vw]' : 'md:max-w-3xl'} max-h-[90vh] overflow-y-auto`}>
          <DialogHeader>
            <DialogTitle className="font-serif text-xl">
              {viewingDoc?.title}
            </DialogTitle>
            <DialogDescription className="text-xs">
              {viewingDoc?.document_type?.replace('_', ' ')} ΓÇó {viewingDoc?.subjects?.subject_name || 'No subject'}
            </DialogDescription>
          </DialogHeader>

          {viewingDoc && (
            <div className="space-y-4 py-2">
              {viewingDoc.notes && (
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold">Notes & Key Concepts</Label>
                  <div className="text-sm text-foreground/90 whitespace-pre-line leading-relaxed">
                    {viewingDoc.notes}
                  </div>
                </div>
              )}

              {safeHref(viewingDoc.external_url) && (
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold">External Link</Label>
                  <a
                    href={safeHref(viewingDoc.external_url)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-accent hover:underline font-mono text-[11px]"
                  >
                    <LinkIcon className="h-3 w-3" />
                    Open Resource <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              )}

              {viewingDoc.file_path && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <Label className="text-xs font-semibold">Uploaded File</Label>
                    {viewingFileUrl && (
                      <div className="flex items-center gap-1">
                        {viewingDoc?.file_type?.startsWith('image/') && (
                          <>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="h-7 text-[11px] px-2"
                              onClick={() => setFileZoom((z) => Math.max(0.5, Math.round((z - 0.25) * 100) / 100))}
                              aria-label="Zoom out"
                              title="Zoom out"
                            >
                              <ZoomOut className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="h-7 text-[11px] px-2"
                              onClick={() => setFileZoom((z) => Math.min(3, Math.round((z + 0.25) * 100) / 100))}
                              aria-label="Zoom in"
                              title="Zoom in"
                            >
                              <ZoomIn className="h-3.5 w-3.5" />
                            </Button>
                          </>
                        )}
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-7 text-[11px] px-2"
                          onClick={() => setPdfExpanded((prev) => !prev)}
                          aria-label="Expand fullscreen view"
                          title="Expand screen size"
                          data-testid="expand-pdf-view"
                        >
                          {pdfExpanded ? (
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
                      </div>
                    )}
                  </div>
                  {viewingFileLoading ? (
                    <div className="flex items-center justify-center min-h-[30vh]">
                      <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
                    </div>
                  ) : viewingFileUrl ? (
                    viewingDoc?.file_type?.startsWith('image/') ? (
                      <div className="w-full h-[60vh] border border-border rounded bg-white overflow-auto flex items-center justify-center">
                        <div style={{ width: `${fileZoom * 100}%`, height: `${fileZoom * 100}%` }} className="relative">
                          <img
                            src={viewingFileUrl}
                            alt={viewingDoc.title}
                            className="w-full h-full object-contain"
                          />
                        </div>
                      </div>
                    ) : (
                      <iframe
                        src={viewingFileUrl}
                        title={viewingDoc.title}
                        data-testid="study-library-pdf-viewer"
                        className={`w-full ${pdfExpanded ? 'h-[80vh]' : 'h-[60vh]'} border border-border rounded bg-white`}
                      />
                    )
                  ) : (
                    <p className="text-sm text-muted-foreground">File could not be displayed.</p>
                  )}
                  <p className="text-[11px] text-muted-foreground">
                    {viewingDoc.file_path.split('/').pop()}
                    {viewingDoc.file_size ? ` ΓÇó ${Math.round(viewingDoc.file_size / 1024)} KB` : ''}
                  </p>
                </div>
              )}

              <div className="text-[10px] font-mono text-muted-foreground pt-2 border-t border-border">
                Added {new Date(viewingDoc.created_at).toLocaleDateString()}
              </div>
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => setViewingDoc(null)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Alert */}
      <AlertDialog open={!!deleteDocId} onOpenChange={(open) => !open && setDeleteDocId(null)}>
        <AlertDialogContent className="max-w-[calc(100%-2rem)] md:max-w-lg">
          <AlertDialogHeader>
            <AlertDialogTitle className="font-serif">Remove Study Resource?</AlertDialogTitle>
            <AlertDialogDescription className="text-sm">
              Are you sure you want to delete this resource entry from your study library?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
