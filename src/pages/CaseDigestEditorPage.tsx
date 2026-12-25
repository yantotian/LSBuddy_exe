import {
  ArrowLeft,
  Download,
  Edit3,
  Eye,
  Loader2,
  MoveDown,
  MoveUp,
  Plus,
  Printer,
  Save,
  Star,
  Trash2,
  Upload,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { DigestDocumentView } from '@/components/digest/DigestDocumentView';
import { RichTextEditor } from '@/components/common/RichTextEditor';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/db/client';
import type {
  AuthorityType,
  LegalCitation,
  Subject,
  TemplateType,
} from '@/types/database';
import { ensureCanonicalLegalCitation } from '@/utils/legalCitationSync';
import { exportCaseDigestToPDF, sanitizeFileName, triggerBrowserPrint } from '@/utils/pdfExport';
import { isRichTextEmpty, normalizeRichText, richTextToPlainText } from '@/utils/richText';
import { isSafeUrl } from '@/utils/safeUrl';

export default function CaseDigestEditorPage() {
  const { id } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const initialSubjectId = searchParams.get('subject_id') || '';

  const { user, profile } = useAuth();
  const navigate = useNavigate();
  const fromSearch = (location.state as { fromSearch?: string } | null)?.fromSearch || '';
  const backToList = fromSearch ? `/digests${fromSearch.startsWith('?') ? fromSearch : `?${fromSearch}`}` : '/digests';

  const isEditing = Boolean(id && id !== 'new');

  // Subjects for dropdown
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [legalCitations, setLegalCitations] = useState<LegalCitation[]>([]);

  // Core Digest State
  const [caseTitle, setCaseTitle] = useState('');
  const [subjectId, setSubjectId] = useState<string>(initialSubjectId);
  const [petitioner, setPetitioner] = useState('');
  const [respondent, setRespondent] = useState('');
  const [grNumber, setGrNumber] = useState('');
  const [decisionDate, setDecisionDate] = useState('');
  const [ponente, setPonente] = useState('');
  const [areaOfLaw, setAreaOfLaw] = useState('');
  const [relatedSubject, setRelatedSubject] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState('');

  // Structured Text
  const [facts, setFacts] = useState('');
  const [proceduralHistory, setProceduralHistory] = useState('');
  const [argumentsContentions, setArgumentsContentions] = useState('');
  const [ratioDecidendi, setRatioDecidendi] = useState('');
  const [doctrine, setDoctrine] = useState('');
  const [applicationAnalysis, setApplicationAnalysis] = useState('');
  const [disposition, setDisposition] = useState('');
  const [personalNotes, setPersonalNotes] = useState('');

  // Issues & Rulings
  const [issues, setIssues] = useState<Array<{ id?: string; issue_text: string; ruling_text: string; sort_order: number }>>([
    { issue_text: '', ruling_text: '', sort_order: 1 },
  ]);

  // Legal Authorities
  const [authorities, setAuthorities] = useState<
    Array<{
      id?: string;
      authority_title: string;
      authority_type: AuthorityType;
      citation: string;
      relevant_provision: string;
      notes: string;
      sort_order: number;
      legal_citation_id?: string | null;
    }>
  >([]);

  // Formatting & State
  const [templateType, setTemplateType] = useState<TemplateType>(profile?.default_template || 'standard');
  const [status, setStatus] = useState<'draft' | 'completed'>('draft');
  const [isFavorite, setIsFavorite] = useState(false);

  const [loading, setLoading] = useState(isEditing);
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [activeTab, setActiveTab] = useState<'editor' | 'preview'>('editor');
  const [isDirty, setIsDirty] = useState(false);
  const pdfInputRef = useRef<HTMLInputElement | null>(null);

  // Load user subjects and legal citations (for authority linking)
  useEffect(() => {
    if (!user) return;
    Promise.all([
      supabase.from('subjects').select('*').eq('user_id', user.id).order('subject_name'),
      supabase
        .from('legal_citations')
        .select('*, subjects(subject_name, course_code, color_tag)')
        .eq('user_id', user.id)
        .order('authority_title', { ascending: true }),
    ]).then(([subjectsRes, citationsRes]) => {
      setSubjects(subjectsRes.data || []);
      setLegalCitations((citationsRes.data || []) as LegalCitation[]);
    });
  }, [user]);

  // Prefill from a navigation state payload (e.g. launched from Legal Knowledge Search)
  useEffect(() => {
    if (isEditing) return;
    const state = (location.state || {}) as any;
    if (!state || (!state.caseTitle && !state.facts && !state.grNumber)) return;
    if (state.caseTitle) setCaseTitle(String(state.caseTitle));
    if (state.petitioner) setPetitioner(String(state.petitioner));
    if (state.respondent) setRespondent(String(state.respondent));
    if (state.grNumber) setGrNumber(String(state.grNumber));
    if (state.decisionDate) setDecisionDate(String(state.decisionDate));
    if (state.ponente) setPonente(String(state.ponente));
    if (state.areaOfLaw) setAreaOfLaw(String(state.areaOfLaw));
    if (state.sourceUrl) setSourceUrl(String(state.sourceUrl));
    if (state.facts) setFacts(normalizeRichText(String(state.facts)));
    if (state.disposition) setDisposition(normalizeRichText(String(state.disposition)));
    if (Array.isArray(state.legalIssues) && state.legalIssues.length > 0) {
      setIssues(
        state.legalIssues.map((issue: unknown, idx: number) => ({
          issue_text: normalizeRichText(String(issue)),
          ruling_text: '',
          sort_order: idx + 1,
        }))
      );
    }
    if (Array.isArray(state.authorities) && state.authorities.length > 0) {
      setAuthorities(
        state.authorities.map((a: any, idx: number) => ({
          ...a,
          relevant_provision: normalizeRichText(a?.relevant_provision || ''),
          sort_order: a?.sort_order ?? idx + 1,
        }))
      );
    }
    if (Array.isArray(state.tags) && state.tags.length > 0) {
      setTags(state.tags.map((t: unknown) => String(t)));
    }
    window.history.replaceState({}, document.title, window.location.pathname + window.location.search);
  }, [location.state, isEditing]);

  // Load existing digest if editing
  useEffect(() => {
    if (!isEditing || !user) return;

    const fetchDigest = async () => {
      setLoading(true);
      try {
        const { data, error } = await supabase
          .from('case_digests')
          .select('*, case_digest_issues(*), case_digest_authorities(*)')
          .eq('id', id)
          .eq('user_id', user.id)
          .single();

        if (error) throw error;
        if (data) {
          setCaseTitle(data.case_title || '');
          setSubjectId(data.subject_id || '');
          setPetitioner(data.petitioner || '');
          setRespondent(data.respondent || '');
          setGrNumber(data.gr_number || '');
          setDecisionDate(data.decision_date || '');
          setPonente(data.ponente || '');
          setAreaOfLaw(data.area_of_law || '');
          setRelatedSubject(data.related_subject || '');
          setSourceUrl(data.source_url || '');
          setTags(data.tags || []);
          setFacts(normalizeRichText(data.facts || ''));
          setProceduralHistory(normalizeRichText(data.procedural_history || ''));
          setArgumentsContentions(normalizeRichText((data as any).arguments_contentions || ''));
          setRatioDecidendi(normalizeRichText(data.ratio_decidendi || ''));
          setDoctrine(normalizeRichText(data.doctrine || ''));
          setApplicationAnalysis(normalizeRichText(data.application_analysis || ''));
          setDisposition(normalizeRichText(data.disposition || ''));
          setPersonalNotes(normalizeRichText(data.personal_notes || ''));
          setTemplateType(data.template_type || 'standard');
          setStatus(data.status || 'draft');
          setIsFavorite(data.is_favorite || false);

          if (data.case_digest_issues && data.case_digest_issues.length > 0) {
            const sortedIssues = [...data.case_digest_issues]
              .sort((a, b) => a.sort_order - b.sort_order)
              .map((issue: any) => ({
                ...issue,
                issue_text: normalizeRichText(issue.issue_text || ''),
                ruling_text: normalizeRichText(issue.ruling_text || ''),
              }));
            setIssues(sortedIssues);
          }

          if (data.case_digest_authorities && data.case_digest_authorities.length > 0) {
            const sortedAuth = [...data.case_digest_authorities]
              .sort((a, b) => a.sort_order - b.sort_order)
              .map((auth: any) => ({
                ...auth,
                relevant_provision: normalizeRichText(auth.relevant_provision || ''),
              }));
            setAuthorities(sortedAuth);
          }
        }
      } catch (err: any) {
        toast.error('Failed to load digest: ' + err.message);
        navigate(backToList);
      } finally {
        setLoading(false);
      }
    };

    fetchDigest();
  }, [id, isEditing, user]);

  // Unsaved changes warning on window unload
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (isDirty) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isDirty]);

  // Issues manipulation
  const handleAddIssue = () => {
    setIssues((prev) => [
      ...prev,
      { issue_text: '', ruling_text: '', sort_order: prev.length + 1 },
    ]);
    setIsDirty(true);
  };

  const handleRemoveIssue = (index: number) => {
    if (issues.length <= 1) {
      setIssues([{ issue_text: '', ruling_text: '', sort_order: 1 }]);
    } else {
      setIssues((prev) => prev.filter((_, i) => i !== index));
    }
    setIsDirty(true);
  };

  const handleIssueChange = (index: number, field: 'issue_text' | 'ruling_text', value: string) => {
    setIssues((prev) => {
      const next = [...prev];
      next[index][field] = value;
      return next;
    });
    setIsDirty(true);
  };

  const handleMoveIssue = (index: number, direction: 'up' | 'down') => {
    if ((direction === 'up' && index === 0) || (direction === 'down' && index === issues.length - 1)) {
      return;
    }
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    const next = [...issues];
    const temp = next[index];
    next[index] = next[targetIndex];
    next[targetIndex] = temp;
    // update sort orders
    next.forEach((it, idx) => {
      it.sort_order = idx + 1;
    });
    setIssues(next);
    setIsDirty(true);
  };

  // Authorities manipulation
  const handleAddAuthority = () => {
    setAuthorities((prev) => [
      ...prev,
      {
        authority_title: '',
        authority_type: 'statute',
        citation: '',
        relevant_provision: '',
        notes: '',
        sort_order: prev.length + 1,
      },
    ]);
    setIsDirty(true);
  };

  const handleRemoveAuthority = (index: number) => {
    setAuthorities((prev) => prev.filter((_, i) => i !== index));
    setIsDirty(true);
  };

  const handleAuthorityChange = (index: number, field: string, value: any) => {
    setAuthorities((prev) => {
      const next = [...prev];
      (next[index] as any)[field] = value;
      if (field !== 'legal_citation_id') {
        // Manual edits detach from a linked citation to avoid silent overwrites on next sync.
        (next[index] as any).legal_citation_id = null;
      }
      return next;
    });
    setIsDirty(true);
  };

  const handleLinkAuthorityCitation = (index: number, citationId: string) => {
    if (!citationId || citationId === '__none__') return;
    const cit = legalCitations.find((c) => c.id === citationId);
    if (!cit) return;
    setAuthorities((prev) => {
      const next = [...prev];
      next[index] = {
        ...next[index],
        authority_title: cit.authority_title || '',
        authority_type: (cit.authority_type as AuthorityType) || 'statute',
        citation: cit.citation || '',
        relevant_provision: normalizeRichText(cit.provision || ''),
        notes: richTextToPlainText(cit.notes || ''),
        legal_citation_id: cit.id,
      };
      return next;
    });
    setIsDirty(true);
  };

  // Tags
  const handleAddTag = () => {
    if ((tagInput ?? '').trim() && !tags.includes((tagInput ?? '').trim())) {
      setTags([...tags, (tagInput ?? '').trim()]);
      setTagInput('');
      setIsDirty(true);
    }
  };

  const handleRemoveTag = (tagToRemove: string) => {
    setTags(tags.filter((t) => t !== tagToRemove));
    setIsDirty(true);
  };

  // Save Digest
  const handleSave = async (targetStatus?: 'draft' | 'completed') => {
    if (!(caseTitle ?? '').trim()) {
      toast.error('Case Title is required');
      return;
    }
    if ((sourceUrl ?? '').trim() && !isSafeUrl(sourceUrl)) {
      toast.error('Source URL must start with http:// or https://');
      return;
    }
    if (!user) return;

    const currentStatus = targetStatus || status;
    setSaving(true);

    try {
      const normalizeOptionalRichText = (value: string) => {
        const normalized = normalizeRichText(value);
        return isRichTextEmpty(normalized) ? null : normalized;
      };

      const digestPayload = {
        user_id: user.id,
        subject_id: subjectId === 'none' ? null : (subjectId || null),
        case_title: (caseTitle ?? '').trim(),
        petitioner: (petitioner ?? '').trim() || null,
        respondent: (respondent ?? '').trim() || null,
        gr_number: (grNumber ?? '').trim() || null,
        decision_date: decisionDate || null,
        ponente: (ponente ?? '').trim() || null,
        area_of_law: (areaOfLaw ?? '').trim() || null,
        related_subject: (relatedSubject ?? '').trim() || null,
        source_url: (sourceUrl ?? '').trim() || null,
        tags: tags,
        facts: normalizeOptionalRichText(facts),
        procedural_history: normalizeOptionalRichText(proceduralHistory),
        arguments_contentions: normalizeOptionalRichText(argumentsContentions),
        ratio_decidendi: normalizeOptionalRichText(ratioDecidendi),
        doctrine: normalizeOptionalRichText(doctrine),
        application_analysis: normalizeOptionalRichText(applicationAnalysis),
        disposition: normalizeOptionalRichText(disposition),
        personal_notes: normalizeOptionalRichText(personalNotes),
        template_type: templateType,
        status: currentStatus,
        is_favorite: isFavorite,
        updated_at: new Date().toISOString(),
      };

      let savedDigestId = id;

      if (isEditing) {
        const { error: updateErr } = await supabase
          .from('case_digests')
          .update(digestPayload)
          .eq('id', id);

        if (updateErr) throw updateErr;
      } else {
        const { data: newDigest, error: insertErr } = await supabase
          .from('case_digests')
          .insert(digestPayload)
          .select()
          .single();

        if (insertErr) throw insertErr;
        savedDigestId = newDigest.id;
      }

      // Upsert issues
      if (savedDigestId) {
        const { error: delIssuesErr } = await supabase.from('case_digest_issues').delete().eq('case_digest_id', savedDigestId);
        if (delIssuesErr) throw delIssuesErr;

        const validIssues = issues
          .filter((it) => !isRichTextEmpty(it.issue_text) || !isRichTextEmpty(it.ruling_text))
          .map((it, idx) => {
            const issueText = normalizeRichText(it.issue_text);
            const rulingText = normalizeRichText(it.ruling_text);
            return {
              case_digest_id: savedDigestId,
              issue_text: isRichTextEmpty(issueText) ? '<p>Issue not specified</p>' : issueText,
              ruling_text: isRichTextEmpty(rulingText) ? '<p>Ruling not specified</p>' : rulingText,
              sort_order: idx + 1,
            };
          });

        if (validIssues.length > 0) {
          const { error: insIssuesErr } = await supabase.from('case_digest_issues').insert(validIssues);
          if (insIssuesErr) throw insIssuesErr;
        }

        // Upsert authorities (and sync to Legal Citations module)
        const { error: delAuthErr } = await supabase.from('case_digest_authorities').delete().eq('case_digest_id', savedDigestId);
        if (delAuthErr) throw delAuthErr;

        const validAuthBase = authorities
          .filter((a) => (a.authority_title ?? '').trim())
          .map((a, idx) => {
            const relevantProvision = normalizeRichText(a.relevant_provision);
            return {
              case_digest_id: savedDigestId as string,
              authority_title: (a.authority_title ?? '').trim(),
              authority_type: a.authority_type,
              citation: (a.citation ?? '').trim() || null,
              relevant_provision: isRichTextEmpty(relevantProvision) ? null : relevantProvision,
              notes: (a.notes ?? '').trim() || null,
              sort_order: idx + 1,
              legal_citation_id: a.legal_citation_id || null,
            };
          });

        const validAuthInput = [] as Array<typeof validAuthBase[number] & { legal_citation_id?: string | null }>;
        for (const a of validAuthBase) {
          let legal_citation_id = a.legal_citation_id || null;
          try {
            const canonical = await ensureCanonicalLegalCitation(supabase, user.id, {
              authority_type: a.authority_type,
              authority_title: a.authority_title,
              citation: a.citation,
              relevant_provision: a.relevant_provision,
              notes: a.notes,
              subject_id: digestPayload.subject_id,
            });
            if (canonical?.id) legal_citation_id = canonical.id;
          } catch {
            // Non-blocking: keep digest authority saved even if citation sync fails (e.g. migration not applied)
          }
          validAuthInput.push({ ...a, legal_citation_id });
        }

        if (validAuthInput.length > 0) {
          const { error: insAuthErr } = await supabase.from('case_digest_authorities').insert(validAuthInput);
          if (insAuthErr) {
            const msg = String(insAuthErr.message || '').toLowerCase();
            if (msg.includes('legal_citation_id')) {
              const fallback = validAuthInput.map(({ legal_citation_id: _lc, ...rest }) => rest);
              const { error: retryErr } = await supabase.from('case_digest_authorities').insert(fallback);
              if (retryErr) throw retryErr;
            } else {
              throw insAuthErr;
            }
          }
        }
      }

      setIsDirty(false);
      setStatus(currentStatus);
      toast.success(
        currentStatus === 'completed'
          ? 'Case digest saved and marked completed!'
          : 'Case digest draft saved successfully'
      );

      if (!isEditing && savedDigestId) {
        navigate(`/digests/${savedDigestId}`, { replace: true, state: { fromSearch } });
      }
    } catch (err: any) {
      toast.error('Failed to save digest: ' + err.message);
    } finally {
      setSaving(false);
    }
  };

  const handlePDFExport = async () => {
    setExporting(true);
    try {
      const fileName = sanitizeFileName(caseTitle, grNumber, 'Case_Digest');
      const paperSize = (profile?.preferred_paper_size as 'A4' | 'Letter' | 'Legal') || 'A4';
      await exportCaseDigestToPDF(
        {
          case_title: caseTitle,
          petitioner,
          respondent,
          gr_number: grNumber,
          decision_date: decisionDate,
          ponente,
          area_of_law: areaOfLaw,
          related_subject: relatedSubject,
          source_url: sourceUrl,
          facts,
          procedural_history: proceduralHistory,
          arguments_contentions: argumentsContentions,
          ratio_decidendi: ratioDecidendi,
          doctrine,
          application_analysis: applicationAnalysis,
          disposition,
          personal_notes: personalNotes,
          template_type: templateType,
          issues: issues.map((i) => ({ issue_text: i.issue_text, ruling_text: i.ruling_text })),
          authorities: authorities.map((a) => ({
            authority_title: a.authority_title,
            citation: a.citation,
            authority_type: a.authority_type,
            relevant_provision: a.relevant_provision,
            notes: a.notes,
          })),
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

  const applyExtractedFields = (fields: any) => {
    if (!fields || typeof fields !== 'object') return;
    const setIfEmpty = (current: string, setter: (v: string) => void, value: any) => {
      if (!current.trim() && value && String(value).trim()) setter(String(value).trim());
    };
    const setRichIfEmpty = (current: string, setter: (v: string) => void, value: any) => {
      if (!isRichTextEmpty(current) || !value || !String(value).trim()) return;
      setter(normalizeRichText(String(value).trim()));
    };
    setIfEmpty(caseTitle, setCaseTitle, fields.case_title);
    setIfEmpty(petitioner, setPetitioner, fields.petitioner);
    setIfEmpty(respondent, setRespondent, fields.respondent);
    setIfEmpty(grNumber, setGrNumber, fields.gr_number);
    setIfEmpty(decisionDate, setDecisionDate, fields.decision_date);
    setIfEmpty(ponente, setPonente, fields.ponente);
    setIfEmpty(areaOfLaw, setAreaOfLaw, fields.area_of_law);
    setRichIfEmpty(facts, setFacts, fields.facts);
    setRichIfEmpty(proceduralHistory, setProceduralHistory, fields.procedural_history);
    setRichIfEmpty(argumentsContentions, setArgumentsContentions, fields.arguments_contentions || fields.arguments);
    setRichIfEmpty(ratioDecidendi, setRatioDecidendi, fields.ratio_decidendi);
    setRichIfEmpty(doctrine, setDoctrine, fields.doctrine);
    setRichIfEmpty(applicationAnalysis, setApplicationAnalysis, fields.application_analysis);
    setRichIfEmpty(disposition, setDisposition, fields.disposition);

    const currentIssuesEmpty =
      issues.length === 1 && isRichTextEmpty(issues[0].issue_text) && isRichTextEmpty(issues[0].ruling_text);
    if (currentIssuesEmpty && Array.isArray(fields.issues) && fields.issues.length > 0) {
      setIssues(
        fields.issues
          .filter((i: any) => i && String(i.issue_text || '').trim())
          .slice(0, 12)
          .map((i: any, idx: number) => ({
            issue_text: normalizeRichText(String(i.issue_text).trim()),
            ruling_text: normalizeRichText(String(i.ruling_text || '').trim()),
            sort_order: idx + 1,
          }))
      );
    }
  };

  const handlePdfImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.pdf')) {
      toast.error('Please select a PDF file');
      if (pdfInputRef.current) pdfInputRef.current.value = '';
      return;
    }

    setExtracting(true);
    try {
      const objectPath = `${user?.id || 'anon'}/case_digests/imports/${Date.now()}_${file.name}`;
      const { data: uploadData, error: uploadErr } = await supabase.storage
        .from('documents')
        .upload(objectPath, file, { upsert: true });
      if (uploadErr) throw uploadErr;
      const uploadedPath = uploadData?.path || objectPath;

      const { data: extractData, error: extractErr } = await supabase.functions.invoke(
        'extract-case-digest',
        { body: { path: uploadedPath, bucket: 'documents' } }
      );
      if (extractErr) throw extractErr;

      const payload = extractData?.data?.fields ? extractData.data : extractData;
      const fields = payload?.fields;
      const extractedText = String(payload?.text || '').trim();
      if (!fields || !extractedText) {
        toast.error('No readable text found in this PDF. If it is scanned, OCR is required before auto-fill.');
        return;
      }

      applyExtractedFields(fields);
      if (!caseTitle.trim() && fields.case_title) setCaseTitle(String(fields.case_title).trim());
      if (fields.template_type && ['standard','fir','fird','recitation','law_student','custom'].includes(String(fields.template_type))) {
        setTemplateType(fields.template_type as any);
      } else if (fields.arguments_contentions || fields.arguments) {
        setTemplateType('law_student');
      }
      setIsDirty(true);
      setActiveTab('editor');
      toast.success('PDF text extracted. Review and complete the form before saving.');
    } catch (err: any) {
      toast.error('Failed to extract PDF digest: ' + (err?.message || err));
    } finally {
      setExtracting(false);
      if (pdfInputRef.current) pdfInputRef.current.value = '';
    }
  };

  // Digest object preview representation
  const mappedIssues = issues.map((i, idx) => ({
    id: `preview-issue-${idx}`,
    case_digest_id: 'preview',
    issue_text: i.issue_text,
    ruling_text: i.ruling_text,
    sort_order: i.sort_order,
  }));

  const mappedAuthorities = authorities.map((a, idx) => ({
    id: `preview-auth-${idx}`,
    case_digest_id: 'preview',
    authority_title: a.authority_title,
    authority_type: a.authority_type,
    citation: a.citation,
    relevant_provision: a.relevant_provision,
    notes: a.notes,
    sort_order: a.sort_order,
  }));

  const previewDigestData: any = {
    case_title: caseTitle || 'Untitled Case Digest',
    petitioner,
    respondent,
    gr_number: grNumber,
    decision_date: decisionDate,
    ponente,
    area_of_law: areaOfLaw,
    related_subject: relatedSubject,
    facts,
    procedural_history: proceduralHistory,
    arguments_contentions: argumentsContentions,
    ratio_decidendi: ratioDecidendi,
    doctrine,
    application_analysis: applicationAnalysis,
    disposition,
    personal_notes: personalNotes,
    template_type: templateType,
    issues: mappedIssues,
    case_digest_issues: mappedIssues,
    authorities: mappedAuthorities,
    case_digest_authorities: mappedAuthorities,
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[50vh]">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-16">
      {/* Action Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border pb-4">
        <div className="flex items-center gap-3">
          <Button
            variant="ghost"
            size="sm"
              onClick={() => {
                if (isDirty && !window.confirm('You have unsaved changes. Leave anyway?')) {
                  return;
                }
                navigate(isEditing ? `/digests/${id}` : backToList, isEditing ? { state: { fromSearch } } : undefined);
              }}
              className="text-xs text-muted-foreground"
            >
              <ArrowLeft className="h-4 w-4 mr-1" />
              Back
            </Button>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-serif font-bold tracking-tight text-foreground">
                {isEditing ? 'Edit Case Digest' : 'New Philippine Case Digest'}
              </h1>
              {isDirty && (
                <span className="text-[10px] font-mono uppercase bg-amber-500/10 text-amber-600 dark:text-amber-400 px-2 py-0.5 rounded border border-amber-500/20">
                  Unsaved Changes
                </span>
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              Non-AI Manual Legal Briefing Studio &bull; Philippine Jurisprudence
            </p>
            <p className="text-[11px] text-muted-foreground">
              Upload a PDF to auto-fill empty fields; review extracted text before saving.
            </p>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={pdfInputRef}
            type="file"
            accept="application/pdf"
            className="hidden"
            onChange={handlePdfImport}
          />
          <Button
            variant="outline"
            size="sm"
            onClick={() => pdfInputRef.current?.click()}
            disabled={extracting}
            className="text-xs"
          >
            {extracting ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : <Upload className="h-3.5 w-3.5 mr-1.5" />}
            {extracting ? 'Extracting...' : 'Upload PDF to Autofill'}
          </Button>

          <Button
            variant="ghost"
            size="icon"
            onClick={() => {
              setIsFavorite(!isFavorite);
              setIsDirty(true);
            }}
            title={isFavorite ? 'Remove from favorites' : 'Mark as favorite'}
            className="h-9 w-9 text-muted-foreground hover:text-amber-500"
          >
            <Star className={`h-4 w-4 ${isFavorite ? 'fill-amber-500 text-amber-500' : ''}`} />
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={() => triggerBrowserPrint('digest-printable-document', { paperSize: profile?.preferred_paper_size })}
            className="text-xs"
          >
            <Printer className="h-3.5 w-3.5 mr-1.5" />
            Print
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={handlePDFExport}
            disabled={exporting}
            className="text-xs"
          >
            {exporting ? (
              <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
            ) : (
              <Download className="h-3.5 w-3.5 mr-1.5" />
            )}
            PDF Export
          </Button>

          <Button
            variant="secondary"
            size="sm"
            onClick={() => handleSave('draft')}
            disabled={saving}
            className="text-xs"
          >
            Save Draft
          </Button>

          <Button
            size="sm"
            onClick={() => handleSave('completed')}
            disabled={saving}
            className="text-xs bg-primary text-primary-foreground"
          >
            {saving ? (
              <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
            ) : (
              <Save className="h-3.5 w-3.5 mr-1.5" />
            )}
            Complete & Save
          </Button>
        </div>
      </div>

      {/* Editor & Live Preview Switcher (Mobile Tabs / Desktop Split) */}
      <div className="lg:hidden flex items-center justify-center mb-4">
        <div className="inline-flex rounded-lg border border-border p-1 bg-muted/40">
          <button
            type="button"
            onClick={() => setActiveTab('editor')}
            className={`px-4 py-1.5 rounded-md text-xs font-medium transition-colors ${
              activeTab === 'editor'
                ? 'bg-background text-foreground shadow-xs'
                : 'text-muted-foreground'
            }`}
          >
            <Edit3 className="h-3.5 w-3.5 inline mr-1" />
            Editor Form
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('preview')}
            className={`px-4 py-1.5 rounded-md text-xs font-medium transition-colors ${
              activeTab === 'preview'
                ? 'bg-background text-foreground shadow-xs'
                : 'text-muted-foreground'
            }`}
          >
            <Eye className="h-3.5 w-3.5 inline mr-1" />
            Live Document Preview
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left Column: Form Fields */}
        <div
          className={`lg:col-span-7 space-y-8 ${
            activeTab === 'preview' ? 'hidden lg:block' : 'block'
          }`}
        >
          {/* Template & Subject Bar */}
          <Card className="border-border">
            <CardHeader className="pb-3">
              <CardTitle className="text-base font-serif">Format Template & Course Association</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="templateSelect">Digest Structure Template</Label>
                  <Select
                    value={templateType}
                    onValueChange={(val: any) => {
                      setTemplateType(val);
                      setIsDirty(true);
                    }}
                  >
                    <SelectTrigger id="templateSelect">
                      <SelectValue placeholder="Select template" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="standard">Standard Digest (Comprehensive)</SelectItem>
                      <SelectItem value="fir">Facts-Issue-Ruling (FIR)</SelectItem>
                      <SelectItem value="fird">Facts-Issue-Ruling-Doctrine (FIRD)</SelectItem>
                      <SelectItem value="recitation">Recitation Quick Format</SelectItem>
                      <SelectItem value="law_student">Law Student Case Brief (Batiquin Format)</SelectItem>
                      <SelectItem value="custom">Custom Format</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="subjectSelect">Linked Subject</Label>
                  <Select
                    value={subjectId}
                    onValueChange={(val) => {
                      setSubjectId(val === 'none' ? '' : val);
                      setIsDirty(true);
                    }}
                  >
                    <SelectTrigger id="subjectSelect">
                      <SelectValue placeholder="Choose subject" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">-- No Subject Assigned --</SelectItem>
                      {subjects.map((s) => (
                        <SelectItem key={s.id} value={s.id}>
                          {s.subject_name} {s.course_code ? `(${s.course_code})` : ''}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Section A: Case Information */}
          <Card className="border-border">
            <CardHeader className="pb-3">
              <CardTitle className="text-base font-serif">A. Case Identification & Judicial Metadata</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="caseTitle">Case Title *</Label>
                <Input
                  id="caseTitle"
                  value={caseTitle}
                  onChange={(e) => {
                    setCaseTitle(e.target.value);
                    setIsDirty(true);
                  }}
                  placeholder="e.g. Oposa v. Factoran, Jr."
                  required
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="petitioner">Petitioner / Plaintiff</Label>
                  <Input
                    id="petitioner"
                    value={petitioner}
                    onChange={(e) => {
                      setPetitioner(e.target.value);
                      setIsDirty(true);
                    }}
                    placeholder="e.g. Juan Antonio Oposa, et al."
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="respondent">Respondent / Defendant</Label>
                  <Input
                    id="respondent"
                    value={respondent}
                    onChange={(e) => {
                      setRespondent(e.target.value);
                      setIsDirty(true);
                    }}
                    placeholder="e.g. Fulgencio S. Factoran, Jr."
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="grNumber">G.R. Number / Docket</Label>
                  <Input
                    id="grNumber"
                    value={grNumber}
                    onChange={(e) => {
                      setGrNumber(e.target.value);
                      setIsDirty(true);
                    }}
                    placeholder="G.R. No. 101083"
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="decisionDate">Promulgation Date</Label>
                  <Input
                    id="decisionDate"
                    type="date"
                    value={decisionDate}
                    onChange={(e) => {
                      setDecisionDate(e.target.value);
                      setIsDirty(true);
                    }}
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="ponente">Ponente (Justice)</Label>
                  <Input
                    id="ponente"
                    value={ponente}
                    onChange={(e) => {
                      setPonente(e.target.value);
                      setIsDirty(true);
                    }}
                    placeholder="e.g. Davide, Jr., J."
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="areaOfLaw">Subject / Area of Law</Label>
                  <Input
                    id="areaOfLaw"
                    value={areaOfLaw}
                    onChange={(e) => {
                      setAreaOfLaw(e.target.value);
                      setIsDirty(true);
                    }}
                    placeholder="e.g. Constitutional Law / Environmental Law"
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="relatedSubject">Related Subject / Cross-Reference</Label>
                  <Input
                    id="relatedSubject"
                    value={relatedSubject}
                    onChange={(e) => {
                      setRelatedSubject(e.target.value);
                      setIsDirty(true);
                    }}
                    placeholder="e.g. Civil Procedure (Class Suits)"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="sourceUrl">Official e-Library / Gazette Source URL</Label>
                <Input
                  id="sourceUrl"
                  type="url"
                  value={sourceUrl}
                  onChange={(e) => {
                    setSourceUrl(e.target.value);
                    setIsDirty(true);
                  }}
                  placeholder="https://elibrary.judiciary.gov.ph/..."
                />
              </div>

              {/* Tags */}
              <div className="space-y-2">
                <Label>Personal Case Tags</Label>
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
                    placeholder="Type tag (e.g. Landmark Case, Locus Standi) and press Add"
                    className="flex-1"
                  />
                  <Button type="button" variant="outline" size="sm" onClick={handleAddTag}>
                    Add Tag
                  </Button>
                </div>
                {tags.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {tags.map((t) => (
                      <Badge key={t} variant="secondary" className="text-xs gap-1">
                        {t}
                        <button
                          type="button"
                          onClick={() => handleRemoveTag(t)}
                          className="hover:text-destructive"
                        >
                          &times;
                        </button>
                      </Badge>
                    ))}
                  </div>
                )}
              </div>
            </CardContent>
          </Card>

          {/* Section B: Facts */}
          <Card className="border-border">
            <CardHeader className="pb-3">
              <CardTitle className="text-base font-serif">B. Material Facts</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              <RichTextEditor
                value={facts}
                onChange={(value) => {
                  setFacts(value);
                  setIsDirty(true);
                }}
                placeholder="State the material and operative facts in your own words. Use paragraphs, bullet lists, and chronological sequence..."
                editorClassName="[&_.ql-editor]:min-h-[180px]"
              />
              <p className="text-[11px] text-muted-foreground">
                Tip: Focus on the operative facts that triggered the legal controversy.
              </p>
            </CardContent>
          </Card>

          {/* Section C: Procedural History */}
          {(templateType === 'standard' || templateType === 'law_student') && (
            <Card className="border-border">
              <CardHeader className="pb-3">
                <CardTitle className="text-base font-serif">
                  {templateType === 'law_student' ? 'III. Procedural History' : 'C. Procedural History'}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                <RichTextEditor
                  value={proceduralHistory}
                  onChange={(value) => {
                    setProceduralHistory(value);
                    setIsDirty(true);
                  }}
                  placeholder="Proceedings in the Trial Court (MTC/RTC), quasi-judicial agencies, Court of Appeals, and how the dispute reached the Supreme Court (e.g. Rule 45 / Rule 65)..."
                  editorClassName="[&_.ql-editor]:min-h-[140px]"
                />
              </CardContent>
            </Card>
          )}

          {/* Section C2: Arguments / Contentions */}
          {templateType === 'law_student' && (
            <Card className="border-border">
              <CardHeader className="pb-3">
                <CardTitle className="text-base font-serif">IV. Arguments / Contentions of the Parties</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                <RichTextEditor
                  value={argumentsContentions}
                  onChange={(value) => {
                    setArgumentsContentions(value);
                    setIsDirty(true);
                  }}
                  placeholder="Summarize principal arguments/contentions of petitioners/appellants and respondents/appellees..."
                  editorClassName="[&_.ql-editor]:min-h-[160px]"
                />
              </CardContent>
            </Card>
          )}

          {/* Section D: Issues and Corresponding Rulings */}
          <Card className="border-border">
            <CardHeader className="pb-3 flex flex-row items-center justify-between">
              <div>
                <CardTitle className="text-base font-serif">D. Legal Issues & Corresponding Rulings</CardTitle>
                <p className="text-xs text-muted-foreground">
                  Each legal issue is paired with the Court's authoritative holding.
                </p>
              </div>
              <Button type="button" variant="outline" size="sm" onClick={handleAddIssue}>
                <Plus className="h-3.5 w-3.5 mr-1" />
                Add Issue
              </Button>
            </CardHeader>
            <CardContent className="space-y-6">
              {issues.map((issue, index) => (
                <div
                  key={index}
                  className="p-4 rounded-lg border border-border bg-muted/20 space-y-3 relative"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs font-bold uppercase tracking-wider text-accent">
                      Issue #{index + 1}
                    </span>
                    <div className="flex items-center gap-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7"
                        disabled={index === 0}
                        onClick={() => handleMoveIssue(index, 'up')}
                        title="Move Up"
                      >
                        <MoveUp className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7"
                        disabled={index === issues.length - 1}
                        onClick={() => handleMoveIssue(index, 'down')}
                        title="Move Down"
                      >
                        <MoveDown className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 text-muted-foreground hover:text-destructive"
                        onClick={() => handleRemoveIssue(index)}
                        title="Delete Issue"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <Label className="text-xs">Issue Statement</Label>
                    <RichTextEditor
                      value={issue.issue_text}
                      onChange={(value) => handleIssueChange(index, 'issue_text', value)}
                      placeholder="e.g. Whether or not petitioners have legal standing under the doctrine of intergenerational responsibility..."
                      editorClassName="[&_.ql-editor]:min-h-[96px]"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label className="text-xs">Court's Ruling on this Issue</Label>
                    <RichTextEditor
                      value={issue.ruling_text}
                      onChange={(value) => handleIssueChange(index, 'ruling_text', value)}
                      placeholder="e.g. YES. The Court held that petitioners have legal standing as a class suit representing generations yet unborn..."
                      editorClassName="[&_.ql-editor]:min-h-[120px]"
                    />
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>

          {/* Section E: Ratio Decidendi */}
          {(templateType === 'standard' || templateType === 'law_student') && (
            <Card className="border-border">
              <CardHeader className="pb-3">
                <CardTitle className="text-base font-serif">{templateType === 'law_student' ? 'VI. Ratio Decidendi / Legal Doctrines' : 'E. Ratio Decidendi (Legal Reasoning)'}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                <RichTextEditor
                  value={ratioDecidendi}
                  onChange={(value) => {
                    setRatioDecidendi(value);
                    setIsDirty(true);
                  }}
                  placeholder="Explain the indispensable legal justification behind the Court's ruling and applicable doctrines..."
                  editorClassName="[&_.ql-editor]:min-h-[160px]"
                />
              </CardContent>
            </Card>
          )}

          {/* Section F: Doctrine */}
          {(templateType === 'standard' || templateType === 'fird' || templateType === 'recitation') && (
            <Card className="border-border">
              <CardHeader className="pb-3">
                <CardTitle className="text-base font-serif">F. Established Legal Doctrine</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                <RichTextEditor
                  value={doctrine}
                  onChange={(value) => {
                    setDoctrine(value);
                    setIsDirty(true);
                  }}
                  placeholder="The concise principle or rule established, clarified, or reaffirmed by the Court..."
                  editorClassName="[&_.ql-editor]:min-h-[120px] [&_.ql-editor]:font-serif"
                />
              </CardContent>
            </Card>
          )}

          {/* Section G: Application and Analysis */}
          {templateType === 'standard' && (
            <Card className="border-border">
              <CardHeader className="pb-3">
                <CardTitle className="text-base font-serif">G. Application & Legal Analysis</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                <RichTextEditor
                  value={applicationAnalysis}
                  onChange={(value) => {
                    setApplicationAnalysis(value);
                    setIsDirty(true);
                  }}
                  placeholder="How the Supreme Court applied the statutory or constitutional rule to the specific factual matrix..."
                  editorClassName="[&_.ql-editor]:min-h-[120px]"
                />
              </CardContent>
            </Card>
          )}

          {/* Section H: Disposition */}
          {(templateType === 'standard' || templateType === 'law_student') && (
            <Card className="border-border">
              <CardHeader className="pb-3">
                <CardTitle className="text-base font-serif">{templateType === 'law_student' ? 'V. Ruling / Dispositive Portion' : 'H. Final Disposition / Fallo'}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                <RichTextEditor
                  value={disposition}
                  onChange={(value) => {
                    setDisposition(value);
                    setIsDirty(true);
                  }}
                  placeholder="e.g. WHEREFORE, the petition is GRANTED. The order of the RTC is REVERSED and SET ASIDE..."
                  editorClassName="[&_.ql-editor]:min-h-[120px] [&_.ql-editor]:font-mono [&_.ql-editor]:text-xs"
                />
              </CardContent>
            </Card>
          )}

          {/* Section I: Legal Authorities */}
          <Card className="border-border">
            <CardHeader className="pb-3 flex flex-row items-center justify-between">
              <div>
                <CardTitle className="text-base font-serif">I. Legal Authorities & Statutory Basis</CardTitle>
                <p className="text-xs text-muted-foreground">
                  Record constitutional provisions, statutes, procedural rules, or jurisprudence cited.
                </p>
              </div>
              <Button type="button" variant="outline" size="sm" onClick={handleAddAuthority}>
                <Plus className="h-3.5 w-3.5 mr-1" />
                Add Authority
              </Button>
            </CardHeader>
            <CardContent className="space-y-4">
              {authorities.length === 0 ? (
                <p className="text-xs text-muted-foreground italic">
                  No legal authorities added. Click "Add Authority" to record statutory bases.
                </p>
              ) : null}
              {authorities.length > 0 && (
                authorities.map((auth, index) => (
                  <div
                    key={index}
                    className="p-3 rounded-lg border border-border bg-muted/20 space-y-3 relative"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-xs font-semibold uppercase text-accent">
                        Authority #{index + 1}
                      </span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 text-muted-foreground hover:text-destructive"
                        onClick={() => handleRemoveAuthority(index)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>

                    <div className="space-y-1">
                      <Label className="text-xs">Link from Legal Citations (Batiquin I.)</Label>
                      <Select value={auth.legal_citation_id || '__none__'} onValueChange={(val) => handleLinkAuthorityCitation(index, val)}>
                        <SelectTrigger>
                          <SelectValue placeholder="Select a saved legal citation..." />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="__none__">-- Manual entry --</SelectItem>
                          {legalCitations
                            .filter((c) => !subjectId || subjectId === 'none' || !c.subject_id || c.subject_id === subjectId)
                            .map((c) => (
                              <SelectItem key={c.id} value={c.id}>
                                {(c.authority_title || 'Untitled').slice(0, 70)}{c.citation ? ` — ${c.citation}` : ''}
                              </SelectItem>
                            ))}
                        </SelectContent>
                      </Select>
                      <p className="text-[10px] text-muted-foreground">Selecting a citation auto-fills the fields below in the Batiquin format and keeps them synced to the Legal Citations module.</p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <Label className="text-xs">Title / Statute Name</Label>
                        <Input
                          value={auth.authority_title}
                          onChange={(e) =>
                            handleAuthorityChange(index, 'authority_title', e.target.value)
                          }
                          placeholder="e.g. 1987 Philippine Constitution"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs">Authority Classification</Label>
                        <Select
                          value={auth.authority_type}
                          onValueChange={(val) =>
                            handleAuthorityChange(index, 'authority_type', val)
                          }
                        >
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="constitution">Constitution</SelectItem>
                            <SelectItem value="statute">Statute / Republic Act</SelectItem>
                            <SelectItem value="procedural_rule">Procedural Rule / Rules of Court</SelectItem>
                            <SelectItem value="jurisprudence">Jurisprudence</SelectItem>
                            <SelectItem value="administrative_issuance">Administrative Issuance</SelectItem>
                            <SelectItem value="treaty">International Treaty</SelectItem>
                            <SelectItem value="other">Other</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <Label className="text-xs">Citation / Section</Label>
                        <Input
                          value={auth.citation}
                          onChange={(e) =>
                            handleAuthorityChange(index, 'citation', e.target.value)
                          }
                          placeholder="Article II, Section 16"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs">Notes / Syllabus Relevance</Label>
                        <Input
                          value={auth.notes}
                          onChange={(e) =>
                            handleAuthorityChange(index, 'notes', e.target.value)
                          }
                          placeholder="Self-executing provision"
                        />
                      </div>
                    </div>

                    <div className="space-y-1">
                      <Label className="text-xs">Relevant Provision Text</Label>
                      <RichTextEditor
                        value={auth.relevant_provision}
                        onChange={(value) =>
                          handleAuthorityChange(index, 'relevant_provision', value)
                        }
                        placeholder="Quoted text or summary of provision..."
                        editorClassName="[&_.ql-editor]:min-h-[96px]"
                      />
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          {/* Section J: Personal Recitation Notes */}
          <Card className="border-border">
            <CardHeader className="pb-3">
              <CardTitle className="text-base font-serif">J. Personal Notes & Recitation Reminders</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              <RichTextEditor
                value={personalNotes}
                onChange={(value) => {
                  setPersonalNotes(value);
                  setIsDirty(true);
                }}
                placeholder="Recitation questions your professor is known to ask, memory aids, distinctions, or bar exam pointers..."
                editorClassName="[&_.ql-editor]:min-h-[140px]"
              />
            </CardContent>
          </Card>
        </div>

        {/* Right Column: Live Document Preview (Desktop Sticky or Mobile Tab) */}
        <div
          className={`lg:col-span-5 sticky top-20 ${
            activeTab === 'editor' ? 'hidden lg:block' : 'block'
          }`}
        >
          <div className="border border-border rounded-xl overflow-hidden shadow-sm bg-card">
            <div className="p-3 border-b border-border bg-muted/40 flex items-center justify-between text-xs font-mono text-muted-foreground">
              <span className="flex items-center gap-1.5">
                <Eye className="h-3.5 w-3.5 text-accent" />
                Live Assembled Document
              </span>
              <span className="capitalize">{templateType} Template</span>
            </div>

            <div className="p-4 max-h-[calc(100vh-140px)] overflow-y-auto bg-neutral-100 dark:bg-neutral-900/50">
              <DigestDocumentView
                digest={previewDigestData}
                profilePreferences={profile}
                templateOverride={templateType}
                customId="digest-printable-document"
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

