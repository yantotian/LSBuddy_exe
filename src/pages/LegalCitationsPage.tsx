import {
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Edit2,
  ExternalLink,
  FileText,
  LayoutGrid,
  Link2,
  List,
  Maximize2,
  Minimize2,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { EmptyState } from '@/components/common/EmptyState';
import { RichTextEditor } from '@/components/common/RichTextEditor';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/contexts/AuthContext';
import { fetchSubjects, supabase } from '@/db/client';
import type { LegalCitation, Subject } from '@/types/database';
import { exportCitationAsMarkdown, formatCitationReference } from '@/utils/legalCitationExport';
import { buildCitationKey, consolidateLegalCitationsForUser, ensureCanonicalLegalCitation } from '@/utils/legalCitationSync';
import { isSafeUrl, safeHref } from '@/utils/safeUrl';
import { isRichTextEmpty, normalizeRichText, richTextToPlainText } from '@/utils/richText';

type CitationDigestLink = { id: string; case_title: string; gr_number?: string | null };
type ViewMode = 'list' | 'grid';

const VIEW_MODE_KEY = 'lexstudious.legalCitations.viewMode';

function readViewMode(): ViewMode {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(VIEW_MODE_KEY) === 'grid' ? 'grid' : 'list';
  } catch {
    return 'list';
  }
}

const AUTHORITY_TYPES = [
  { value: 'constitution', label: 'Constitution' },
  { value: 'statute', label: 'Statute / Republic Act' },
  { value: 'jurisprudence', label: 'Jurisprudence' },
  { value: 'procedural_rule', label: 'Procedural Rule' },
  { value: 'administrative_issuance', label: 'Admin Issuance' },
  { value: 'treaty', label: 'International Treaty' },
  { value: 'other', label: 'Other' },
] as const;

function typeLabel(value: string) {
  return AUTHORITY_TYPES.find((t) => t.value === value)?.label || value.replace(/_/g, ' ');
}

