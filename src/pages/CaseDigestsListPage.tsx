import { useState, useEffect, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { fetchSubjects, supabase } from '@/db/client';
import type { CaseDigest, Subject } from '@/types/database';
import { Card, CardContent, CardDescription, CardHeader, CardTitle, CardFooter } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { EmptyState } from '@/components/common/EmptyState';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { toast } from 'sonner';
import {
  Plus,
  Search,
  Star,
  Copy,
  Trash2,
  Edit2,
  Tag,
  X,
  Presentation,
  Upload,
  Loader2,
} from 'lucide-react';
import { BarReviewDeckModal } from '@/components/digest/BarReviewDeckModal';
import { richTextToPlainText } from '@/utils/richText';

export default function CaseDigestsListPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const [digests, setDigests] = useState<CaseDigest[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [loading, setLoading] = useState(true);

  // Filters (URL-backed so Back/refresh preserves state)
  const searchQuery = searchParams.get('q') || '';
  const doctrineQuery = searchParams.get('doctrine') || '';
  const selectedTag = searchParams.get('tag') || 'all';
  const selectedSubject = searchParams.get('subject_id') || 'all';
  const selectedStatus = searchParams.get('status') || 'all';
  const onlyFavorites = searchParams.get('fav') === '1';

  const updateFilters = (updates: Record<string, string | boolean | null | undefined>) => {
    const next = new URLSearchParams(searchParams);
    const setOrDelete = (key: string, value: string | boolean | null | undefined, defaultValue: string | boolean) => {
      const isDefault =
        value === undefined ||
        value === null ||
        value === defaultValue ||
        (typeof value === 'string' && value.trim() === '' && defaultValue === '');
      if (isDefault) next.delete(key);
      else next.set(key, typeof value === 'boolean' ? (value ? '1' : '0') : value);
    };
    if ('q' in updates) setOrDelete('q', updates.q as string, '');
    if ('doctrine' in updates) setOrDelete('doctrine', updates.doctrine as string, '');
    if ('tag' in updates) setOrDelete('tag', updates.tag as string, 'all');
    if ('subject_id' in updates) setOrDelete('subject_id', updates.subject_id as string, 'all');
    if ('status' in updates) setOrDelete('status', updates.status as string, 'all');
    if ('fav' in updates) setOrDelete('fav', updates.fav as boolean, false);
    setSearchParams(next, { replace: true });
  };

  const listSearch = searchParams.toString();
  const fromSearch = listSearch ? `?${listSearch}` : '';
  const navState = { fromSearch };

  // Delete dialog state
  const [deleteDigestId, setDeleteDigestId] = useState<string | null>(null);

  // PDF upload state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploadingPdf, setUploadingPdf] = useState(false);

  // Bar Review Deck Modal State
  const [selectedDeckDigest, setSelectedDeckDigest] = useState<any | null>(null);

  const fetchData = async () => {
    if (!user) return;
    setLoading(true);
    try {
      const [{ data: subjectsData }, { data: digestsData, error }] = await Promise.all([
        fetchSubjects(user.id),
        supabase
          .from('case_digests')
          .select(
            'id, case_title, gr_number, decision_date, ponente, doctrine, facts, ratio_decidendi, tags, status, is_favorite, subject_id, updated_at, subjects(subject_name, course_code, color_tag), case_digest_issues(id)'
          )
          .eq('user_id', user.id)
          .order('updated_at', { ascending: false }),
      ]);

      if (error) throw error;
      setSubjects(subjectsData || []);
      setDigests(digestsData || []);
    } catch (err: any) {
      toast.error('Failed to load case digests: ' + err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [user]);

  const handleToggleFavorite = async (digest: CaseDigest, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      const nextFav = !digest.is_favorite;
      const { error } = await supabase
        .from('case_digests')
        .update({ is_favorite: nextFav })
        .eq('id', digest.id);

      if (error) throw error;
      setDigests((prev) =>
        prev.map((d) => (d.id === digest.id ? { ...d, is_favorite: nextFav } : d))
      );
      toast.success(nextFav ? 'Added to favorites' : 'Removed from favorites');
    } catch (err: any) {
      toast.error('Failed to update favorite status');
    }
  };

  const handleDuplicate = async (digestId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!user) return;
    try {
      // 1. Fetch full digest with issues and authorities
      const { data: original, error: fetchErr } = await supabase
        .from('case_digests')
        .select('*, case_digest_issues(*), case_digest_authorities(*)')
        .eq('id', digestId)
        .single();

      if (fetchErr || !original) throw fetchErr || new Error('Original digest not found');

      // 2. Clone digest
      const { id: _, created_at: __, updated_at: ___, case_digest_issues: issues, case_digest_authorities: authorities, ...rest } = original;

      const { data: clonedDigest, error: cloneErr } = await supabase
        .from('case_digests')
        .insert({
          ...rest,
          case_title: `${original.case_title} (Copy)`,
          status: 'draft',
          user_id: user.id,
        })
        .select()
        .single();

      if (cloneErr || !clonedDigest) throw cloneErr;

      // 3. Clone child issues
      if (issues && issues.length > 0) {
        const clonedIssues = issues.map((i: any) => ({
          case_digest_id: clonedDigest.id,
          issue_text: i.issue_text,
          ruling_text: i.ruling_text,
          sort_order: i.sort_order,
        }));
        await supabase.from('case_digest_issues').insert(clonedIssues);
      }

      // 4. Clone authorities
      if (authorities && authorities.length > 0) {
        const clonedAuth = authorities.map((a: any) => ({
          case_digest_id: clonedDigest.id,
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

      toast.success('Case digest duplicated successfully');
      await fetchData();
    } catch (err: any) {
      toast.error('Failed to duplicate digest: ' + err.message);
    }
  };

  const handleDelete = async () => {
    if (!deleteDigestId) return;
    try {
      const { error } = await supabase.from('case_digests').delete().eq('id', deleteDigestId);
      if (error) throw error;
      toast.success('Case digest deleted');
      setDeleteDigestId(null);
      setDigests((prev) => prev.filter((d) => d.id !== deleteDigestId));
    } catch (err: any) {
      toast.error('Failed to delete digest: ' + err.message);
    }
  };

  const handlePdfUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !user) return;
    if (!file.name.toLowerCase().endsWith('.pdf')) {
      toast.error('Please select a PDF file');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }
    setUploadingPdf(true);
    try {
      const objectPath = `${user.id}/case_digests/${Date.now()}_${file.name}`;
      const { data: uploadData, error: uploadErr } = await supabase.storage
        .from('documents')
        .upload(objectPath, file, { upsert: true });
      if (uploadErr) throw uploadErr;
      const uploadedPath = uploadData?.path || objectPath;

      // Auto-trace the uploaded PDF into a structured case digest.
      let tracedFields: Record<string, any> = {};
      let extractWarning = '';
      try {
        const { data: extractData, error: extractErr } = await supabase.functions.invoke(
          'extract-case-digest',
          { body: { path: uploadedPath, bucket: 'documents' } }
        );
        const payload = extractData?.data?.fields ? extractData.data : extractData;
        if (!extractErr && payload?.fields) {
          tracedFields = payload.fields;
        } else if (payload?.warning) {
          extractWarning = String(payload.warning);
        } else if (extractErr?.message) {
          extractWarning = String(extractErr.message);
        }
      } catch (err: any) {
        extractWarning = err?.message || 'Extraction failed';
      }

      const { data: inserted, error: insertErr } = await supabase
        .from('case_digests')
        .insert({
          user_id: user.id,
          case_title:
            (tracedFields.case_title && String(tracedFields.case_title).trim()) ||
            file.name.replace(/\.pdf$/i, ''),
          status: 'completed',
          pdf_path: uploadedPath,
          tags: [],
          petitioner: tracedFields.petitioner || null,
          respondent: tracedFields.respondent || null,
          gr_number: tracedFields.gr_number || null,
          decision_date: tracedFields.decision_date || null,
          ponente: tracedFields.ponente || null,
          area_of_law: tracedFields.area_of_law || null,
          facts: tracedFields.facts || null,
          procedural_history: tracedFields.procedural_history || null,
          arguments_contentions: tracedFields.arguments_contentions || tracedFields.arguments || null,
          ratio_decidendi: tracedFields.ratio_decidendi || null,
          doctrine: tracedFields.doctrine || null,
          disposition: tracedFields.disposition || null,
          template_type: ['standard','fir','fird','recitation','law_student','custom'].includes(String(tracedFields.template_type)) ? tracedFields.template_type : 'standard',
        })
        .select()
        .single();
      if (insertErr) throw insertErr;

      const tracedIssues = Array.isArray(tracedFields.issues)
        ? tracedFields.issues
            .filter((i: any) => i && String(i.issue_text || '').trim())
            .map((i: any, idx: number) => ({
              case_digest_id: inserted.id,
              issue_text: String(i.issue_text).trim(),
              ruling_text: String(i.ruling_text || '').trim() || 'Ruling not specified',
              sort_order: idx + 1,
            }))
        : [];
      if (tracedIssues.length > 0) {
        await supabase.from('case_digest_issues').insert(tracedIssues);
      }

      if (Object.keys(tracedFields).length > 0) {
        toast.success('PDF case digest uploaded and traced');
      } else {
        toast.warning(extractWarning || 'PDF uploaded, but no readable text was found. Fill in the form manually.');
      }
      await fetchData();
      if (inserted?.id) {
        navigate(`/digests/${inserted.id}/edit`, { state: navState });
      }
    } catch (err: any) {
      toast.error('Failed to upload PDF digest: ' + (err?.message || err));
    } finally {
      setUploadingPdf(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  // Extract unique custom tag chips from case digests
  const allTags = Array.from(
    new Set(
      digests
        .flatMap((d) => d.tags || [])
        .filter((t): t is string => !!t && t.trim().length > 0)
    )
  ).sort();

  const filteredDigests = digests.filter((d) => {
    const matchesSearch =
      (d.case_title ?? "").toLowerCase().includes(searchQuery.toLowerCase()) ||
      (d.gr_number && d.gr_number.toLowerCase().includes(searchQuery.toLowerCase())) ||
      (d.tags && d.tags.some((t) => t.toLowerCase().includes(searchQuery.toLowerCase())));

    const doctrineText = richTextToPlainText(d.doctrine).toLowerCase();
    const ratioText = richTextToPlainText(d.ratio_decidendi).toLowerCase();
    const doctrineNeedle = doctrineQuery.toLowerCase().trim();
    const matchesDoctrine =
      !doctrineNeedle || doctrineText.includes(doctrineNeedle) || ratioText.includes(doctrineNeedle);

    const matchesTag =
      selectedTag === 'all' || (d.tags && d.tags.includes(selectedTag));

    const matchesSubject = selectedSubject === 'all' || d.subject_id === selectedSubject;
    const matchesStatus = selectedStatus === 'all' || d.status === selectedStatus;
    const matchesFav = !onlyFavorites || d.is_favorite;

    return matchesSearch && matchesDoctrine && matchesTag && matchesSubject && matchesStatus && matchesFav;
  });

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12">
      {/* Page Title & New Digest CTA */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border pb-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-serif font-bold tracking-tight text-foreground">
            Case Digest Studio
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Browse, search, edit, and export your personal library of structured Philippine case digests.
          </p>
        </div>
        <div className="flex items-center gap-2 self-start sm:self-auto">
          <input
            ref={fileInputRef}
            type="file"
            accept="application/pdf"
            className="hidden"
            onChange={handlePdfUpload}
          />
          <Button
            variant="outline"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploadingPdf}
            className="self-start sm:self-auto"
          >
            {uploadingPdf ? (
              <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />
            ) : (
              <Upload className="h-4 w-4 mr-1.5" />
            )}
            {uploadingPdf ? 'Uploading...' : 'Upload PDF Digest'}
          </Button>
          <Button onClick={() => navigate('/digests/new', { state: navState })} className="self-start sm:self-auto">
            <Plus className="h-4 w-4 mr-1.5" />
            New Digest
          </Button>
        </div>
      </div>

      {/* Search & Filters */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3">
        <div className="relative sm:col-span-2 lg:col-span-5">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search by title, G.R. number, doctrine, or tag..."
            value={searchQuery}
            onChange={(e) => updateFilters({ q: e.target.value })}
            className="pl-9"
          />
        </div>

        <div className="lg:col-span-3">
            <Select value={selectedSubject} onValueChange={(v) => updateFilters({ subject_id: v })}>
            <SelectTrigger>
              <SelectValue placeholder="Filter by subject" />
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
        </div>

        <div className="lg:col-span-2">
            <Select value={selectedStatus} onValueChange={(v) => updateFilters({ status: v })}>
            <SelectTrigger>
              <SelectValue placeholder="Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Statuses</SelectItem>
              <SelectItem value="completed">Completed</SelectItem>
              <SelectItem value="draft">Drafts</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="lg:col-span-2 flex items-center">
            <Button
              type="button"
              variant={onlyFavorites ? 'default' : 'outline'}
              size="sm"
              onClick={() => updateFilters({ fav: !onlyFavorites })}
              className="w-full text-xs h-9 justify-center"
            >
              <Star className={`h-3.5 w-3.5 mr-1.5 ${onlyFavorites ? 'fill-current' : ''}`} />
              Favorites Only
            </Button>
        </div>
      </div>

      {/* Doctrine Search & Tag Chips Filter */}
      <div className="space-y-3 p-3.5 rounded-lg border border-border/80 bg-muted/15">
        <div className="flex flex-col sm:flex-row gap-3 items-center">
          <div className="relative flex-1 w-full">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-accent" />
            <Input
              placeholder="Search legal doctrine or ratio decidendi (e.g. Intergenerational Responsibility, Due Process, Prudent Man)..."
                value={doctrineQuery}
                onChange={(e) => updateFilters({ doctrine: e.target.value })}
                className="pl-9 text-xs h-9 bg-card"
            />
            {doctrineQuery && (
              <button
                type="button"
                  onClick={() => updateFilters({ doctrine: '' })}
                className="absolute right-2.5 top-2.5 text-muted-foreground hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          {selectedTag !== 'all' && (
            <div className="flex items-center gap-1 shrink-0">
              <span className="text-xs text-muted-foreground">Filtered by tag:</span>
              <Badge variant="secondary" className="text-xs font-mono flex items-center gap-1">
                #{selectedTag}
                <X
                  className="h-3 w-3 cursor-pointer hover:text-destructive"
                  onClick={() => updateFilters({ tag: 'all' })}
                />
              </Badge>
            </div>
          )}
        </div>

        {/* Custom Tag Chips */}
        {allTags.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            <span className="text-xs font-mono text-muted-foreground flex items-center gap-1 mr-1">
              <Tag className="h-3 w-3" /> Tags:
            </span>

            <Button
              type="button"
              variant={selectedTag === 'all' ? 'default' : 'outline'}
              size="sm"
              onClick={() => updateFilters({ tag: 'all' })}
              className="h-6 text-[11px] px-2.5 rounded-full"
            >
              All Tags ({digests.length})
            </Button>

            {allTags.map((tag) => {
              const tagCount = digests.filter((d) => d.tags?.includes(tag)).length;
              const isSelected = selectedTag === tag;
              return (
                <Button
                  key={tag}
                  type="button"
                  variant={isSelected ? 'default' : 'outline'}
                  size="sm"
                  onClick={() => updateFilters({ tag: isSelected ? 'all' : tag })}
                  className={`h-6 text-[11px] px-2.5 rounded-full transition-all ${
                    isSelected ? 'font-semibold shadow-xs' : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  #{tag}
                  <span className="ml-1 opacity-70 text-[10px]">({tagCount})</span>
                </Button>
              );
            })}
          </div>
        )}
      </div>

      {/* Digests List / Grid */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <Card key={n} className="animate-pulse h-60 bg-muted/30" />
          ))}
        </div>
      ) : filteredDigests.length === 0 ? (
        <EmptyState
          iconType="scales"
          title="No case digests found"
          description={
            searchQuery || selectedSubject !== 'all' || selectedStatus !== 'all' || onlyFavorites
              ? 'No digests matched your search query or filter parameters.'
              : 'Start preparing your law school case briefs with structured issues, rulings, and statutory citations.'
          }
          actionLabel="Brief New Case"
          onAction={() => navigate('/digests/new', { state: navState })}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {filteredDigests.map((digest) => {
            const subject = digest.subjects;
            const issueCount = (digest as any).case_digest_issues?.length || 0;

            return (
              <Card
                key={digest.id}
                className="h-full flex flex-col justify-between hover:shadow-md transition-shadow duration-200 border-border group cursor-pointer"
                onClick={() => navigate(`/digests/${digest.id}`, { state: navState })}
              >
                <div>
                  {/* Top Bar with Subject & Favorite */}
                  <div className="px-5 pt-4 pb-2 flex items-center justify-between">
                    {subject ? (
                      <Badge
                        variant="outline"
                        className="text-[10px] font-mono border-l-2 pl-1.5"
                        style={{ borderLeftColor: subject.color_tag || '#8B1E1E' }}
                      >
                        {subject.course_code || subject.subject_name}
                      </Badge>
                    ) : (
                      <Badge variant="outline" className="text-[10px] text-muted-foreground">
                        General
                      </Badge>
                    )}

                    <div className="flex items-center gap-1">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 text-muted-foreground hover:text-amber-500"
                        onClick={(e) => handleToggleFavorite(digest, e)}
                        title={digest.is_favorite ? 'Remove favorite' : 'Mark favorite'}
                      >
                        <Star
                          className={`h-4 w-4 ${
                            digest.is_favorite ? 'fill-amber-500 text-amber-500' : ''
                          }`}
                        />
                      </Button>
                    </div>
                  </div>

                  <CardHeader className="pt-1 pb-2">
                    <CardTitle className="font-serif text-lg leading-snug line-clamp-2 group-hover:text-accent transition-colors">
                      {digest.case_title}
                    </CardTitle>
                    <CardDescription className="text-xs font-mono">
                      {digest.gr_number || 'No G.R. Number'}
                      {digest.decision_date ? ` • ${digest.decision_date}` : ''}
                      {digest.ponente ? ` • ${digest.ponente}` : ''}
                    </CardDescription>
                  </CardHeader>

                  <CardContent className="space-y-3 text-xs text-muted-foreground pb-3">
                    {richTextToPlainText(digest.doctrine) ? (
                      <div className="p-2.5 rounded bg-muted/40 border border-border/50 text-[11px] leading-relaxed line-clamp-3 italic text-foreground/90">
                        &ldquo;{richTextToPlainText(digest.doctrine)}&rdquo;
                      </div>
                    ) : (
                      <p className="line-clamp-3 leading-relaxed text-foreground/75">
                        {richTextToPlainText(digest.facts) || 'No facts recorded.'}
                      </p>
                    )}

                    {digest.tags && digest.tags.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {digest.tags.slice(0, 3).map((t) => (
                          <span
                            key={t}
                            className="inline-block text-[10px] bg-muted px-1.5 py-0.5 rounded text-muted-foreground"
                          >
                            #{t}
                          </span>
                        ))}
                        {digest.tags.length > 3 && (
                          <span className="text-[10px] text-muted-foreground">
                            +{digest.tags.length - 3}
                          </span>
                        )}
                      </div>
                    )}
                  </CardContent>
                </div>

                {/* Footer with actions */}
                <CardFooter className="border-t border-border/60 pt-2.5 pb-2.5 flex items-center justify-between text-xs bg-muted/20">
                  <div className="flex items-center gap-2">
                    <Badge
                      variant={digest.status === 'completed' ? 'default' : 'secondary'}
                      className="text-[10px] uppercase font-mono"
                    >
                      {digest.status}
                    </Badge>
                    <span className="text-[11px] font-mono text-muted-foreground">
                      {issueCount} {issueCount === 1 ? 'Issue' : 'Issues'}
                    </span>
                  </div>

                  <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 text-muted-foreground hover:text-accent"
                      title="Generate Bar Review Presentation Deck"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedDeckDigest(digest);
                      }}
                    >
                      <Presentation className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 text-muted-foreground hover:text-foreground"
                      title="Duplicate Digest"
                      onClick={(e) => handleDuplicate(digest.id, e)}
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 text-muted-foreground hover:text-foreground"
                      title="Edit Digest"
                      onClick={(e) => { e.stopPropagation(); navigate(`/digests/${digest.id}/edit`, { state: navState }); }}
                    >
                      <Edit2 className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 text-muted-foreground hover:text-destructive"
                      title="Delete Digest"
                      onClick={() => setDeleteDigestId(digest.id)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </CardFooter>
              </Card>
            );
          })}
        </div>
      )}

      {/* Delete Confirmation Alert */}
      <AlertDialog
        open={!!deleteDigestId}
        onOpenChange={(open) => !open && setDeleteDigestId(null)}
      >
        <AlertDialogContent className="max-w-[calc(100%-2rem)] md:max-w-lg">
          <AlertDialogHeader>
            <AlertDialogTitle className="font-serif">Delete Case Digest?</AlertDialogTitle>
            <AlertDialogDescription className="text-sm">
              Are you sure you want to delete this case digest? This action cannot be undone.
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

      {/* Bar Review Deck Generator Modal */}
      <BarReviewDeckModal
        open={!!selectedDeckDigest}
        onOpenChange={(open) => !open && setSelectedDeckDigest(null)}
        digest={selectedDeckDigest}
        subjectName={selectedDeckDigest?.subjects?.subject_name}
      />
    </div>
  );
}
