import { useState, useEffect } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/db/client';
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
import {
  Plus,
  Search,
  Copy,
  Trash2,
  Edit2,
  FileText,
  ExternalLink,
} from 'lucide-react';

export default function LegalCitationsPage() {
  const { user } = useAuth();

  const [citations, setCitations] = useState<LegalCitation[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [loading, setLoading] = useState(true);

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
      const [{ data: sData }, { data: cData, error }] = await Promise.all([
        supabase.from('subjects').select('*').eq('user_id', user.id).order('subject_name'),
        supabase
          .from('legal_citations')
          .select('*, subjects(subject_name, course_code, color_tag)')
          .eq('user_id', user.id)
          .order('authority_title', { ascending: true }),
      ]);

      if (error) throw error;
      setSubjects(sData || []);
      setCitations(cData || []);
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
      if (editingCitation) {
        const { error } = await supabase
          .from('legal_citations')
          .update({
            authority_title: authorityTitle.trim(),
            authority_type: authorityType,
            subject_id: subjectId === 'none' ? null : (subjectId || null),
            citation: citationText.trim() || null,
            gr_number: grNumber.trim() || null,
            decision_date: decisionDate || null,
            provision: provision.trim() || null,
            source_url: sourceUrl.trim() || null,
            notes: notes.trim() || null,
            updated_at: new Date().toISOString(),
          })
          .eq('id', editingCitation.id);

        if (error) throw error;
        toast.success('Citation updated');
      } else {
        const { error } = await supabase.from('legal_citations').insert({
          user_id: user.id,
          authority_title: authorityTitle.trim(),
          authority_type: authorityType,
          subject_id: subjectId === 'none' ? null : (subjectId || null),
          citation: citationText.trim() || null,
          gr_number: grNumber.trim() || null,
          decision_date: decisionDate || null,
          provision: provision.trim() || null,
          source_url: sourceUrl.trim() || null,
          notes: notes.trim() || null,
        });

        if (error) throw error;
        toast.success('Citation recorded');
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
      const { error } = await supabase.from('legal_citations').delete().eq('id', deleteCitationId);
      if (error) throw error;
      toast.success('Citation deleted');
      setDeleteCitationId(null);
      setCitations((prev) => prev.filter((c) => c.id !== deleteCitationId));
    } catch (err: any) {
      toast.error('Failed to delete citation: ' + err.message);
    }
  };

  const filteredCitations = citations.filter((c) => {
    const matchesSearch =
      (c.authority_title ?? "").toLowerCase().includes(searchQuery.toLowerCase()) ||
      (c.citation && c.citation.toLowerCase().includes(searchQuery.toLowerCase())) ||
      (c.provision && c.provision.toLowerCase().includes(searchQuery.toLowerCase())) ||
      (c.notes && c.notes.toLowerCase().includes(searchQuery.toLowerCase()));

    const matchesType = typeFilter === 'all' || c.authority_type === typeFilter;

    return matchesSearch && matchesType;
  });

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
        <div className="flex items-center gap-2">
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
            searchQuery || typeFilter !== 'all'
              ? 'No authorities matched your search or classification filter.'
              : 'Catalog statutory provisions, constitutional doctrines, and Supreme Court rulings with automated reference sheet formatting.'
          }
          actionLabel="Add Legal Authority"
          onAction={handleOpenCreate}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredCitations.map((cit) => (
            <Card
              key={cit.id}
              className="border-border hover:shadow-xs transition-shadow flex flex-col justify-between"
            >
              <CardHeader className="pb-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <Badge variant="outline" className="text-[10px] capitalize font-mono">
                        {cit.authority_type}
                      </Badge>
                      {cit.subjects && (
                        <span className="text-[11px] font-mono text-muted-foreground">
                          {cit.subjects.course_code || cit.subjects.subject_name}
                        </span>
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
          ))}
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