export default function LegalCitationsPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const digestFilter = searchParams.get('digest_id') || '';
  const citationFocus = searchParams.get('citationId') || '';
  const initialSubject = searchParams.get('subject_id') || 'all';

  const [citations, setCitations] = useState<LegalCitation[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [linksByCitationId, setLinksByCitationId] = useState<Record<string, CitationDigestLink[]>>({});
  const [loading, setLoading] = useState(true);
  const [consolidating, setConsolidating] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');
  const [selectedSubject, setSelectedSubject] = useState(initialSubject);
  const [viewMode, setViewMode] = useState<ViewMode>(readViewMode);
  const [activeCitation, setActiveCitation] = useState<LegalCitation | null>(null);
  const [expanded, setExpanded] = useState(false);
  const keepExpandedRef = useRef(false);
  const expandedContentRef = useRef<HTMLDivElement | null>(null);
  const touchStartXRef = useRef<number | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingCitation, setEditingCitation] = useState<LegalCitation | null>(null);
  const [authorityTitle, setAuthorityTitle] = useState('');
  const [authorityType, setAuthorityType] = useState('statute');
  const [subjectId, setSubjectId] = useState('');
  const [citationText, setCitationText] = useState('');
  const [grNumber, setGrNumber] = useState('');
  const [decisionDate, setDecisionDate] = useState('');
  const [provision, setProvision] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [referenceListOpen, setReferenceListOpen] = useState(false);
  const [deleteCitationId, setDeleteCitationId] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  const changeViewMode = (mode: ViewMode) => {
    setViewMode(mode);
    setExpanded(false);
    try { localStorage.setItem(VIEW_MODE_KEY, mode); } catch {}
  };

  const syncCitationIdParam = (id: string) => {
    setSearchParams((prev) => {
      const params = new URLSearchParams(prev);
      params.set('citationId', id);
      return params;
    }, { replace: true });
  };

  const fetchData = async () => {
    if (!user) return;
    setLoading(true);
    try {
      const [{ data: sData }, { data: cData, error }, { data: dData }] = await Promise.all([
        fetchSubjects(user.id),
        supabase
          .from('legal_citations')
          .select('*, subjects(subject_name, course_code, color_tag)')
          .eq('user_id', user.id)
          .order('authority_title', { ascending: true }),
        supabase
          .from('case_digests')
          .select('id, case_title, gr_number')
          .eq('user_id', user.id),
      ]);

      if (error) throw error;
      const digestRows = (dData || []) as CitationDigestLink[];
      const digestById = new Map(digestRows.map((d) => [d.id, d]));
      const digestIds = digestRows.map((d) => d.id);
      let authorityRows: any[] = [];
      if (digestIds.length > 0) {
        const { data: aData } = await supabase
          .from('case_digest_authorities')
          .select('id, case_digest_id, legal_citation_id, authority_type, authority_title, citation, relevant_provision')
          .in('case_digest_id', digestIds);
        authorityRows = aData || [];
      }

      const citationsRows = (cData || []) as LegalCitation[];
      const citationIdByKey = new Map<string, string>();
      for (const c of citationsRows) {
        const stableKey = buildCitationKey(c as any);
        citationIdByKey.set(stableKey, c.id);
        // Also index legacy stored key shape so older rows still resolve.
        if (c.citation_key && c.citation_key !== stableKey) citationIdByKey.set(c.citation_key, c.id);
      }
      const map: Record<string, CitationDigestLink[]> = {};
      for (const a of authorityRows) {
        const key = buildCitationKey(a);
        const cid = a.legal_citation_id || citationIdByKey.get(key);
        if (!cid) continue;
        const digest = digestById.get(a.case_digest_id);
        if (!digest) continue;
        const list = map[cid] || (map[cid] = []);
        if (!list.some((d) => d.id === digest.id)) list.push(digest);
      }
      setSubjects(sData || []);
      setCitations(citationsRows);
      setLinksByCitationId(map);
    } catch (err: any) {
      toast.error('Failed to load legal citations: ' + err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchData(); }, [user]);

  useEffect(() => {
    if (keepExpandedRef.current) { keepExpandedRef.current = false; return; }
    setExpanded(false);
  }, [activeCitation?.id]);

  useEffect(() => { if (expanded) expandedContentRef.current?.scrollTo({ top: 0 }); }, [expanded, activeCitation?.id]);

  const handleOpenCreate = () => {
    setEditingCitation(null);
    setAuthorityTitle('');
    setAuthorityType('statute');
    setSubjectId(selectedSubject !== 'all' ? selectedSubject : '');
    setCitationText('');
    setGrNumber('');
    setDecisionDate('');
    setProvision('');
    setSourceUrl('');
    setNotes('');
    setModalOpen(true);
  };

  const handleOpenEdit = (cit: LegalCitation) => {
    setEditingCitation(cit);
    setAuthorityTitle(cit.authority_title);
    setAuthorityType(cit.authority_type);
    setSubjectId(cit.subject_id || '');
    setCitationText(cit.citation || '');
    setGrNumber(cit.gr_number || '');
    setDecisionDate(cit.decision_date || '');
    setProvision(cit.provision || '');
    setSourceUrl(cit.source_url || '');
    setNotes(normalizeRichText(cit.notes || ''));
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authorityTitle.trim()) { toast.error('Authority title is required'); return; }
    if (sourceUrl.trim() && !isSafeUrl(sourceUrl)) { toast.error('Source URL must start with http:// or https://'); return; }
    if (!user) return;
    setSaving(true);
    try {
      const input = {
        authority_title: authorityTitle.trim(),
        authority_type: authorityType,
        subject_id: subjectId === 'none' ? null : (subjectId || null),
        citation: citationText.trim() || null,
        gr_number: grNumber.trim() || null,
        decision_date: decisionDate || null,
        provision: provision.trim() || null,
        source_url: sourceUrl.trim() || null,
        notes: isRichTextEmpty(notes) ? null : notes,
      };

      if (editingCitation) {
        const key = buildCitationKey(input);
        const duplicate = citations.find((c) => c.id !== editingCitation.id && (c.citation_key || buildCitationKey(c as any)) === key);
        if (duplicate) {
          const canonical = await ensureCanonicalLegalCitation(supabase as any, user.id, { ...duplicate, ...input } as any);
          if (canonical) {
            await supabase.from('case_digest_authorities').update({ legal_citation_id: canonical.id }).eq('legal_citation_id', editingCitation.id);
            if (editingCitation.id !== canonical.id) {
              await supabase.from('legal_citations').delete().eq('id', editingCitation.id);
            }
            toast.success('Merged into existing canonical citation (no duplicates kept)');
            setModalOpen(false);
            await fetchData();
            return;
          }
        }
        const payload: any = { ...input, citation_key: key, updated_at: new Date().toISOString() };
        let { data: updated, error } = await supabase
          .from('legal_citations')
          .update(payload)
          .eq('id', editingCitation.id)
          .select('*, subjects(subject_name, course_code, color_tag)')
          .single();
        if (error && String(error.message || '').toLowerCase().includes('citation_key')) {
          const { citation_key: _ck, ...fallback } = payload;
          ({ data: updated, error } = await supabase
            .from('legal_citations')
            .update(fallback)
            .eq('id', editingCitation.id)
            .select('*, subjects(subject_name, course_code, color_tag)')
            .single());
        }
        if (error) throw error;
        if (updated) setActiveCitation(updated as LegalCitation);
        toast.success('Citation updated');
      } else {
        const canonical = await ensureCanonicalLegalCitation(supabase as any, user.id, input as any);
        const existed = citations.some((c) => c.id === canonical?.id);
        toast.success(existed ? 'Existing citation reused (no duplicate created)' : 'Citation recorded');
        if (canonical) {
          setActiveCitation(canonical as unknown as LegalCitation);
          const s = (canonical as any).subject_id || 'all';
          if (s !== selectedSubject) setSelectedSubject(s);
        }
      }
      setModalOpen(false);
      await fetchData();
    } catch (err: any) {
      toast.error('Error saving citation: ' + err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteCitationId) return;
    try {
      await supabase.from('case_digest_authorities').update({ legal_citation_id: null }).eq('legal_citation_id', deleteCitationId);
      const { error } = await supabase.from('legal_citations').delete().eq('id', deleteCitationId);
      if (error) throw error;
      toast.success('Citation deleted');
      if (activeCitation?.id === deleteCitationId) setActiveCitation(null);
      setDeleteCitationId(null);
      setCitations((prev) => prev.filter((c) => c.id !== deleteCitationId));
    } catch (err: any) {
      toast.error('Failed to delete citation: ' + err.message);
    }
  };

  const handleConsolidate = async () => {
    if (!user) return;
    setConsolidating(true);
    try {
      const res = await consolidateLegalCitationsForUser(supabase as any, user.id);
      toast.success(`Consolidated citations. Merged duplicates: ${res.merged}, linked authorities: ${res.linked}.`);
      await fetchData();
    } catch (err: any) {
      toast.error('Consolidation failed: ' + err.message);
    } finally {
      setConsolidating(false);
    }
  };

  const matchesFilters = (c: LegalCitation) => {
    const q = searchQuery.toLowerCase();
    const notesPlain = richTextToPlainText(c.notes).toLowerCase();
    const matchesSearch =
      (c.authority_title ?? '').toLowerCase().includes(q) ||
      (c.citation && c.citation.toLowerCase().includes(q)) ||
      (c.provision && c.provision.toLowerCase().includes(q)) ||
      notesPlain.includes(q) ||
      (c.gr_number && c.gr_number.toLowerCase().includes(q));
    const matchesType = typeFilter === 'all' || c.authority_type === typeFilter;
    const matchesSubject = selectedSubject === 'all' || c.subject_id === selectedSubject;
    const links = linksByCitationId[c.id] || [];
    const matchesDigest = !digestFilter || links.some((d) => d.id === digestFilter);
    return matchesSearch && matchesType && matchesSubject && matchesDigest;
  };

  const filteredCitations = useMemo(
    () => citations.filter(matchesFilters),
    [citations, searchQuery, typeFilter, selectedSubject, digestFilter, linksByCitationId]
  );

  const subjectKeyOf = (c: LegalCitation) => c.subject_id ?? '__none__';
  const groupedCitations = useMemo(() => {
    const groups = new Map<string, { key: string; label: string; color?: string | null; citations: LegalCitation[] }>();
    for (const c of filteredCitations) {
      const key = subjectKeyOf(c);
      if (!groups.has(key)) {
        const subj = subjects.find((s) => s.id === c.subject_id) || c.subjects;
        groups.set(key, {
          key,
          label: subj ? ((subj as any).subject_name || (subj as any).course_code || 'Subject') : 'General / No Subject',
          color: (subj as any)?.color_tag,
          citations: [],
        });
      }
      groups.get(key)!.citations.push(c);
    }
    const ordered: { key: string; label: string; color?: string | null; citations: LegalCitation[] }[] = [];
    for (const s of subjects) { const g = groups.get(s.id); if (g) { ordered.push(g); groups.delete(s.id); } }
    const general = groups.get('__none__'); if (general) { ordered.push(general); groups.delete('__none__'); }
    for (const g of groups.values()) ordered.push(g);
    return ordered;
  }, [filteredCitations, subjects]);

  const visibleCitations = groupedCitations.flatMap((g) => g.citations);
  const activeIndex = activeCitation ? visibleCitations.findIndex((c) => c.id === activeCitation.id) : -1;
  const canGoPrev = activeIndex > 0;
  const canGoNext = activeIndex >= 0 && activeIndex < visibleCitations.length - 1;

  const goToAdjacent = (dir: 1 | -1) => {
    if (activeIndex === -1) return;
    const next = visibleCitations[activeIndex + dir];
    if (!next) return;
    keepExpandedRef.current = true;
    setActiveCitation(next);
    syncCitationIdParam(next.id);
  };

  const handleExpandedTouchStart = (e: React.TouchEvent<HTMLDivElement>) => { touchStartXRef.current = e.touches[0]?.clientX ?? null; };
  const handleExpandedTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    const startX = touchStartXRef.current; touchStartXRef.current = null;
    if (startX == null) return;
    const deltaX = (e.changedTouches[0]?.clientX ?? startX) - startX;
    if (Math.abs(deltaX) < 60) return;
    goToAdjacent(deltaX < 0 ? 1 : -1);
  };

  useEffect(() => {
    if (citationFocus) {
      const target = citations.find((c) => c.id === citationFocus);
      if (target) {
        setActiveCitation((prev) => (prev?.id === target.id ? prev : target));
        const s = target.subject_id || 'all';
        if (s !== selectedSubject) setSelectedSubject(s);
      } else if (!loading) {
        setActiveCitation(null);
      }
      return;
    }
    if (filteredCitations.length === 0) { setActiveCitation(null); return; }
    setActiveCitation((prev) => (prev && filteredCitations.some((c) => c.id === prev.id) ? prev : filteredCitations[0]));
  }, [citations, searchQuery, typeFilter, selectedSubject, digestFilter, citationFocus, loading]);

  const handleExport = (cit: LegalCitation) => {
    setExporting(true);
    try {
      const links = (linksByCitationId[cit.id] || []).map((d) => d.case_title);
      const res = exportCitationAsMarkdown(cit, cit.subjects?.subject_name, links);
      if (res.success) toast.success(res.message); else toast.error(res.message);
    } finally { setExporting(false); }
  };

  const handlePrint = () => {
    if (!activeCitation) return;
    const doPrint = () => { window.requestAnimationFrame(() => { window.requestAnimationFrame(() => window.print()); }); };
    if (expanded) { setExpanded(false); window.setTimeout(doPrint, 150); } else { doPrint(); }
  };

  const handleCopyReference = async (cit: LegalCitation) => {
    try { await navigator.clipboard.writeText(formatCitationReference(cit)); toast.success('Citation copied'); }
    catch { toast.error('Copy failed'); }
  };

  const generatedReferenceList = filteredCitations
    .map((c, i) => `${i + 1}. ${formatCitationReference(c)}`)
    .join('\n');

  const activeDigestName = digestFilter ? (Object.values(linksByCitationId).flat().find((d) => d.id === digestFilter)?.case_title || 'selected case digest') : null;

  const openExpanded = (cit: LegalCitation) => {
    if (activeCitation?.id !== cit.id) keepExpandedRef.current = true;
    setActiveCitation(cit);
    setExpanded(true);
    const s = cit.subject_id || 'all';
    if (s !== selectedSubject) setSelectedSubject(s);
    syncCitationIdParam(cit.id);
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12 print:p-0 print:m-0 print:w-full">
      <div className="print:hidden flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between border-b border-border pb-4">
        <div className="space-y-1 min-w-0">
          <h1 className="text-2xl sm:text-3xl font-serif font-bold tracking-tight text-foreground">Legal Citation Organizer</h1>
          <p className="text-sm text-muted-foreground max-w-3xl">Build a personal repository of statutory provisions, constitutional doctrines, and jurisprudence with automated reference formatting.</p>
          <p className="text-[11px] text-muted-foreground/80">{citations.length} citation{citations.length === 1 ? '' : 's'} cataloged{filteredCitations.length !== citations.length ? ` • ${filteredCitations.length} shown` : ''}</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap shrink-0">
          <Button variant="outline" size="sm" onClick={handleConsolidate} disabled={consolidating || loading} title="Merge duplicate citations and relink case digest authorities">
            <RefreshCw className={`h-4 w-4 mr-1.5 ${consolidating ? 'animate-spin' : ''}`} />
            {consolidating ? 'Consolidating...' : 'Consolidate'}
          </Button>
          <Button variant="outline" onClick={() => setReferenceListOpen(true)}>
            <FileText className="h-4 w-4 mr-1.5" />
            Format Reference List
          </Button>
          <Button onClick={handleOpenCreate}>
            <Plus className="h-4 w-4 mr-1.5" />
            Add Citation
          </Button>
        </div>
      </div>

      {digestFilter && (
        <div className="flex items-center gap-2 text-xs print:hidden">
          <Badge variant="secondary" className="gap-1"><Link2 className="h-3 w-3" />Connected to: {activeDigestName}</Badge>
          <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => { const next = new URLSearchParams(searchParams); next.delete('digest_id'); setSearchParams(next, { replace: true }); }}>Clear filter</Button>
          <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => navigate(`/digests/${digestFilter}`)}>Open digest</Button>
        </div>
      )}

      <div className="print:hidden flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input placeholder="Search authority title, provision, G.R. number..." value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} className="pl-9" />
        </div>
        <Select value={selectedSubject} onValueChange={setSelectedSubject}>
          <SelectTrigger className="w-full sm:w-52"><SelectValue placeholder="All Subjects" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Subjects</SelectItem>
            {subjects.map((s) => (<SelectItem key={s.id} value={s.id}>{s.subject_name}</SelectItem>))}
          </SelectContent>
        </Select>
        <Select value={typeFilter} onValueChange={setTypeFilter}>
          <SelectTrigger className="w-full sm:w-52"><SelectValue placeholder="All Authorities" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Authority Types</SelectItem>
            {AUTHORITY_TYPES.map((t) => (<SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>))}
          </SelectContent>
        </Select>
        <div className="flex items-center gap-1 self-start sm:self-auto rounded-md border border-border p-1" role="group" aria-label="Citations layout">
          <Button type="button" size="sm" variant={viewMode === 'list' ? 'secondary' : 'ghost'} aria-pressed={viewMode === 'list'} aria-label="List view" title="List view" onClick={() => changeViewMode('list')} className="h-8 px-2.5">
            <List className="h-4 w-4" /><span className="hidden sm:inline">List</span>
          </Button>
          <Button type="button" size="sm" variant={viewMode === 'grid' ? 'secondary' : 'ghost'} aria-pressed={viewMode === 'grid'} aria-label="Grid view" title="Grid view" onClick={() => changeViewMode('grid')} className="h-8 px-2.5">
            <LayoutGrid className="h-4 w-4" /><span className="hidden sm:inline">Grid</span>
          </Button>
        </div>
      </div>

      {viewMode === 'list' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-5 space-y-3 print:hidden">
            {loading ? (
              <div className="space-y-3">{[1,2,3].map((n) => <Card key={n} className="animate-pulse h-28 bg-muted/30" />)}</div>
            ) : filteredCitations.length === 0 ? (
              <EmptyState iconType="citations" title="No legal citations cataloged" description={searchQuery || typeFilter !== 'all' || digestFilter || selectedSubject !== 'all' ? 'No authorities matched your filters.' : 'Catalog statutory provisions, constitutional doctrines, and jurisprudence. Save authorities in Case Digests to auto-consolidate here.'} actionLabel="Add Legal Authority" onAction={handleOpenCreate} />
            ) : (
              groupedCitations.map((group) => (
                <div key={group.key} className="space-y-2">
                  <div className="flex items-center gap-2 px-1 pt-1">
                    <Badge variant="outline" className="text-[10px] font-mono border-l-2 pl-1.5" style={{ borderLeftColor: group.color || '#8B1E1E' }}>{group.label}</Badge>
                    <span className="text-[10px] text-muted-foreground">{group.citations.length} citation{group.citations.length === 1 ? '' : 's'}</span>
                  </div>
                  {group.citations.map((cit) => {
                    const isSelected = activeCitation?.id === cit.id;
                    const digestLinks = linksByCitationId[cit.id] || [];
                    return (
                      <Card key={cit.id} className={`transition-all border-border hover:shadow-xs cursor-pointer ${isSelected ? 'ring-2 ring-primary border-primary bg-card' : 'bg-card/70 hover:bg-card'}`} onClick={() => { setActiveCitation(cit); const s = cit.subject_id || 'all'; if (s !== selectedSubject) setSelectedSubject(s); syncCitationIdParam(cit.id); }}>
                        <CardHeader className="py-3 px-4">
                          <div className="space-y-1.5 min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <Badge variant="outline" className="text-[9px] font-mono">{typeLabel(cit.authority_type)}</Badge>
                              {digestLinks.length > 0 && <Badge variant="secondary" className="text-[9px]">{digestLinks.length} case{digestLinks.length > 1 ? 's' : ''}</Badge>}
                            </div>
                            <CardTitle className="font-serif text-base leading-snug line-clamp-2">{cit.authority_title}</CardTitle>
                            {(cit.provision || cit.citation || cit.gr_number) && (
                              <p className="text-[11px] text-muted-foreground line-clamp-1 font-mono">
                                {cit.provision || cit.citation}{(cit.provision || cit.citation) && cit.gr_number ? ' · ' : ''}{cit.gr_number || ''}
                              </p>
                            )}
                          </div>
                        </CardHeader>
                        {!isRichTextEmpty(cit.notes) && <CardContent className="py-0 px-4 pb-3 text-xs text-muted-foreground"><p className="line-clamp-2 leading-relaxed">{richTextToPlainText(cit.notes)}</p></CardContent>}
                      </Card>
                    );
                  })}
                </div>
              ))
            )}
          </div>

          <div className="lg:col-span-7 print:col-span-12 print:w-full print:block">
            {activeCitation ? (
              <Card className="border-border sticky top-20 shadow-xs print:static print:border-none print:shadow-none print:p-0 study-note-isolated-print">
                <CardHeader className="border-b border-border/70 pb-4 print:pb-2 print:border-b-2 print:border-black">
                  <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
                    <div className="min-w-0 space-y-2 flex-1">
                      <div className="flex items-center gap-2 flex-wrap min-w-0">
                        <Badge variant="outline" className="text-[10px] font-mono">{typeLabel(activeCitation.authority_type)}</Badge>
                        {activeCitation.subjects && <Badge variant="outline" className="font-mono text-xs min-w-0 max-w-full whitespace-normal break-words">{activeCitation.subjects.subject_name}</Badge>}
                        {(linksByCitationId[activeCitation.id]?.length || 0) > 0 && <Badge variant="secondary" className="text-[10px]">{linksByCitationId[activeCitation.id].length} linked case{linksByCitationId[activeCitation.id].length === 1 ? '' : 's'}</Badge>}
                      </div>
                      <CardTitle className="font-semibold min-w-0 break-words font-serif text-2xl tracking-tight print:text-2xl print:text-black">{activeCitation.authority_title}</CardTitle>
                      <div className="text-xs font-mono text-muted-foreground print:text-black/70 flex flex-wrap items-center gap-x-3 gap-y-0.5">
                        {activeCitation.gr_number && <span>{activeCitation.gr_number}</span>}
                        {activeCitation.decision_date && <span>{new Date(activeCitation.decision_date).toLocaleDateString()}</span>}
                        {activeCitation.citation && !activeCitation.provision && <span className="truncate max-w-full">{activeCitation.citation}</span>}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0 print:hidden">
                      <Button variant="outline" size="sm" onClick={() => setExpanded((p) => !p)} className="text-xs h-8" title="Expand screen size" aria-label="Expand fullscreen view">
                        {expanded ? <><Minimize2 className="h-3.5 w-3.5 mr-1" />Collapse</> : <><Maximize2 className="h-3.5 w-3.5 mr-1" />Expand</>}
                      </Button>
                      <Button variant="outline" size="sm" onClick={() => handleExport(activeCitation)} disabled={exporting} className="text-xs h-8" title="Download citation as Markdown"><Download className="h-3.5 w-3.5 mr-1 text-accent" />Download .md</Button>
                      <Button variant="outline" size="sm" onClick={handlePrint} className="text-xs h-8" title="Print citation"><Printer className="h-3.5 w-3.5 mr-1" />Print</Button>
                      <Button variant="ghost" size="icon" onClick={() => handleOpenEdit(activeCitation)} className="h-8 w-8 text-muted-foreground hover:text-foreground" title="Edit citation"><Edit2 className="h-4 w-4" /></Button>
                      <Button variant="ghost" size="icon" onClick={() => setDeleteCitationId(activeCitation.id)} className="h-8 w-8 text-muted-foreground hover:text-destructive" title="Delete citation"><Trash2 className="h-4 w-4" /></Button>
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="p-6 print:p-0 print:pt-4 space-y-4">
                  {(activeCitation.provision || activeCitation.citation) && (
                    <div>
                      <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground mb-1">Provision / Citation</p>
                      <p className="font-mono text-sm text-foreground">{activeCitation.provision || activeCitation.citation}</p>
                      {activeCitation.provision && activeCitation.citation && <p className="font-mono text-xs text-muted-foreground mt-1">{activeCitation.citation}</p>}
                    </div>
                  )}
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Formatted Reference</p>
                      <Button variant="ghost" size="sm" className="h-6 px-2 text-[10px]" onClick={() => handleCopyReference(activeCitation)}><Copy className="h-3 w-3 mr-1" />Copy</Button>
                    </div>
                    <p className="text-sm leading-relaxed">{formatCitationReference(activeCitation)}</p>
                  </div>
                  {!isRichTextEmpty(activeCitation.notes) && (
                    <div>
                      <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground mb-1">Notes / Doctrine</p>
                      <div className="ql-snow">
                        <div className="digest-rich-content ql-editor !p-0 text-sm leading-relaxed" dangerouslySetInnerHTML={{ __html: normalizeRichText(activeCitation.notes) }} />
                      </div>
                    </div>
                  )}
                  {(() => { const links = linksByCitationId[activeCitation.id] || []; return links.length > 0 ? (
                    <div>
                      <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground mb-2">Linked Case Digests</p>
                      <div className="flex flex-wrap gap-1.5">
                        {links.map((d) => (
                          <button key={d.id} type="button" onClick={() => navigate(`/digests/${d.id}`)} className="inline-flex items-center gap-1 rounded border border-border bg-muted/30 px-2 py-1 text-xs text-foreground/80 hover:bg-muted" title={d.gr_number || d.case_title}>
                            <Link2 className="h-3 w-3 text-accent" /><span className="max-w-[220px] truncate">{d.case_title}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : null; })()}
                  {safeHref(activeCitation.source_url) ? (
                    <a href={safeHref(activeCitation.source_url)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs text-accent hover:underline">Official Source <ExternalLink className="h-3 w-3" /></a>
                  ) : activeCitation.source_url ? <span className="text-xs text-muted-foreground">Unsafe URL hidden</span> : null}
                </CardContent>
              </Card>
            ) : (
              <Card className="p-12 text-center border-dashed print:hidden"><p className="text-sm text-muted-foreground">Select a citation to read or edit its contents.</p></Card>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-4 print:hidden">
          {loading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">{[1,2,3,4,5,6].map((n) => <Card key={n} className="animate-pulse h-52 bg-muted/30" />)}</div>
          ) : filteredCitations.length === 0 ? (
            <EmptyState iconType="citations" title="No legal citations cataloged" description={searchQuery || typeFilter !== 'all' || digestFilter || selectedSubject !== 'all' ? 'No authorities matched your filters.' : 'Catalog statutory provisions, constitutional doctrines, and jurisprudence. Save authorities in Case Digests to auto-consolidate here.'} actionLabel="Add Legal Authority" onAction={handleOpenCreate} />
          ) : (
            groupedCitations.map((group) => (
              <section key={group.key} className="space-y-3">
                <div className="flex items-center gap-2 px-1 pt-1">
                  <Badge variant="outline" className="text-[10px] font-mono border-l-2 pl-1.5" style={{ borderLeftColor: group.color || '#8B1E1E' }}>{group.label}</Badge>
                  <span className="text-[10px] text-muted-foreground">{group.citations.length} citation{group.citations.length === 1 ? '' : 's'}</span>
                  <span className="text-[10px] text-muted-foreground/70">click a tile to expand</span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                  {group.citations.map((cit) => {
                    const isSelected = activeCitation?.id === cit.id;
                    const digestLinks = linksByCitationId[cit.id] || [];
                    return (
                      <Card key={cit.id} role="button" tabIndex={0} aria-label={`Open citation ${cit.authority_title}`} onClick={() => openExpanded(cit)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openExpanded(cit); } }} className={`h-full flex flex-col border-border hover:shadow-md transition-shadow cursor-pointer ${isSelected ? 'ring-2 ring-primary border-primary' : ''}`}>
                        <div className="h-1.5 w-full rounded-t-xl" style={{ backgroundColor: group.color || '#8B1E1E' }} />
                        <CardHeader className="pb-2">
                          <div className="flex items-start justify-between gap-2">
                            <div className="space-y-1.5 min-w-0">
                              <Badge variant="outline" className="text-[9px] font-mono w-fit">{typeLabel(cit.authority_type)}</Badge>
                              <CardTitle className="font-serif text-base leading-snug line-clamp-2 break-words min-w-0">{cit.authority_title}</CardTitle>
                            </div>
                            {digestLinks.length > 0 && <Badge variant="secondary" className="text-[9px] shrink-0" title={`${digestLinks.length} linked case digest(s)`}>{digestLinks.length}</Badge>}
                          </div>
                          {(cit.provision || cit.citation) && <CardDescription className="font-mono text-[11px] line-clamp-1 mt-1">{cit.provision || cit.citation}</CardDescription>}
                        </CardHeader>
                        <CardContent className="flex-1 pt-0 pb-3 text-xs text-muted-foreground space-y-2">
                          {!isRichTextEmpty(cit.notes) ? <p className="line-clamp-3 leading-relaxed">{richTextToPlainText(cit.notes)}</p> : <p className="italic text-muted-foreground/70">No notes yet.</p>}
                          <div className="flex items-center justify-between gap-2 text-[10px] font-mono text-muted-foreground/80">
                            <span className="truncate">{cit.gr_number || ' '}</span>
                            {cit.decision_date && <span className="shrink-0">{new Date(cit.decision_date).toLocaleDateString()}</span>}
                          </div>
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

      {viewMode === 'grid' && activeCitation && (
        <Card className="hidden print:block study-note-isolated-print border-none shadow-none">
          <CardHeader className="pb-4 border-b border-black">
            {activeCitation.subjects && <Badge variant="outline" className="font-mono text-xs w-fit print:border-black print:text-black">{activeCitation.subjects.subject_name}</Badge>}
            <CardTitle className="font-serif text-2xl tracking-tight print:text-black">{activeCitation.authority_title}</CardTitle>
            <div className="text-xs font-mono text-black/70">{typeLabel(activeCitation.authority_type)}{activeCitation.gr_number ? ` • ${activeCitation.gr_number}` : ''}</div>
          </CardHeader>
          <CardContent className="pt-4 space-y-3">
            {(activeCitation.provision || activeCitation.citation) && <p className="text-sm font-mono"><span className="font-semibold font-sans">Provision:</span> {activeCitation.provision || activeCitation.citation}</p>}
            <p className="text-sm"><span className="font-semibold">Reference:</span> {formatCitationReference(activeCitation)}</p>
            {!isRichTextEmpty(activeCitation.notes) && (
              <div className="ql-snow">
                <div className="digest-rich-content ql-editor !p-0 text-sm leading-relaxed" dangerouslySetInnerHTML={{ __html: normalizeRichText(activeCitation.notes) }} />
              </div>
            )}
          </CardContent>
        </Card>
      )}

      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="max-w-[calc(100%-2rem)] md:max-w-lg">
          <DialogHeader>
            <DialogTitle className="font-serif text-xl">{editingCitation ? 'Edit Legal Authority' : 'Add Legal Citation'}</DialogTitle>
            <DialogDescription className="text-xs">Record statutes, constitutional provisions, or jurisprudence for legal reference.</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSave} className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="authTitle">Authority Name / Title *</Label>
              <Input id="authTitle" value={authorityTitle} onChange={(e) => setAuthorityTitle(e.target.value)} placeholder="e.g. 1987 Philippine Constitution / Civil Code of the Philippines" required />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Classification</Label>
                <Select value={authorityType} onValueChange={setAuthorityType}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{AUTHORITY_TYPES.map((t) => (<SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>))}</SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Linked Subject</Label>
                <Select value={subjectId} onValueChange={setSubjectId}>
                  <SelectTrigger><SelectValue placeholder="Choose subject" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">-- General --</SelectItem>
                    {subjects.map((s) => (<SelectItem key={s.id} value={s.id}>{s.subject_name}</SelectItem>))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="provision">Article / Section / Provision</Label>
                <Input id="provision" value={provision} onChange={(e) => setProvision(e.target.value)} placeholder="e.g. Article II, Section 16" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="citationText">Formal Citation / Identifier</Label>
                <Input id="citationText" value={citationText} onChange={(e) => setCitationText(e.target.value)} placeholder="e.g. Const. (1987), art. II, § 16" />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="grNumber">G.R. / Case Number</Label>
                <Input id="grNumber" value={grNumber} onChange={(e) => setGrNumber(e.target.value)} placeholder="G.R. No. 000000" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="decisionDate">Decision Date</Label>
                <Input id="decisionDate" type="date" value={decisionDate} onChange={(e) => setDecisionDate(e.target.value)} />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="sourceUrl">Source URL</Label>
              <Input id="sourceUrl" type="url" value={sourceUrl} onChange={(e) => setSourceUrl(e.target.value)} placeholder="https://elibrary.judiciary.gov.ph/..." />
            </div>
            <div className="space-y-2">
              <Label htmlFor="citNotes">Notes / Elements / Doctrine</Label>
              <RichTextEditor
                value={notes}
                onChange={setNotes}
                placeholder="Key doctrine, elements, or recitation significance..."
                editorClassName="[&_.ql-editor]:min-h-[140px]"
              />
            </div>
            <DialogFooter className="pt-4 border-t border-border">
              <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={saving}>{saving ? 'Saving...' : editingCitation ? 'Update Citation' : 'Save Citation'}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={expanded && !!activeCitation} onOpenChange={setExpanded}>
        <DialogContent ref={expandedContentRef} onTouchStart={handleExpandedTouchStart} onTouchEnd={handleExpandedTouchEnd} className="max-w-[calc(100%-2rem)] md:max-w-6xl w-[95vw] max-h-[90vh] overflow-y-auto">
          <DialogHeader>
              <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
              <div className="flex items-center gap-2 flex-wrap">
                {activeCitation && <Badge variant="outline" className="text-[10px] font-mono">{typeLabel(activeCitation.authority_type)}</Badge>}
                {activeCitation?.subjects && <Badge variant="outline" className="font-mono text-xs min-w-0 max-w-full whitespace-normal break-words shrink-0">{activeCitation.subjects.subject_name}</Badge>}
                {(activeCitation && (linksByCitationId[activeCitation.id]?.length || 0) > 0) && <Badge variant="secondary" className="text-[10px]">{linksByCitationId[activeCitation.id].length} linked case{linksByCitationId[activeCitation.id].length === 1 ? '' : 's'}</Badge>}
              </div>
              <div className="ml-auto flex flex-wrap items-center justify-end gap-1.5 pr-6 print:hidden">
                <Button type="button" variant="outline" size="sm" onClick={() => goToAdjacent(-1)} disabled={!canGoPrev} className="text-xs h-8 px-2" title="Previous citation" aria-label="Previous citation"><ChevronLeft className="h-3.5 w-3.5" /></Button>
                <span className="text-[10px] font-mono text-muted-foreground tabular-nums">{activeIndex >= 0 ? `${activeIndex + 1}/${visibleCitations.length}` : ''}</span>
                <Button type="button" variant="outline" size="sm" onClick={() => goToAdjacent(1)} disabled={!canGoNext} className="text-xs h-8 px-2" title="Next citation" aria-label="Next citation"><ChevronRight className="h-3.5 w-3.5" /></Button>
                <Button type="button" variant="outline" size="sm" onClick={() => activeCitation && handleExport(activeCitation)} disabled={exporting} className="text-xs h-8" title="Download citation"><Download className="h-3.5 w-3.5 mr-1 text-accent" />Download</Button>
                <Button type="button" variant="outline" size="sm" onClick={handlePrint} className="text-xs h-8" title="Print citation"><Printer className="h-3.5 w-3.5 mr-1" />Print</Button>
                <Button type="button" variant="ghost" size="icon" onClick={() => { if (activeCitation) { setExpanded(false); handleOpenEdit(activeCitation); } }} className="h-8 w-8 text-muted-foreground hover:text-foreground" title="Edit citation"><Edit2 className="h-4 w-4" /></Button>
                <Button type="button" variant="ghost" size="icon" onClick={() => { if (activeCitation) { setExpanded(false); setDeleteCitationId(activeCitation.id); } }} className="h-8 w-8 text-muted-foreground hover:text-destructive" title="Delete citation"><Trash2 className="h-4 w-4" /></Button>
                <Button type="button" variant="ghost" size="sm" onClick={() => setExpanded(false)} className="text-xs h-8" aria-label="Collapse fullscreen view" title="Collapse screen size"><Minimize2 className="h-3.5 w-3.5 mr-1" />Collapse</Button>
              </div>
              <div className="w-full min-w-0 space-y-1">
                <DialogTitle className="min-w-0 break-words font-serif text-2xl tracking-tight">{activeCitation?.authority_title}</DialogTitle>
                <DialogDescription className="text-xs font-mono">
                  {activeCitation ? typeLabel(activeCitation.authority_type) : ''}{activeCitation?.gr_number ? ` • ${activeCitation.gr_number}` : ''}{activeCitation?.decision_date ? ` • ${new Date(activeCitation.decision_date).toLocaleDateString()}` : ''}
                  {visibleCitations.length > 1 && <span className="block text-[10px] text-muted-foreground/70 mt-0.5">Swipe left or right, or use the arrows, to move between citations</span>}
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>
          {activeCitation && (
            <div className="space-y-4">
              {(activeCitation.provision || activeCitation.citation) && (
                <div><p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground mb-1">Provision / Citation</p><p className="font-mono text-sm">{activeCitation.provision || activeCitation.citation}</p>{activeCitation.provision && activeCitation.citation && <p className="font-mono text-xs text-muted-foreground mt-1">{activeCitation.citation}</p>}</div>
              )}
              <div>
                <div className="flex items-center justify-between gap-2 mb-1"><p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Formatted Reference</p><Button variant="ghost" size="sm" className="h-6 px-2 text-[10px]" onClick={() => handleCopyReference(activeCitation)}><Copy className="h-3 w-3 mr-1" />Copy</Button></div>
                <p className="text-sm leading-relaxed">{formatCitationReference(activeCitation)}</p>
              </div>
              {!isRichTextEmpty(activeCitation.notes) && (
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground mb-1">Notes / Doctrine</p>
                  <div className="ql-snow">
                    <div className="digest-rich-content ql-editor !p-0 text-sm leading-relaxed" dangerouslySetInnerHTML={{ __html: normalizeRichText(activeCitation.notes) }} />
                  </div>
                </div>
              )}
              {(() => { const links = linksByCitationId[activeCitation.id] || []; return links.length > 0 ? (
                <div><p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground mb-2">Linked Case Digests</p><div className="flex flex-wrap gap-1.5">{links.map((d) => (<button key={d.id} type="button" onClick={() => { setExpanded(false); navigate(`/digests/${d.id}`); }} className="inline-flex items-center gap-1 rounded border border-border bg-muted/30 px-2 py-1 text-xs text-foreground/80 hover:bg-muted"><Link2 className="h-3 w-3 text-accent" /><span className="max-w-[220px] truncate">{d.case_title}</span></button>))}</div></div>
              ) : null; })()}
              {safeHref(activeCitation.source_url) && <a href={safeHref(activeCitation.source_url)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs text-accent hover:underline">Official Source <ExternalLink className="h-3 w-3" /></a>}
            </div>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={referenceListOpen} onOpenChange={setReferenceListOpen}>
        <DialogContent className="max-w-[calc(100%-2rem)] md:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="font-serif text-xl">Formatted Reference List</DialogTitle>
            <DialogDescription className="text-xs">Algorithmic legal bibliography compiled from your recorded authorities according to Philippine citation conventions.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <Textarea readOnly value={generatedReferenceList || 'No citations recorded to format.'} rows={12} className="font-mono text-xs bg-muted/30 leading-relaxed" />
            <div className="flex justify-between items-center text-xs text-muted-foreground">
              <span>{filteredCitations.length} authorities included</span>
              <Button variant="outline" size="sm" onClick={() => { navigator.clipboard.writeText(generatedReferenceList); toast.success('Reference list copied to clipboard'); }}>
                <Copy className="h-3.5 w-3.5 mr-1" />Copy Reference List
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deleteCitationId} onOpenChange={(open) => !open && setDeleteCitationId(null)}>
        <AlertDialogContent className="max-w-[calc(100%-2rem)] md:max-w-lg">
          <AlertDialogHeader>
            <AlertDialogTitle className="font-serif">Delete Legal Citation?</AlertDialogTitle>
            <AlertDialogDescription className="text-sm">Are you sure you want to remove this legal authority from your organizer?</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} className="bg-destructive text-destructive-foreground">Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}


