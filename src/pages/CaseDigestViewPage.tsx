import {
  ArrowLeft,
  Copy,
  Download,
  Edit,
  ExternalLink,
  Loader2,
  Presentation,
  Printer,
  Star,
  Trash2,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { BarReviewDeckModal } from '@/components/digest/BarReviewDeckModal';
import { DigestDocumentView } from '@/components/digest/DigestDocumentView';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/db/client';
import type { CaseDigest } from '@/types/database';
import { exportCaseDigestToPDF, sanitizeFileName, triggerBrowserPrint } from '@/utils/pdfExport';
import { safeHref } from '@/utils/safeUrl';

export default function CaseDigestViewPage() {
  // debug
  // (placeholder)
  const { id } = useParams<{ id: string }>();
  const { user, profile } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const fromSearch = (location.state as { fromSearch?: string } | null)?.fromSearch || '';
  const backTo = fromSearch ? `/digests${fromSearch.startsWith('?') ? fromSearch : `?${fromSearch}`}` : '/digests';

  const [digest, setDigest] = useState<CaseDigest | null>(null);
  const [loading, setLoading] = useState(true);
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [pdfLoading, setPdfLoading] = useState(false);


  const [exporting, setExporting] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deckModalOpen, setDeckModalOpen] = useState(false);

  const fetchDigest = async () => {
    if (!id || !user) return;
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('case_digests')
        .select(`
          *,
          subjects(id, subject_name, course_code, color_tag),
          case_digest_issues(*),
          case_digest_authorities(*)
        `)
        .eq('id', id)
        .eq('user_id', user.id)
        .single();

      if (error) throw error;
      setDigest(data);
    } catch (err: any) {
      toast.error('Failed to load case digest: ' + err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDigest();
  }, [id, user]);





  useEffect(() => {
    if (!digest?.pdf_path) {
      if (pdfUrl) URL.revokeObjectURL(pdfUrl);
      setPdfUrl(null);
      return;
    }
    let active = true;
    setPdfLoading(true);
    supabase.storage
      .from('documents')
      .download(digest.pdf_path)
      .then(({ data, error }) => {
        if (!active) return;
        if (error || !data) {
          toast.error('Failed to load PDF digest: ' + (error?.message || 'Unknown error'));
          setPdfUrl(null);
          setPdfLoading(false);
          return;
        }
        const pdfBlob = data.type === 'application/pdf' ? data : new Blob([data], { type: 'application/pdf' });
        const url = URL.createObjectURL(pdfBlob);
        setPdfUrl(url);
        setPdfLoading(false);
      })
      .catch(() => {
        if (active) setPdfLoading(false);
      });
    return () => {
      active = false;
    };
  }, [digest?.pdf_path]);



  useEffect(() => {
    return () => {
      if (pdfUrl) URL.revokeObjectURL(pdfUrl);
    };
  }, [pdfUrl]);

  const handleToggleFavorite = async () => {
    if (!digest) return;
    try {
      const nextFav = !digest.is_favorite;
      const { error } = await supabase
        .from('case_digests')
        .update({ is_favorite: nextFav })
        .eq('id', digest.id);

      if (error) throw error;
      setDigest({ ...digest, is_favorite: nextFav });
      toast.success(nextFav ? 'Added to favorites' : 'Removed from favorites');
    } catch (err: any) {
      toast.error('Failed to update favorite status');
    }
  };

  const handleDuplicate = async () => {
    if (!digest || !user) return;
    try {
      const { data: newDigest, error: digestErr } = await supabase
        .from('case_digests')
        .insert({
          user_id: user.id,
          subject_id: digest.subject_id,
          case_title: `${digest.case_title} (Copy)`,
          petitioner: digest.petitioner,
          respondent: digest.respondent,
          gr_number: digest.gr_number,
          decision_date: digest.decision_date,
          court: digest.court,
          division: digest.division,
          ponente: digest.ponente,
          area_of_law: digest.area_of_law,
          related_subject: digest.related_subject,
          facts: digest.facts,
          procedural_history: digest.procedural_history,
          ratio_decidendi: digest.ratio_decidendi,
          doctrine: digest.doctrine,
          application_analysis: digest.application_analysis,
          disposition: digest.disposition,
          personal_notes: digest.personal_notes,
          source_url: digest.source_url,
          template_type: digest.template_type,
          custom_sections: digest.custom_sections,
          status: 'draft',
          is_favorite: false,
          tags: digest.tags || [],
        })
        .select()
        .single();

      if (digestErr || !newDigest) throw digestErr || new Error('Duplication failed');

      // Clone issues
      const issues = (digest as any).case_digest_issues || [];
      if (issues.length > 0) {
        const clonedIssues = issues.map((iss: any) => ({
          case_digest_id: newDigest.id,
          issue_text: iss.issue_text,
          ruling_text: iss.ruling_text,
          sort_order: iss.sort_order,
        }));
        await supabase.from('case_digest_issues').insert(clonedIssues);
      }

      // Clone authorities
      const authorities = (digest as any).case_digest_authorities || [];
      if (authorities.length > 0) {
        const clonedAuth = authorities.map((a: any) => ({
          case_digest_id: newDigest.id,
          authority_title: a.authority_title,
          authority_type: a.authority_type,
          citation: a.citation,
          relevant_provision: a.relevant_provision,
          notes: a.notes,
          sort_order: a.sort_order,
          legal_citation_id: a.legal_citation_id || null,
        }));
        const { error: insAuthErr } = await supabase.from('case_digest_authorities').insert(clonedAuth);
        if (insAuthErr) {
          const msg = String((insAuthErr as any)?.message || '').toLowerCase();
          if (msg.includes('legal_citation_id')) {
            const fallback = clonedAuth.map(({ legal_citation_id: _ignore, ...rest }: any) => rest);
            await supabase.from('case_digest_authorities').insert(fallback);
          } else {
            throw insAuthErr;
          }
        }
      }

      toast.success('Digest duplicated. Navigating to copy...');
      navigate(`/digests/${newDigest.id}`, { state: { fromSearch } });
    } catch (err: any) {
      toast.error('Failed to duplicate: ' + err.message);
    }
  };

  const handleDelete = async () => {
    if (!digest) return;
    try {
      const { error } = await supabase.from('case_digests').delete().eq('id', digest.id);
      if (error) throw error;
      toast.success('Case digest deleted');
      navigate(backTo);
    } catch (err: any) {
      toast.error('Failed to delete digest: ' + err.message);
    }
  };

  const handlePDFExport = async () => {
    if (!digest) return;
    setExporting(true);
    try {
      const fileName = sanitizeFileName(digest.case_title, digest.gr_number, 'Case_Digest');
      const paperSize = (profile?.preferred_paper_size as 'A4' | 'Letter' | 'Legal') || 'A4';
      await exportCaseDigestToPDF(
        {
          ...digest,
          arguments_contentions: (digest as any).arguments_contentions || (digest as any).arguments || '',
          issues: (digest as any).case_digest_issues || (digest as any).issues || [],
          authorities: (digest as any).case_digest_authorities || (digest as any).authorities || [],
        },
        fileName,
        paperSize,
        profile as any
      );
      toast.success(`Exported ${fileName} successfully`);
    } catch (err: any) {
      toast.error('PDF export failed: ' + err.message);
    } finally {
      setExporting(false);
    }
  };

  if (loading || !digest) {
    return (
      <div className="flex items-center justify-center min-h-[50vh]">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-5xl mx-auto pb-16">
      {/* Top Controls Bar */}
      <div className="print:hidden flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border pb-4">
        <div className="flex items-center gap-3">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => navigate(backTo)}
            className="text-xs text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="h-4 w-4 mr-1" />
            Back to Digests
          </Button>
          <div className="flex items-center gap-2">
            <Badge
              variant={digest.status === 'completed' ? 'default' : 'secondary'}
              className="text-[10px] uppercase font-mono"
            >
              {digest.status}
            </Badge>
            {digest.subjects && (
              <Badge variant="outline" className="text-[10px]">
                {digest.subjects.subject_name}
              </Badge>
            )}
            <Button
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-[10px]"
              onClick={() => navigate(`/citations?digest_id=${digest.id}`)}
            >
              Citations
            </Button>
          </div>
        </div>

        {/* Action Group */}
        <div className="flex flex-wrap items-center gap-2">
          {digest.source_url && safeHref(digest.source_url) && (
            <Button variant="outline" size="sm" asChild className="text-xs h-8">
              <a href={safeHref(digest.source_url)} target="_blank" rel="noopener noreferrer">
                <ExternalLink className="h-3.5 w-3.5 mr-1" />
                Official Source
              </a>
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon"
            onClick={handleToggleFavorite}
            title={digest.is_favorite ? 'Remove favorite' : 'Mark favorite'}
            className="h-8 w-8 text-muted-foreground hover:text-amber-500"
          >
            <Star
              className={`h-4 w-4 ${
                digest.is_favorite ? 'fill-amber-500 text-amber-500' : ''
              }`}
            />
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={handleDuplicate}
            className="text-xs h-8"
          >
            <Copy className="h-3.5 w-3.5 mr-1" />
            Duplicate
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              if (digest.pdf_path && pdfUrl) {
                const frame = document.getElementById('digest-printable-document') as HTMLIFrameElement | null;
                if (frame?.contentWindow) {
                  frame.contentWindow.print();
                } else {
                  window.open(pdfUrl, '_blank');
                }
              } else {
                triggerBrowserPrint('digest-printable-document', { paperSize: profile?.preferred_paper_size });
              }
            }}
            className="text-xs h-8"
          >
            <Printer className="h-3.5 w-3.5 mr-1" />
            Print Case
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={handlePDFExport}
            disabled={exporting || !!digest.pdf_path}
            className="text-xs h-8"
          >
            {exporting ? (
              <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />
            ) : (
              <Download className="h-3.5 w-3.5 mr-1" />
            )}
            PDF Export
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={() => setDeckModalOpen(true)}
            className="text-xs h-8 text-accent border-accent/40 hover:bg-accent/10"
          >
            <Presentation className="h-3.5 w-3.5 mr-1" />
            Bar Review Deck
          </Button>

          <Button
            size="sm"
            onClick={() => navigate(`/digests/${digest.id}/edit`, { state: { fromSearch } })}
            className="text-xs h-8 bg-primary text-primary-foreground"
          >
            <Edit className="h-3.5 w-3.5 mr-1" />
            Edit Digest
          </Button>

          <Button
            variant="ghost"
            size="icon"
            onClick={() => setDeleteConfirmOpen(true)}
            className="h-8 w-8 text-muted-foreground hover:text-destructive"
            title="Delete Digest"
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {/* The Printable Academic Case Digest Document */}
      <div className="border border-border/80 rounded-xl overflow-hidden shadow-sm bg-neutral-100 dark:bg-neutral-900/40 p-4 sm:p-8 print:border-none print:shadow-none print:p-0 print:bg-white">
        {digest.pdf_path ? (
          pdfUrl ? (
            <div className="relative w-full min-h-[60vh]">
              {pdfLoading && (
                <div className="absolute inset-0 flex items-center justify-center">
                  <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
                </div>
              )}

              <iframe
                id="digest-printable-document"
                src={pdfUrl}
                title={digest.case_title}
                className="w-full h-[80vh] border-0 bg-white"
              />
            </div>
          ) : (
            <div className="flex items-center justify-center min-h-[50vh]">
              <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
            </div>
          )
        ) : (
          <DigestDocumentView
            digest={digest}
            profilePreferences={profile}
            customId="digest-printable-document"
          />
        )}
      </div>

      {/* Delete Confirmation Alert */}
      <AlertDialog open={deleteConfirmOpen} onOpenChange={setDeleteConfirmOpen}>
        <AlertDialogContent className="max-w-[calc(100%-2rem)] md:max-w-lg">
          <AlertDialogHeader>
            <AlertDialogTitle className="font-serif">Delete Case Digest?</AlertDialogTitle>
            <AlertDialogDescription className="text-sm">
              Are you sure you want to permanently delete this digest for "{digest.case_title}"?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Delete Permanently
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Bar Review Presentation Deck Modal */}
      <BarReviewDeckModal
        open={deckModalOpen}
        onOpenChange={setDeckModalOpen}
        digest={digest}
        subjectName={digest.subjects?.subject_name}
      />
    </div>
  );
}
