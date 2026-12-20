import { useState, useEffect, useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { fetchSubjects, supabase } from '@/db/client';
import type { LegalCitation, Subject } from '@/types/database';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { EmptyState } from '@/components/common/EmptyState';
import { toast } from 'sonner';
import { isSafeUrl, safeHref } from '@/utils/safeUrl';
import { buildCitationKey, consolidateLegalCitationsForUser, ensureCanonicalLegalCitation } from '@/utils/legalCitationSync';
import {
  Plus,
  Search,
  Copy,
  Trash2,
  Edit2,
  FileText,
  ExternalLink,
  Link2,
  RefreshCw,
} from 'lucide-react';

type CitationDigestLink = { id: string; case_title: string; gr_number?: string | null };

export default function LegalCitationsPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const digestFilter = searchParams.get('digest_id') || '';
  const citationFocus = searchParams.get('citationId') || '';

  const [citations, setCitations] = useState<LegalCitation[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [linksByCitationId, setLinksByCitationId] = useState<Record<string, CitationDigestLink[]>>({});
  const [loading, setLoading] = useState(true);
  const [consolidating, setConsolidating] = useState(false);

  // Search & Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');

  // Modal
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

  // Reference List Export Dialog
  const [referenceListOpen, setReferenceListOpen] = useState(false);

  const [deleteCitationId, setDeleteCitationId] = useState<string | null>(null);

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
      const citationByKey = new Map<string, string>();
      for (const c of citationsRows) {
        citationByKey.set(c.citation_key || buildCitationKey(c as any), c.id);
      }
      const map: Record<string, CitationDigestLink[]> = {};
      for (const a of authorityRows) {
        const cid = a.legal_citation_id || citationByKey.get(buildCitationKey(a));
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

  useEffect(() => {
    fetchData();
  }, [user]);

  const handleOpenCreate = () => {
    setEditingCitation(null);
    setAuthorityTitle('');
    setAuthorityType('statute');
    setSubjectId('');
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
    setNotes(cit.notes || '');
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authorityTitle.trim()) {
      toast.error('Authority title is required');
      return;
    }
    if (sourceUrl.trim() && !isSafeUrl(sourceUrl)) {
      toast.error('Source URL must start with http:// or https://');
      return;
    }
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
        notes: notes.trim() || null,
      };

      if (editingCitation) {
        const key = buildCitationKey(input);
        const duplicate = citations.find((c) => c.id !== editingCitation.id && (c.citation_key || buildCitationKey(c as any)) === key);
        if (duplicate) {
          const canonical = await ensureCanonicalLegalCitation(supabase as any, user.id, { ...duplicate, ...input } as any);
          if (canonical) {
            // move links from edited row to canonical, then remove edited row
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
        const { error } = await supabase
          .from('legal_citations')
          .update({
            ...input,
            citation_key: key,
            updated_at: new Date().toISOString(),
          })
          .eq('id', editingCitation.id);
        if (error) throw error;
        toast.success('Citation updated');
      } else {
        const canonical = await ensureCanonicalLegalCitation(supabase as any, user.id, input as any);
        const existed = citations.some((c) => c.id === canonical?.id);
        toast.success(existed ? 'Existing citation reused (no duplicate created)' : 'Citation recorded');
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

  const filteredCitations = useMemo(() => citations.filter((c) => {
    const q = searchQuery.toLowerCase();
    const matchesSearch =
      (c.authority_title ?? '').toLowerCase().includes(q) ||
      (c.citation && c.citation.toLowerCase().includes(q)) ||
      (c.provision && c.provision.toLowerCase().includes(q)) ||
      (c.notes && c.notes.toLowerCase().includes(q)) ||
      (c.gr_number && c.gr_number.toLowerCase().includes(q));

    const matchesType = typeFilter === 'all' || c.authority_type === typeFilter;
    const links = linksByCitationId[c.id] || [];
    const matchesDigest = !digestFilter || links.some((d) => d.id === digestFilter);
    return matchesSearch && matchesType && matchesDigest;
  }), [citations, searchQuery, typeFilter, digestFilter, linksByCitationId]);

  // Reference List Generator (formatted according to Philippine Legal Citation standards)
  const generatedReferenceList = filteredCitations
    .map((c, i) => {
      let line = `[${i + 1}] `;
      if (c.authority_type === 'constitution') {
        line += `${c.authority_title}, ${c.provision || c.citation || ''}`.trim();
      } else if (c.authority_type === 'statute') {
        line += `${c.authority_title}${c.citation ? ` (${c.citation})` : ''}, ${c.provision || ''}`.trim();
      } else if (c.authority_type === 'jurisprudence') {
        line += `${c.authority_title}, ${c.gr_number || ''} (${c.decision_date ? new Date(c.decision_date).getFullYear() : 'Phil.'})`.trim();
      } else {
        line += `${c.authority_title}, ${c.citation || ''}`.trim();
      }
      if (c.notes) {
        line += ` — ${c.notes}`;
      }
      return line;
    })
    .join('\n\n');

  const activeDigestName = digestFilter ? (Object.values(linksByCitationId).flat().find((d) => d.id === digestFilter)?.case_title || 'selected case digest') : null;

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border pb-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-serif font-bold tracking-tight text-foreground">
            Legal Citation Organizer
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Build a personal repository of statutory provisions, constitutional doctrines, and jurisprudence with automated reference sheet formatting.
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <Button variant="outline" onClick={handleConsolidate} disabled={consolidating || loading}>
            <RefreshCw className={`h-4 w-4 mr-1.5 ${consolidating ? 'animate-spin' : ''}`} />
            Consolidate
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
        <div className="flex items-center gap-2 text-xs">
          <Badge variant="secondary" className="gap-1"><Link2 className="h-3 w-3" />Connected to: {activeDigestName}</Badge>
          <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => { const next = new URLSearchParams(searchParams); next.delete('digest_id'); setSearchParams(next, { replace: true }); }}>Clear filter</Button>
          <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => navigate(`/digests/${digestFilter}`)}>Open digest</Button>
        </div>
      )}

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search authority title, provision, G.R. number..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-9"
          />
        </div>

        <Select value={typeFilter} onValueChange={setTypeFilter}>
          <SelectTrigger className="w-full sm:w-56">
            <SelectValue placeholder="All Authorities" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Authority Types</SelectItem>
            <SelectItem value="constitution">Constitution</SelectItem>
            <SelectItem value="statute">Statute / Republic Act</SelectItem>
            <SelectItem value="jurisprudence">Jurisprudence</SelectItem>
            <SelectItem value="procedural_rule">Procedural Rule</SelectItem>
            <SelectItem value="administrative_issuance">Admin Issuance</SelectItem>
            <SelectItem value="treaty">International Treaty</SelectItem>
            <SelectItem value="other">Other</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {/* Citations List */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[1, 2, 3, 4].map((n) => (
            <Card key={n} className="animate-pulse h-36 bg-muted/30" />
          ))}
        </div>
      ) : filteredCitations.length === 0 ? (
        <EmptyState
          iconType="citations"
          title="No legal citations cataloged"
          description={
            searchQuery || typeFilter !== 'all' || digestFilter
              ? 'No authorities matched your search or filter.'
              : 'Catalog statutory provisions, constitutional doctrines, and jurisprudence with automated reference sheet formatting. Save authorities in Case Digests to auto-consolidate here.'
          }
          actionLabel="Add Legal Authority"
          onAction={handleOpenCreate}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredCitations.map((cit) => {
            const digestLinks = linksByCitationId[cit.id] || [];
            const focused = citationFocus === cit.id;
            return (
            <Card
              key={cit.id}
              className={`border-border hover:shadow-xs transition-shadow flex flex-col justify-between ${focused ? 'ring-2 ring-accent/40' : ''}`}
            >
              <CardHeader className="pb-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <Badge variant="outline" className="text-[10px] capitalize font-mono">
                        {cit.authority_type}
                      </Badge>
                      {cit.subjects && (
                        <span className="text-[11px] font-mono text-muted-foreground">
                          {cit.subjects.course_code || cit.subjects.subject_name}
                        </span>
                      )}
                      {digestLinks.length > 0 && (
                        <Badge variant="secondary" className="text-[10px]">{digestLinks.length} case digest{digestLinks.length > 1 ? 's' : ''}</Badge>
                      )}
                    </div>
                    <CardTitle className="font-serif text-lg pt-1">
                      {cit.authority_title}
                    </CardTitle>
                  </div>

                  <div className="flex items-center gap-1">
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 text-muted-foreground hover:text-foreground"
                      onClick={() => handleOpenEdit(cit)}
                    >
                      <Edit2 className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 text-muted-foreground hover:text-destructive"
                      onClick={() => setDeleteCitationId(cit.id)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>

                {(cit.provision || cit.citation) && (
                  <CardDescription className="font-mono text-xs text-foreground/90 font-medium">
                    {cit.provision || cit.citation}
                  </CardDescription>
                )}
              </CardHeader>

              <CardContent className="space-y-2 text-xs text-muted-foreground pb-3">
                {cit.notes && (
                  <p className="leading-relaxed text-foreground/80">{cit.notes}</p>
                )}
                {digestLinks.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {digestLinks.map((d) => (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => navigate(`/digests/${d.id}`)}
                        className="inline-flex items-center gap-1 rounded border border-border bg-muted/30 px-1.5 py-0.5 text-[10px] text-foreground/80 hover:bg-muted"
                        title={d.gr_number || d.case_title}
                      >
                        <Link2 className="h-2.5 w-2.5 text-accent" />
                        <span className="max-w-[180px] truncate">{d.case_title}</span>
                      </button>
                    ))}
                  </div>
                )}
                {safeHref(cit.source_url) ? (
                  <a
                    href={safeHref(cit.source_url)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] text-accent hover:underline"
                  >
                    Official Source <ExternalLink className="h-3 w-3" />
                  </a>
                ) : cit.source_url ? (
                  <span className="text-[11px] text-muted-foreground">Unsafe URL hidden</span>
                ) : null}
              </CardContent>
            </Card>
          );})}
        </div>
      )}

      {/* Form Modal */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="max-w-[calc(100%-2rem)] md:max-w-lg">
          <DialogHeader>
            <DialogTitle className="font-serif text-xl">
              {editingCitation ? 'Edit Legal Authority' : 'Add Legal Citation'}
            </DialogTitle>
            <DialogDescription className="text-xs">
              Record statutes, constitutional provisions, or jurisprudence for legal reference.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSave} className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="authTitle">Authority Name / Title *</Label>
              <Input
                id="authTitle"
                value={authorityTitle}
                onChange={(e) => setAuthorityTitle(e.target.value)}
                placeholder="e.g. 1987 Philippine Constitution / Civil Code of the Philippines"
                required
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Classification</Label>
                <Select value={authorityType} onValueChange={setAuthorityType}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="constitution">Constitution</SelectItem>
                    <SelectItem value="statute">Statute / Republic Act</SelectItem>
                    <SelectItem value="jurisprudence">Jurisprudence</SelectItem>
                    <SelectItem value="procedural_rule">Procedural Rule</SelectItem>
                    <SelectItem value="administrative_issuance">Admin Issuance</SelectItem>
                    <SelectItem value="treaty">International Treaty</SelectItem>
                    <SelectItem value="other">Other</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label>Linked Subject</Label>
                <Select value={subjectId} onValueChange={setSubjectId}>
                  <SelectTrigger>
                    <SelectValue placeholder="Choose subject" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">-- General --</SelectItem>
                    {subjects.map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        {s.subject_name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="provision">Article / Section / Provision</Label>
                <Input
                  id="provision"
                  value={provision}
                  onChange={(e) => setProvision(e.target.value)}
                  placeholder="e.g. Article II, Section 16"
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="citationText">Formal Citation / Identifier</Label>
                <Input
                  id="citationText"
                  value={citationText}
                  onChange={(e) => setCitationText(e.target.value)}
                  placeholder="e.g. Const. (1987), art. II, § 16"
                />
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
              <Input
                id="sourceUrl"
                type="url"
                value={sourceUrl}
                onChange={(e) => setSourceUrl(e.target.value)}
                placeholder="https://elibrary.judiciary.gov.ph/..."
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="citNotes">Notes / Elements / Doctrine</Label>
              <Textarea
                id="citNotes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Key doctrine, elements, or recitation significance..."
                rows={3}
              />
            </div>

            <DialogFooter className="pt-4 border-t border-border">
              <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? 'Saving...' : editingCitation ? 'Update Citation' : 'Save Citation'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Reference List Modal */}
      <Dialog open={referenceListOpen} onOpenChange={setReferenceListOpen}>
        <DialogContent className="max-w-[calc(100%-2rem)] md:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="font-serif text-xl">Formatted Reference List</DialogTitle>
            <DialogDescription className="text-xs">
              Algorithmic legal bibliography compiled from your recorded authorities according to Philippine citation conventions.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <Textarea
              readOnly
              value={generatedReferenceList || 'No citations recorded to format.'}
              rows={12}
              className="font-mono text-xs bg-muted/30 leading-relaxed"
            />
            <div className="flex justify-between items-center text-xs text-muted-foreground">
              <span>{filteredCitations.length} authorities included</span>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  navigator.clipboard.writeText(generatedReferenceList);
                  toast.success('Reference list copied to clipboard');
                }}
              >
                <Copy className="h-3.5 w-3.5 mr-1" />
                Copy Reference List
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation */}
      <AlertDialog open={!!deleteCitationId} onOpenChange={(open) => !open && setDeleteCitationId(null)}>
        <AlertDialogContent className="max-w-[calc(100%-2rem)] md:max-w-lg">
          <AlertDialogHeader>
            <AlertDialogTitle className="font-serif">Delete Legal Citation?</AlertDialogTitle>
            <AlertDialogDescription className="text-sm">
              Are you sure you want to remove this legal authority from your organizer?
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
