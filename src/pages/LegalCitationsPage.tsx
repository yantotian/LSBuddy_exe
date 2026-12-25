import {
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  FileText,
  LayoutGrid,
  List,
  Maximize2,
  Minimize2,
  Printer,
  Search,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { EmptyState } from '@/components/common/EmptyState';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/contexts/AuthContext';
import { fetchSubjects, supabase } from '@/db/client';
import type { LegalCitation, Subject } from '@/types/database';
import { exportCitationAsMarkdown, formatCitationReference } from '@/utils/legalCitationExport';
import { safeHref } from '@/utils/safeUrl';
import { isRichTextEmpty, normalizeRichText, richTextToPlainText } from '@/utils/richText';

type ViewMode = 'list' | 'grid';

type DigestCitation = LegalCitation & {
  case_digest_id?: string | null;
  case_digests?: { id: string; case_title: string; gr_number: string | null; subject_id?: string | null } | null;
};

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
  const [searchParams, setSearchParams] = useSearchParams();
  const citationFocus = searchParams.get('citationId') || '';
  const initialSubject = searchParams.get('subject_id') || 'all';

  const [citations, setCitations] = useState<DigestCitation[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [loading, setLoading] = useState(true);

  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');
  const [selectedSubject, setSelectedSubject] = useState(initialSubject);
  const [viewMode, setViewMode] = useState<ViewMode>(readViewMode);
  const [activeCitation, setActiveCitation] = useState<DigestCitation | null>(null);
  const [expanded, setExpanded] = useState(false);
  const keepExpandedRef = useRef(false);
  const expandedContentRef = useRef<HTMLDivElement | null>(null);
  const handledCitationFocusRef = useRef<string>('');

  const [referenceListOpen, setReferenceListOpen] = useState(false);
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
      const [{ data: sData }, { data: dData, error: dErr }] = await Promise.all([
        fetchSubjects(user.id),
        supabase
          .from('case_digests')
          .select('id, case_title, gr_number, subject_id, case_digest_authorities(*), subjects(subject_name, course_code, color_tag)')
          .eq('user_id', user.id)
          .order('case_title', { ascending: true }),
      ]);

      if (dErr) throw dErr;
      setSubjects(sData || []);

      const rows: DigestCitation[] = ((dData || []) as any[]).flatMap((d) => {
        const auths = Array.isArray(d.case_digest_authorities) ? d.case_digest_authorities : [];
        return auths.map((a: any) => ({
          id: a.id,
          user_id: user.id,
          subject_id: d.subject_id || null,
          authority_type: a.authority_type || 'other',
          authority_title: a.authority_title || '',
          citation: a.citation || null,
          gr_number: d.gr_number || null,
          decision_date: null,
          provision: a.relevant_provision || null,
          source_url: null,
          notes: a.notes || null,
          created_at: a.created_at || d.created_at || new Date().toISOString(),
          updated_at: a.created_at || d.updated_at || new Date().toISOString(),
          subjects: d.subjects || null,
          case_digest_id: d.id,
          case_digests: { id: d.id, case_title: d.case_title, gr_number: d.gr_number || null, subject_id: d.subject_id || null },
        }));
      }).sort((a, b) => (a.authority_title || '').localeCompare(b.authority_title || ''));

      setCitations(rows);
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
    return matchesSearch && matchesType && matchesSubject;
  };

  const filteredCitations = useMemo(
    () => citations.filter(matchesFilters),
    [citations, searchQuery, typeFilter, selectedSubject]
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

  useEffect(() => {
    if (citationFocus) {
      if (handledCitationFocusRef.current === citationFocus) return;
      const target = citations.find((c) => c.id === citationFocus);
      if (target) {
        setActiveCitation((prev) => (prev?.id === target.id ? prev : target));
        const s = target.subject_id || 'all';
        if (s !== selectedSubject) setSelectedSubject(s);
        handledCitationFocusRef.current = citationFocus;
      } else if (!loading) {
        setActiveCitation(null);
        handledCitationFocusRef.current = citationFocus;
      }
      return;
    }
    handledCitationFocusRef.current = '';
    if (filteredCitations.length === 0) { setActiveCitation(null); return; }
    setActiveCitation((prev) => (prev && filteredCitations.some((c) => c.id === prev.id) ? prev : filteredCitations[0]));
  }, [citations, searchQuery, typeFilter, selectedSubject, citationFocus, loading]);

  const handleExport = (cit: DigestCitation) => {
    setExporting(true);
    try {
      const caseName = cit.case_digests?.case_title;
      const res = exportCitationAsMarkdown(cit as unknown as LegalCitation, cit.subjects?.subject_name, caseName ? [caseName] : []);
      if (res.success) toast.success(res.message); else toast.error(res.message);
    } finally { setExporting(false); }
  };

  const handlePrint = () => {
    if (!activeCitation) return;
    const doPrint = () => { window.requestAnimationFrame(() => { window.requestAnimationFrame(() => window.print()); }); };
    if (expanded) { setExpanded(false); window.setTimeout(doPrint, 150); } else { doPrint(); }
  };

  const handleCopyReference = async (cit: DigestCitation) => {
    try { await navigator.clipboard.writeText(formatCitationReference(cit)); toast.success('Citation copied'); }
    catch { toast.error('Copy failed'); }
  };

  const generatedReferenceList = filteredCitations
    .map((c, i) => `${i + 1}. ${formatCitationReference(c)}`)
    .join('\n');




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
  const openExpanded = (cit: DigestCitation) => {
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
          <p className="text-sm text-muted-foreground max-w-3xl">Authorities and statutory bases pulled from your Case Digest entries (I. Legal Authorities &amp; Statutory Basis). Edit them in the source case digest.</p>
          <p className="text-[11px] text-muted-foreground/80">{citations.length} citation{citations.length === 1 ? '' : 's'} cataloged{filteredCitations.length !== citations.length ? ` · ${filteredCitations.length} shown` : ''}</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap shrink-0">
          <Button variant="outline" onClick={() => setReferenceListOpen(true)}>
            <FileText className="h-4 w-4 mr-1.5" />
            Format Reference List
          </Button>
        </div>
      </div>



      <div className="print:hidden flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input placeholder="Search authority title, provision, G.R. number..." value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} className="pl-9" />
        </div>
        <Select value={selectedSubject} onValueChange={(value) => {
          setSelectedSubject(value);
          if (searchParams.get('citationId')) {
            setSearchParams((prev) => { const p = new URLSearchParams(prev); p.delete('citationId'); return p; }, { replace: true });
          }
        }}>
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
              <EmptyState iconType="citations" title="No legal authorities found" description={searchQuery || typeFilter !== 'all' || selectedSubject !== 'all' ? 'No authorities matched your filters.' : 'Add authorities in a Case Digest (I. Legal Authorities & Statutory Basis) to see them here.'} />
            ) : (
              groupedCitations.map((group) => (
                <div key={group.key} className="space-y-2">
                  <div className="flex items-center gap-2 px-1 pt-1">
                    <Badge variant="outline" className="text-[10px] font-mono border-l-2 pl-1.5" style={{ borderLeftColor: group.color || '#8B1E1E' }}>{group.label}</Badge>
                    <span className="text-[10px] text-muted-foreground">{group.citations.length} citation{group.citations.length === 1 ? '' : 's'}</span>
                  </div>
                  {group.citations.map((cit) => {
                    const isSelected = activeCitation?.id === cit.id;
                    return (
                      <Card key={cit.id} role="button" tabIndex={0} aria-label={`Open citation ${cit.authority_title}`} className={`transition-all border-border hover:shadow-xs cursor-pointer ${isSelected ? 'ring-2 ring-primary border-primary bg-card' : 'bg-card/70 hover:bg-card'}`} onClick={() => openExpanded(cit)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openExpanded(cit); } }}>
                        <CardHeader className="py-3 px-4">
                          <div className="space-y-1.5 min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <Badge variant="outline" className="text-[9px] font-mono">{typeLabel(cit.authority_type)}</Badge>
                            </div>
                            <CardTitle className="font-serif text-base leading-snug line-clamp-2">{cit.authority_title}</CardTitle>
                            {(cit.provision || cit.citation || cit.gr_number) && (
                              <p className="text-[11px] text-muted-foreground line-clamp-1 font-mono">
                                {richTextToPlainText(cit.provision || cit.citation || '')}{(cit.provision || cit.citation) && cit.gr_number ? ' · ' : ''}{cit.gr_number || ''}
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

                      </div>
                      <CardTitle className="font-semibold min-w-0 break-words font-serif text-2xl tracking-tight print:text-2xl print:text-black">{activeCitation.authority_title}</CardTitle>
                      <div className="text-xs font-mono text-muted-foreground print:text-black/70 flex flex-wrap items-center gap-x-3 gap-y-0.5">
                        {activeCitation.gr_number && <span>{activeCitation.gr_number}</span>}
                        {activeCitation.decision_date && <span>{new Date(activeCitation.decision_date).toLocaleDateString()}</span>}
                        {activeCitation.citation && !activeCitation.provision && <span className="truncate max-w-full">{richTextToPlainText(activeCitation.citation)}</span>}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0 print:hidden">
                      <Button variant="outline" size="sm" onClick={() => setExpanded((p) => !p)} className="text-xs h-8" title="Expand screen size" aria-label="Expand fullscreen view">
                        {expanded ? <><Minimize2 className="h-3.5 w-3.5 mr-1" />Collapse</> : <><Maximize2 className="h-3.5 w-3.5 mr-1" />Expand</>}
                      </Button>
                      <Button variant="outline" size="sm" onClick={() => handleExport(activeCitation)} disabled={exporting} className="text-xs h-8" title="Download citation as Markdown"><Download className="h-3.5 w-3.5 mr-1 text-accent" />Download .md</Button>
                      <Button variant="outline" size="sm" onClick={handlePrint} className="text-xs h-8" title="Print citation"><Printer className="h-3.5 w-3.5 mr-1" />Print</Button>
                      {activeCitation.case_digest_id && <Button variant="outline" size="sm" asChild className="text-xs h-8"><Link to={`/digests/${activeCitation.case_digest_id}`}><ExternalLink className="h-3.5 w-3.5 mr-1" />Open Digest</Link></Button>}
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="p-6 print:p-0 print:pt-4 space-y-4">
                  {(activeCitation.provision || activeCitation.citation) && (
                    <div>
                      <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground mb-1">Provision / Citation</p>
                      <p className="font-mono text-sm text-foreground">{richTextToPlainText(activeCitation.provision || activeCitation.citation || '')}</p>
                      {activeCitation.provision && activeCitation.citation && <p className="font-mono text-xs text-muted-foreground mt-1">{richTextToPlainText(activeCitation.citation)}</p>}
                    </div>
                  )}
                  {activeCitation.case_digests?.case_title && (
                    <div>
                      <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground mb-1">Source Case Digest</p>
                      <p className="text-sm">{activeCitation.case_digests.case_title}{activeCitation.case_digests.gr_number ? ` (${activeCitation.case_digests.gr_number})` : ''}</p>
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
            <EmptyState iconType="citations" title="No legal authorities found" description={searchQuery || typeFilter !== 'all' || selectedSubject !== 'all' ? 'No authorities matched your filters.' : 'Add authorities in a Case Digest (I. Legal Authorities & Statutory Basis) to see them here.'} />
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
                    return (
                      <Card key={cit.id} role="button" tabIndex={0} aria-label={`Open citation ${cit.authority_title}`} onClick={() => openExpanded(cit)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openExpanded(cit); } }} className={`h-full flex flex-col border-border hover:shadow-md transition-shadow cursor-pointer ${isSelected ? 'ring-2 ring-primary border-primary' : ''}`}>
                        <div className="h-1.5 w-full rounded-t-xl" style={{ backgroundColor: group.color || '#8B1E1E' }} />
                        <CardHeader className="pb-2">
                          <div className="flex items-start justify-between gap-2">
                            <div className="space-y-1.5 min-w-0">
                              <Badge variant="outline" className="text-[9px] font-mono w-fit">{typeLabel(cit.authority_type)}</Badge>
                              <CardTitle className="font-serif text-base leading-snug line-clamp-2 break-words min-w-0">{cit.authority_title}</CardTitle>
                            </div>
                          </div>
                          {(cit.provision || cit.citation) && <CardDescription className="font-mono text-[11px] line-clamp-1 mt-1">{richTextToPlainText(cit.provision || cit.citation || '')}</CardDescription>}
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
            <div className="text-xs font-mono text-black/70">{typeLabel(activeCitation.authority_type)}{activeCitation.gr_number ? ` â€¢ ${activeCitation.gr_number}` : ''}</div>
          </CardHeader>
          <CardContent className="pt-4 space-y-3">
            {(activeCitation.provision || activeCitation.citation) && <p className="text-sm font-mono"><span className="font-semibold font-sans">Provision:</span> {richTextToPlainText(activeCitation.provision || activeCitation.citation || '')}</p>}
            <p className="text-sm"><span className="font-semibold">Reference:</span> {formatCitationReference(activeCitation)}</p>
            {!isRichTextEmpty(activeCitation.notes) && (
              <div className="ql-snow">
                <div className="digest-rich-content ql-editor !p-0 text-sm leading-relaxed" dangerouslySetInnerHTML={{ __html: normalizeRichText(activeCitation.notes) }} />
              </div>
            )}
          </CardContent>
        </Card>
      )}


      <Dialog open={referenceListOpen} onOpenChange={setReferenceListOpen}>
        <DialogContent className="max-w-[calc(100%-2rem)] md:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="font-serif text-xl">Formatted Reference List</DialogTitle>
            <DialogDescription className="text-xs">References compiled from case digest authorities (I. Legal Authorities &amp; Statutory Basis).</DialogDescription>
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
      <Dialog open={expanded && !!activeCitation} onOpenChange={setExpanded}>
        <DialogContent className="max-w-[calc(100%-2rem)] md:max-w-6xl w-[95vw] max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
              <div className="flex items-center gap-2 flex-wrap">
                {activeCitation && <Badge variant="outline" className="text-[10px] font-mono">{typeLabel(activeCitation.authority_type)}</Badge>}
                {activeCitation?.subjects && <Badge variant="outline" className="font-mono text-xs min-w-0 max-w-full whitespace-normal break-words shrink-0">{activeCitation.subjects.subject_name}</Badge>}
              </div>
              <div className="ml-auto flex flex-wrap items-center justify-end gap-1.5 pr-6 print:hidden">
                <Button type="button" variant="outline" size="sm" onClick={() => goToAdjacent(-1)} disabled={!canGoPrev} className="text-xs h-8 px-2" title="Previous citation" aria-label="Previous citation"><ChevronLeft className="h-3.5 w-3.5" /></Button>
                <span className="text-[10px] font-mono text-muted-foreground tabular-nums">{activeIndex >= 0 ? `${activeIndex + 1}/${visibleCitations.length}` : ''}</span>
                <Button type="button" variant="outline" size="sm" onClick={() => goToAdjacent(1)} disabled={!canGoNext} className="text-xs h-8 px-2" title="Next citation" aria-label="Next citation"><ChevronRight className="h-3.5 w-3.5" /></Button>
                <Button type="button" variant="outline" size="sm" onClick={() => activeCitation && handleExport(activeCitation)} disabled={exporting} className="text-xs h-8" title="Download citation"><Download className="h-3.5 w-3.5 mr-1 text-accent" />Download</Button>
                <Button type="button" variant="outline" size="sm" onClick={handlePrint} className="text-xs h-8" title="Print citation"><Printer className="h-3.5 w-3.5 mr-1" />Print</Button>
                {activeCitation?.case_digest_id && <Button type="button" variant="outline" size="sm" asChild className="text-xs h-8"><Link to={`/digests/${activeCitation.case_digest_id}`}><ExternalLink className="h-3.5 w-3.5 mr-1" />Open Digest</Link></Button>}
                <Button type="button" variant="ghost" size="sm" onClick={() => setExpanded(false)} className="text-xs h-8" aria-label="Collapse fullscreen view" title="Collapse screen size"><Minimize2 className="h-3.5 w-3.5 mr-1" />Collapse</Button>
              </div>
              <div className="w-full min-w-0 space-y-1">
                <DialogTitle className="min-w-0 break-words font-serif text-2xl tracking-tight">{activeCitation?.authority_title}</DialogTitle>
                <DialogDescription className="text-xs font-mono">
                  {activeCitation ? typeLabel(activeCitation.authority_type) : ''}{activeCitation?.gr_number ? ` · ${activeCitation.gr_number}` : ''}{activeCitation?.decision_date ? ` · ${new Date(activeCitation.decision_date).toLocaleDateString()}` : ''}
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>
          {activeCitation && (
            <div className="space-y-4">
              {(activeCitation.provision || activeCitation.citation) && (
                <div><p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground mb-1">Provision / Citation</p><p className="font-mono text-sm">{richTextToPlainText(activeCitation.provision || activeCitation.citation || '')}</p>{activeCitation.provision && activeCitation.citation && <p className="font-mono text-xs text-muted-foreground mt-1">{richTextToPlainText(activeCitation.citation)}</p>}</div>
              )}
              {activeCitation.case_digests?.case_title && (
                <div><p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground mb-1">Source Case Digest</p><p className="text-sm">{activeCitation.case_digests.case_title}{activeCitation.case_digests.gr_number ? ` (${activeCitation.case_digests.gr_number})` : ''}</p></div>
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
              {safeHref(activeCitation.source_url) && <a href={safeHref(activeCitation.source_url)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs text-accent hover:underline">Official Source <ExternalLink className="h-3 w-3" /></a>}
            </div>
          )}
        </DialogContent>
      </Dialog>    </div>
  );
}


