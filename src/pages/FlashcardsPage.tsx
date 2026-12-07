import {
  ArrowDownAZ,
  ArrowUpAZ,
  ChevronLeft,
  ChevronRight,
  Download,
  Edit2,
  Eye,
  FileText,
  Layers,
  Play,
  ScrollText,
  Search,
  Trash2,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { EmptyState } from '@/components/common/EmptyState';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useAuth } from '@/contexts/AuthContext';
import { fetchSubjects, supabase } from '@/db/client';
import type { Flashcard, FlashcardConfidence, Subject } from '@/types/database';
import { legalFieldsStorageKey, loadLegalFields } from '@/utils/legalFields';
import { exportDigestToPDF, sanitizeFileName } from '@/utils/pdfExport';
import { RichTextEditor } from '@/components/common/RichTextEditor';
import { isRichTextEmpty, normalizeRichText, richTextToPlainText } from '@/utils/richText';

const PHILIPPINE_CODAL_BOOKS = [
  { id: 'civil_code', name: 'Civil Code of the Philippines (R.A. 386)', category: 'Civil Law' },
  { id: 'constitution', name: '1987 Philippine Constitution', category: 'Constitutional Law' },
  { id: 'family_code', name: 'Family Code of the Philippines (E.O. 209)', category: 'Civil Law' },
  { id: 'rpc', name: 'Revised Penal Code (Act 3815)', category: 'Criminal Law' },
  { id: 'rules_of_court', name: 'Rules of Court (Civil/Criminal/Evidence)', category: 'Remedial Law' },
  { id: 'labor_code', name: 'Labor Code of the Philippines (P.D. 442)', category: 'Labor Law' },
  { id: 'corp_code', name: 'Revised Corporation Code (R.A. 11232)', category: 'Commercial Law' },
  { id: 'nirc', name: 'National Internal Revenue Code (Tax Code)', category: 'Commercial Law' },
  { id: 'ethics', name: 'Code of Professional Responsibility & Accountability (CPRA)', category: 'Legal Ethics' },
  { id: 'other', name: 'Custom Statutory Enactment', category: 'Civil Law' },
];


const SEED_CODAL_CARDS = [
  {
    deck_name: 'Civil Code of the Philippines',
    category: 'Civil Law',
    front_text: 'Article 1156, Civil Code of the Philippines\n(Concept of Obligation)',
    back_text: 'An obligation is a juridical necessity to give, to do or not to do.\n\nRequisites:\n1. Active Subject (Creditor / Obligee) - Has the right to demand.\n2. Passive Subject (Debtor / Obligor) - Bound to perform.\n3. Prestation (Object) - Conduct to be observed.\n4. Efficient Cause (Juridical Tie / Vinculum Juris) - The legal relation binding the parties.',
  },
  {
    deck_name: 'Civil Code of the Philippines',
    category: 'Civil Law',
    front_text: 'Article 19, Civil Code of the Philippines\n(Principle of Abuse of Rights)',
    back_text: 'Every person must, in the exercise of his rights and in the performance of his duties, act with justice, give everyone his due, and observe honesty and good faith.\n\nElements:\n1. Legal right or duty exists.\n2. Right exercised in bad faith.\n3. Sole intent to prejudice or injure another.',
  },
  {
    deck_name: 'Civil Code of the Philippines',
    category: 'Civil Law',
    front_text: 'Article 2176, Civil Code of the Philippines\n(Quasi-Delict / Culpa Aquiliana)',
    back_text: 'Whoever by act or omission causes damage to another, there being fault or negligence, is obliged to pay for the damage done, provided there is no pre-existing contractual relation between the parties.\n\nRequisites:\n1. Act or omission.\n2. Fault or negligence.\n3. Damage or injury caused.\n4. Direct causal connection between negligence and damage.\n5. No pre-existing contractual relation.',
  },
  {
    deck_name: '1987 Philippine Constitution',
    category: 'Constitutional Law',
    front_text: 'Article III, Section 1, 1987 Constitution\n(Due Process & Equal Protection)',
    back_text: 'No person shall be deprived of life, liberty, or property without due process of law, nor shall any person be denied the equal protection of the laws.\n\nAspects:\n1. Substantive Due Process - Law itself must be fair, reasonable, and just.\n2. Procedural Due Process - Notice and opportunity to be heard before an impartial tribunal.',
  },
  {
    deck_name: 'Revised Penal Code',
    category: 'Criminal Law',
    front_text: 'Article 3, Revised Penal Code\n(Definition of Felonies: Dolo vs. Culpa)',
    back_text: 'Acts and omissions punishable by law are felonies (delitos).\n\nFelonies are committed not only by means of deceit (dolo) but also by means of fault (culpa).\n\n- Deceit (Dolo): With deliberate fraudulent intent.\n- Fault (Culpa): Resulting from imprudence, negligence, lack of foresight, or lack of skill.',
  },
];

export default function FlashcardsPage() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();

  const [cards, setCards] = useState<Flashcard[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [loading, setLoading] = useState(true);
  const [legalFields, setLegalFields] = useState<string[]>(() => loadLegalFields(null));

  // Filters
  const [selectedSubject, setSelectedSubject] = useState(() => searchParams.get('subject') || 'all');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');

  // Compilation PDF
  const [compileOpen, setCompileOpen] = useState(false);
  const [compileField, setCompileField] = useState('all');
  const [compileSubject, setCompileSubject] = useState('all');
  const [compilingPdf, setCompilingPdf] = useState(false);

  // Study Practice Mode
  const [practiceMode, setPracticeMode] = useState(false);
  const [currentCardIndex, setCurrentCardIndex] = useState(0);
  const [isRevealed, setIsRevealed] = useState(false);
  const [viewCard, setViewCard] = useState<Flashcard | null>(null);

  // Structured Custom Codal Provision Card Creator Modal state
  const [creatorOpen, setCreatorOpen] = useState(false);
  const [editingCard, setEditingCard] = useState<Flashcard | null>(null);

  // Structured fields for custom codal creator
  const [selectedCodalBook, setSelectedCodalBook] = useState(PHILIPPINE_CODAL_BOOKS[0].id);
  const [customBookName, setCustomBookName] = useState('');
  const [articleSection, setArticleSection] = useState('Article ');
  const [conceptTitle, setConceptTitle] = useState('');
  const [verbatimText, setVerbatimText] = useState('');
  const [elementsText, setElementsText] = useState('');
  const [barNotesText, setBarNotesText] = useState('');
  const [subjectId, setSubjectId] = useState('');
  const [category, setCategory] = useState('Civil Law');
  const [saving, setSaving] = useState(false);

  const [deleteCardId, setDeleteCardId] = useState<string | null>(null);

  const fetchCards = async () => {
    if (!user) return;
    setLegalFields(loadLegalFields(user.id));
    setLoading(true);
    try {
      const [{ data: sData }, { data: cData, error }] = await Promise.all([
        fetchSubjects(user.id),
        supabase
          .from('flashcards')
          .select('id, subject_id, deck_name, category, front_text, back_text, confidence_level, review_count, last_reviewed_at, next_review_at, created_at, updated_at, subjects(subject_name, course_code, color_tag)')
          .eq('user_id', user.id)
          .order('created_at', { ascending: false }),
      ]);

      if (error) throw error;
      setSubjects(sData || []);

      const seededKey = `lexstudious.flashcards_seeded.${user.id}`;
      const alreadySeeded = (() => { try { return localStorage.getItem(seededKey) === '1'; } catch { return false; } })();
      if ((!cData || cData.length === 0) && !alreadySeeded) {
        const seedPayload = SEED_CODAL_CARDS.map((item) => ({
          ...item,
          user_id: user.id,
          confidence_level: 'new',
          review_count: 0,
          next_review_at: new Date().toISOString(),
        }));
        const { data: seeded, error: seedErr } = await supabase
          .from('flashcards')
          .insert(seedPayload)
          .select('*, subjects(subject_name, course_code, color_tag)');

        if (!seedErr && seeded) {
          setCards(seeded as Flashcard[]);
        } else {
          setCards([]);
        }
        try { localStorage.setItem(seededKey, '1'); } catch { /* best-effort */ }
      } else {
        setCards(cData ? (cData as Flashcard[]) : []);
      }
    } catch (err: any) {
      toast.error('Failed to load flashcards: ' + err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchCards();
  }, [user]);

  useEffect(() => {
    const subjectParam = searchParams.get('subject');
    if (subjectParam) {
      setSelectedSubject(subjectParam);
      setPracticeMode(false);
      setCurrentCardIndex(0);
      setIsRevealed(false);
    }
  }, [searchParams]);

  useEffect(() => {
    const key = legalFieldsStorageKey(user?.id);
    const onStorage = (event: StorageEvent) => {
      if (event.key !== key) return;
      setLegalFields(loadLegalFields(user?.id));
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [user?.id]);



  // Open the structured custom codal provision card creator
  const handleOpenCreator = () => {
    setEditingCard(null);
    setSelectedCodalBook(PHILIPPINE_CODAL_BOOKS[0].id);
    setCustomBookName('');
    setArticleSection('Article ');
    setConceptTitle('');
    setVerbatimText('');
    setElementsText('');
    setBarNotesText('');
    setSubjectId(selectedSubject !== 'all' ? selectedSubject : '');
    setCategory(selectedCategory !== 'all' ? selectedCategory : (availableCategories[0] || 'Civil Law'));
    setCreatorOpen(true);
  };

  const handleOpenEdit = (card: Flashcard, e?: React.MouseEvent) => {
    e?.stopPropagation();
    setEditingCard(card);

    const frontLines = (card.front_text ?? "").split('\n');
    const firstLine = frontLines[0] || '';
    const secondLine = frontLines[1] ? frontLines[1].replace(/^\(|\)$/g, '') : '';

    const matchingBook = PHILIPPINE_CODAL_BOOKS.find((b) => card.deck_name?.includes(b.name.split('(')[0].trim()));
    if (matchingBook) {
      setSelectedCodalBook(matchingBook.id);
      setCustomBookName('');
    } else {
      setSelectedCodalBook('other');
      setCustomBookName(card.deck_name || '');
    }

    setArticleSection(firstLine.split(',')[0] || firstLine);
    setConceptTitle(secondLine || card.front_text);

    const backParts = (card.back_text ?? "").split(/(?=Requisites:|Elements:)/i);
    setVerbatimText(normalizeRichText(backParts[0]?.trim() || card.back_text || ''));
    setElementsText(normalizeRichText(backParts[1]?.trim() || ''));
    setBarNotesText('');

    setSubjectId(card.subject_id || '');
    setCategory(card.category || 'Civil Law');
    setCreatorOpen(true);
  };

  const handleCodalBookChange = (bookId: string) => {
    setSelectedCodalBook(bookId);
    const book = PHILIPPINE_CODAL_BOOKS.find((b) => b.id === bookId);
    if (book) {
      setCategory(book.category);
    }
  };

  const computedDeckName =
    selectedCodalBook === 'other'
      ? customBookName.trim() || 'Custom Statute'
      : PHILIPPINE_CODAL_BOOKS.find((b) => b.id === selectedCodalBook)?.name || 'Codal Provisions';

  const assembledFrontText = `${articleSection.trim()}${
    selectedCodalBook !== 'other'
      ? `, ${PHILIPPINE_CODAL_BOOKS.find((b) => b.id === selectedCodalBook)?.name.split('(')[0].trim()}`
      : customBookName ? `, ${customBookName.trim()}` : ''
  }${conceptTitle.trim() ? `\n(${conceptTitle.trim()})` : ''}`;

  const notesHtml = barNotesText.trim()
    ? `<p><strong>Recitation Notes / Pointers:</strong></p>${normalizeRichText(barNotesText.trim())}`
    : '';
  const assembledBackText = [verbatimText.trim(), elementsText.trim(), notesHtml]
    .filter((v) => !isRichTextEmpty(v))
    .join('<hr/>');

  const handleSaveCustomCodalCard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!articleSection.trim()) {
      toast.error('Article or Section number is required');
      return;
    }
    if (isRichTextEmpty(verbatimText)) {
      toast.error('Verbatim codal provision text is required');
      return;
    }
    if (!user) return;

    setSaving(true);
    try {
      if (editingCard) {
        const { error } = await supabase
          .from('flashcards')
          .update({
            deck_name: computedDeckName,
            subject_id: subjectId === 'none' ? null : (subjectId || null),
            category,
            front_text: assembledFrontText,
            back_text: assembledBackText,
            updated_at: new Date().toISOString(),
          })
          .eq('id', editingCard.id);

        if (error) throw error;
        toast.success('Codal flashcard updated');
      } else {
        const { error } = await supabase.from('flashcards').insert({
          user_id: user.id,
          deck_name: computedDeckName,
          subject_id: subjectId === 'none' ? null : (subjectId || null),
          category,
          front_text: assembledFrontText,
          back_text: assembledBackText,
          confidence_level: 'new',
                review_count: 0,
          next_review_at: new Date().toISOString(),
        });

        if (error) throw error;
        toast.success('Custom codal provision card added to Box 1');
      }

      setCreatorOpen(false);
      await fetchCards();
    } catch (err: any) {
      toast.error('Error saving codal flashcard: ' + err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteCardId) return;
    try {
      const { error } = await supabase.from('flashcards').delete().eq('id', deleteCardId);
      if (error) throw error;
      toast.success('Flashcard deleted');
      setDeleteCardId(null);
      setCards((prev) => prev.filter((c) => c.id !== deleteCardId));
      if (practiceMode && currentCardIndex >= cards.length - 1) {
        setCurrentCardIndex(Math.max(0, cards.length - 2));
      }
    } catch (err: any) {
      toast.error('Failed to delete flashcard: ' + err.message);
    }
  };

  const escapeHtml = (s: string) =>
    (s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');

  const richDisplay = (s: string) => {
    const raw = (s || '').trim();
    if (!raw) return '';
    return /<[a-z][\s\S]*>/i.test(raw) ? raw : normalizeRichText(raw);
  };
  const plain = (s: string) => richTextToPlainText(s || '');

  // Filter + sort cards
  const filteredCards = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = cards.filter((c) => {
      const matchesSubject = selectedSubject === 'all' || c.subject_id === selectedSubject;
      const matchesCategory = selectedCategory === 'all' || c.category === selectedCategory;
      const matchesSearch = !q ||
        c.front_text?.toLowerCase().includes(q) ||
        plain(c.back_text || '').toLowerCase().includes(q) ||
        c.deck_name?.toLowerCase().includes(q) ||
        c.category?.toLowerCase().includes(q);
      return matchesSubject && matchesCategory && matchesSearch;
    });
    const dir = sortOrder === 'asc' ? 1 : -1;
    return list.sort((a, b) => {
      const af = plain(a.front_text || '').trim();
      const bf = plain(b.front_text || '').trim();
      const byText = af.localeCompare(bf, undefined, { sensitivity: 'base', numeric: true });
      if (byText !== 0) return byText * dir;
      const ad = (a.deck_name || '').localeCompare(b.deck_name || '', undefined, { sensitivity: 'base' });
      if (ad !== 0) return ad * dir;
      return (a.created_at || '').localeCompare(b.created_at || '') * dir;
    });
  }, [cards, selectedSubject, selectedCategory, searchQuery, sortOrder]);

  const availableCategories = Array.from(
    new Set([...legalFields, ...cards.map((c) => c.category).filter(Boolean)])
  );

  const handleRateCard = async (rating: FlashcardConfidence) => {
    const currentCard = filteredCards[currentCardIndex];
    if (!currentCard || !user) return;
    const updatedReviewCount = (currentCard.review_count || 0) + 1;
    try {
      const { error } = await supabase
        .from('flashcards')
        .update({
          confidence_level: rating,
          review_count: updatedReviewCount,
          last_reviewed_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq('id', currentCard.id);
      if (error) throw error;
      setCards((prev) =>
        prev.map((c) =>
          c.id === currentCard.id
            ? { ...c, confidence_level: rating, review_count: updatedReviewCount, last_reviewed_at: new Date().toISOString() }
            : c
        )
      );
      if (currentCardIndex < filteredCards.length - 1) {
        setCurrentCardIndex((prev) => prev + 1);
        setIsRevealed(false);
      } else {
        toast.success('Completed all provisions in this session.');
        setIsRevealed(false);
      }
    } catch (err: any) {
      toast.error('Failed to save review: ' + err.message);
    }
  };

  const compileSubjectOptions = useMemo(() => {
    const pool = cards.filter((c) => (compileField === 'all' ? true : c.category === compileField));
    const map = new Map<string, string>();
    for (const c of pool) {
      const name = c.subjects?.subject_name || c.deck_name || 'General';
      const key = c.subject_id || `name:${name}`;
      if (!map.has(key)) map.set(key, name);
    }
    return Array.from(map.entries())
      .map(([key, name]) => ({ key, name }))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  }, [cards, compileField]);

  const compileGroups = useMemo(() => {
    const pool = cards
      .filter((c) => (compileField === 'all' ? true : c.category === compileField))
      .filter((c) => {
        if (compileSubject === 'all') return true;
        const key = c.subject_id || `name:${c.subjects?.subject_name || c.deck_name || 'General'}`;
        return key === compileSubject;
      })
      .sort((a, b) => {
        const dir = sortOrder === 'asc' ? 1 : -1;
        const byField = (a.category || '').localeCompare(b.category || '', undefined, { sensitivity: 'base' });
        if (byField !== 0) return byField;
        const bySubject = (a.subjects?.subject_name || a.deck_name || '').localeCompare(
          b.subjects?.subject_name || b.deck_name || '',
          undefined,
          { sensitivity: 'base' }
        );
        if (bySubject !== 0) return bySubject;
        return plain(a.front_text || '').localeCompare(plain(b.front_text || ''), undefined, { sensitivity: 'base', numeric: true }) * dir;
      });

    const byField = new Map<string, Flashcard[]>();
    for (const c of pool) {
      const field = c.category || 'Uncategorized';
      if (!byField.has(field)) byField.set(field, []);
      byField.get(field)!.push(c);
    }

    return Array.from(byField.entries())
      .sort((a, b) => a[0].localeCompare(b[0], undefined, { sensitivity: 'base' }))
      .map(([field, items]) => {
        const bySubject = new Map<string, Flashcard[]>();
        for (const c of items) {
          const subject = c.subjects?.subject_name || c.deck_name || 'General';
          if (!bySubject.has(subject)) bySubject.set(subject, []);
          bySubject.get(subject)!.push(c);
        }
        const subjectsList = Array.from(bySubject.entries())
          .sort((a, b) => a[0].localeCompare(b[0], undefined, { sensitivity: 'base' }))
          .map(([subject, provisions]) => ({ subject, provisions }));
        return { field, subjects: subjectsList, count: items.length };
      });
  }, [cards, compileField, compileSubject, sortOrder]);

  const compileCount = useMemo(() => compileGroups.reduce((n, g) => n + g.count, 0), [compileGroups]);

  const handleGenerateCompilationPdf = async () => {
    if (compileCount === 0) {
      toast.error('No codal provisions to compile for the selected filters.');
      return;
    }
    setCompilingPdf(true);
    const host = document.createElement('div');
    host.style.position = 'fixed';
    host.style.left = '-10000px';
    host.style.top = '0';
    host.style.width = '794px';
    host.style.background = '#ffffff';
    host.style.zIndex = '-1';
    const id = `codal-compilation-${Date.now()}`;
    const fieldLabel = compileField === 'all' ? 'All Legal Fields' : compileField;
    const subjectLabel =
      compileSubject === 'all'
        ? 'All Law Subjects'
        : compileSubjectOptions.find((s) => s.key === compileSubject)?.name || 'Selected Law Subject';
    const dateLabel = new Date().toLocaleDateString('en-PH', { year: 'numeric', month: 'long', day: 'numeric' });
    const body = compileGroups
      .map(
        (g) => `
        <section style="margin-bottom:18px;">
          <div style="background:#f3f4f6;border:1px solid #d1d5db;padding:8px 10px;margin-bottom:10px;">
            <div style="font-size:11px;letter-spacing:1.5px;text-transform:uppercase;color:#6b7280;font-weight:700;">Legal Field</div>
            <h2 style="margin:2px 0 0;font-size:20px;font-family:Georgia,'Times New Roman',serif;color:#111827;">${escapeHtml(g.field)}</h2>
          </div>
          ${g.subjects
            .map(
              (s) => `
            <div style="margin:0 0 14px 0;">
              <div data-pdf-keep-with-next="true" style="font-size:11px;letter-spacing:1px;text-transform:uppercase;color:#374151;font-weight:700;border-bottom:1px solid #e5e7eb;padding-bottom:4px;margin-bottom:8px;">
                Subject: ${escapeHtml(s.subject)}
              </div>
              ${s.provisions
                .map(
                  (p, i) => `
                <div data-pdf-avoid-break="true" style="padding:8px 0 10px 0;border-bottom:1px dashed #e5e7eb;">
                  <div style="font-size:10px;color:#6b7280;font-family:ui-monospace,Consolas,monospace;margin-bottom:2px;">${i + 1}. ${escapeHtml(p.deck_name || '')}</div>
                  <div style="font-size:14px;font-weight:700;font-family:Georgia,'Times New Roman',serif;color:#111827;white-space:pre-line;line-height:1.35;">${escapeHtml(p.front_text || '')}</div>
                  <div style="margin-top:6px;font-size:12px;line-height:1.7;color:#1f2937;font-family:Arial,Helvetica,sans-serif;">${richDisplay(p.back_text || '')}</div>
                </div>`
                )
                .join('')}
            </div>`
            )
            .join('')}
        </section>`
      )
      .join('');

    host.innerHTML = `
      <div id="${id}" style="width:794px;padding:28px 30px;background:#fff;color:#111827;font-family:Arial,Helvetica,sans-serif;">
        <div style="text-align:center;border-bottom:2px solid #111827;padding-bottom:12px;margin-bottom:18px;">
          <div style="font-size:10px;letter-spacing:2px;text-transform:uppercase;color:#6b7280;font-weight:700;">LexStudious PH</div>
          <h1 style="margin:6px 0 4px;font-size:26px;font-family:Georgia,'Times New Roman',serif;">Codal Provisions Compilation</h1>
          <div style="font-size:12px;color:#374151;">${escapeHtml(fieldLabel)} &bull; ${compileCount} provision(s) &bull; ${escapeHtml(dateLabel)}</div>
          <div style="font-size:10px;color:#6b7280;margin-top:4px;">Arranged ${sortOrder === 'asc' ? 'ascending (A–Z)' : 'descending (Z–A)'}; categorized by legal field and law subject.</div>
        </div>
        ${body}
      </div>`;
    document.body.appendChild(host);
    try {
      const name = sanitizeFileName(`Codal_Compilation_${fieldLabel.replace(/[^a-zA-Z0-9]+/g, '_')}`);
      await exportDigestToPDF(id, name, 'A4', { title: `Codal Provisions Compilation - ${fieldLabel}` });
      toast.success('Codal compilation PDF generated.');
      setCompileOpen(false);
    } catch (err: any) {
      toast.error('Failed to generate PDF: ' + (err?.message || err));
    } finally {
      host.remove();
      setCompilingPdf(false);
    }
  };

  const currentCard = filteredCards[currentCardIndex];

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border pb-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl sm:text-3xl font-serif font-bold tracking-tight text-foreground">
              Codal Provisions
            </h1>
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            Browse and review Philippine codal provisions, statutory elements, and bar recitation pointers.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            onClick={() => { setCompileField(selectedCategory); setCompileOpen(true); }}
            title="Generate a PDF compilation of codal provisions"
          >
            <Download className="h-4 w-4 mr-1.5" />
            Compile PDF
          </Button>

          {filteredCards.length > 0 && (
            <Button
              variant={practiceMode ? 'outline' : 'secondary'}
              onClick={() => {
                setPracticeMode(!practiceMode);
                setCurrentCardIndex(0);
                setIsRevealed(false);
              }}
            >
              {practiceMode ? (
                <>
                  <Layers className="h-4 w-4 mr-1.5" />
                  View Card Grid
                </>
              ) : (
                <>
                  <Play className="h-4 w-4 mr-1.5" />
                  Practice Deck ({filteredCards.length})
                </>
              )}
            </Button>
          )}

          <Button onClick={handleOpenCreator}>
            <ScrollText className="h-4 w-4 mr-1.5" />
            Create Codal Card
          </Button>
        </div>
      </div>

      {/* Search */}
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
        <Input
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search codal provisions, articles, keywords..."
          className="pl-9"
        />
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-3 items-center justify-between">
        <div className="flex flex-wrap gap-2.5 w-full sm:w-auto">
          <Select value={selectedCategory} onValueChange={setSelectedCategory}>
            <SelectTrigger className="w-full sm:w-52">
              <SelectValue placeholder="All Categories" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Legal Fields</SelectItem>
              {availableCategories.map((cat) => (
                <SelectItem key={cat} value={cat}>
                  {cat}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select
            value={selectedSubject}
            onValueChange={(v) => {
              setSelectedSubject(v);
              const next = new URLSearchParams(searchParams);
              if (v === 'all') next.delete('subject'); else next.set('subject', v);
              setSearchParams(next, { replace: true });
            }}
          >
            <SelectTrigger className="w-full sm:w-56">
              <SelectValue placeholder="All Subjects" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Law Subjects</SelectItem>
              {subjects.map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  {s.subject_name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Button
            variant="outline"
            size="sm"
            className="h-10 gap-1.5 font-mono text-xs"
            onClick={() => { setSortOrder((o) => (o === 'asc' ? 'desc' : 'asc')); setCurrentCardIndex(0); setIsRevealed(false); }}
            title={sortOrder === 'asc' ? 'Sorted A–Z (click for Z–A)' : 'Sorted Z–A (click for A–Z)'}
          >
            {sortOrder === 'asc' ? <ArrowDownAZ className="h-4 w-4" /> : <ArrowUpAZ className="h-4 w-4" />}
            {sortOrder === 'asc' ? 'A–Z' : 'Z–A'}
          </Button>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto">
          <span className="text-xs text-muted-foreground font-mono">{filteredCards.length} provision(s)</span>
          {(searchQuery || selectedCategory !== 'all' || selectedSubject !== 'all') && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setSearchQuery('');
                setSelectedCategory('all');
                setSelectedSubject('all');
                const next = new URLSearchParams(searchParams);
                next.delete('subject');
                setSearchParams(next, { replace: true });
              }}
              className="h-6 text-xs text-accent"
            >
              Clear
            </Button>
          )}
        </div>
      </div>

      {/* Practice Mode Active Session */}
      {practiceMode && currentCard ? (
        <div className="max-w-2xl mx-auto space-y-6 pt-2">
          {/* Progress Header */}
          <div className="flex items-center justify-between text-xs font-mono text-muted-foreground">
            <span>
              Card {currentCardIndex + 1} of {filteredCards.length}
            </span>

            <div className="flex items-center gap-2">
              <Badge variant="outline" className="px-2.5 py-0.5 text-xs font-mono tracking-wide">
                {currentCard.category}
              </Badge>
              {currentCard.subjects && (
                <Badge variant="outline" className="px-2.5 py-0.5 text-xs font-mono">
                  {currentCard.subjects.course_code || currentCard.subjects.subject_name}
                </Badge>
              )}
            </div>
          </div>

          <Progress
            value={((currentCardIndex + 1) / filteredCards.length) * 100}
            className="h-1.5"
          />

          {/* Codal Provision Card */}
          <div className="min-h-[360px] p-8 md:p-10 rounded-xl border border-border bg-card shadow-sm flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between text-xs font-mono text-muted-foreground mb-6 pb-2 border-b border-border/40">
                <span className="uppercase tracking-widest text-[11px] text-accent font-bold">
                  {isRevealed ? 'CODAL TEXT & ELEMENTS' : 'PROVISION PROMPT'}
                </span>
                <span className="text-[11px] text-muted-foreground">
                  {isRevealed ? 'Rate your recall' : 'Reveal when ready'}
                </span>
              </div>

              <div className="py-4 space-y-6">
                <div className={isRevealed ? 'text-left' : 'text-center py-6'}>
                  <h2 className="whitespace-pre-line font-serif text-xl sm:text-2xl font-bold tracking-tight text-foreground leading-snug max-w-xl mx-auto">
                    {currentCard.front_text}
                  </h2>
                  <p className="text-xs font-mono text-muted-foreground mt-4">
                    {currentCard.deck_name}
                  </p>
                </div>

                {isRevealed && (
                  <div
                    className="pt-5 border-t border-border/60 text-left text-sm sm:text-base leading-relaxed text-foreground font-sans prose prose-sm dark:prose-invert max-w-none [&_p]:my-1 [&_ol]:my-1 [&_ul]:my-1 [&_hr]:my-3"
                    dangerouslySetInnerHTML={{ __html: richDisplay(currentCard.back_text) }}
                  />
                )}
              </div>
            </div>

            <div className="text-center pt-4 border-t border-border/60 text-xs text-muted-foreground font-mono">
              {isRevealed ? 'Rate your recall to track your review' : 'Review the prompt, then reveal the codal provision'}
            </div>
          </div>

          {isRevealed ? (
            <div className="space-y-3">
              <div className="text-center text-xs font-mono text-muted-foreground">Rate your recitation accuracy:</div>
              <div className="grid grid-cols-4 gap-2.5">
                <Button variant="outline" onClick={() => handleRateCard('again')} className="h-12 border-red-300 dark:border-red-900 hover:bg-red-50 dark:hover:bg-red-950/40 text-red-600 dark:text-red-400 font-bold text-xs uppercase">Again</Button>
                <Button variant="outline" onClick={() => handleRateCard('hard')} className="h-12 border-amber-300 dark:border-amber-900 hover:bg-amber-50 dark:hover:bg-amber-950/40 text-amber-600 dark:text-amber-400 font-bold text-xs uppercase">Hard</Button>
                <Button variant="outline" onClick={() => handleRateCard('good')} className="h-12 border-blue-300 dark:border-blue-900 hover:bg-blue-50 dark:hover:bg-blue-950/40 text-blue-600 dark:text-blue-400 font-bold text-xs uppercase">Good</Button>
                <Button variant="outline" onClick={() => handleRateCard('easy')} className="h-12 border-emerald-300 dark:border-emerald-900 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 font-bold text-xs uppercase">Easy</Button>
              </div>
            </div>
          ) : (
            <div className="flex justify-center">
              <Button onClick={() => setIsRevealed(true)} size="lg" className="w-full sm:w-64">
                <Eye className="h-4 w-4 mr-2" />
                Reveal Codal Provision
              </Button>
            </div>
          )}

          {/* Nav Controls */}
          <div className="flex items-center justify-between pt-2">
            <Button
              variant="ghost"
              size="sm"
              disabled={currentCardIndex === 0}
              onClick={() => {
                setCurrentCardIndex((prev) => Math.max(0, prev - 1));
                setIsRevealed(false);
              }}
              className="text-xs"
            >
              <ChevronLeft className="h-4 w-4 mr-1" /> Previous Provision
            </Button>
            <Button
              variant="ghost"
              size="sm"
              disabled={currentCardIndex >= filteredCards.length - 1}
              onClick={() => {
                setCurrentCardIndex((prev) => Math.min(filteredCards.length - 1, prev + 1));
                setIsRevealed(false);
              }}
              className="text-xs"
            >
              Next Provision <ChevronRight className="h-4 w-4 ml-1" />
            </Button>
          </div>
        </div>
      ) : (
        /* Card Deck Grid */
        <div>
          {loading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {[1, 2, 3].map((n) => (
                <Card key={n} className="animate-pulse h-48 bg-muted/30" />
              ))}
            </div>
          ) : filteredCards.length === 0 ? (
            <EmptyState
              iconType="cards"
              title="No codal provisions found"
              description={
                searchQuery || selectedCategory !== 'all' || selectedSubject !== 'all'
                  ? 'No provisions matched your search or filters.'
                  : 'Build your library of codal provisions, statutory elements, and bar recitation pointers.'
              }
              actionLabel="Create Custom Codal Card"
              onAction={handleOpenCreator}
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {filteredCards.map((card) => (
                  <Card
                    key={card.id}
                    onClick={() => setViewCard(card)}
                    className="h-full flex flex-col justify-between border-border hover:shadow-sm transition-shadow group cursor-pointer"
                  >
                    <CardHeader className="pb-2.5">
                      <div className="flex flex-wrap items-center gap-2 mb-2">
                        <Badge variant="outline" className="px-2 py-0.5 text-[10px] font-mono tracking-wide">
                          {card.category}
                        </Badge>
                        {card.subjects && (
                          <Badge variant="secondary" className="px-2 py-0.5 text-[10px] font-mono">
                            {card.subjects.course_code || card.subjects.subject_name}
                          </Badge>
                        )}
                      </div>

                      <CardTitle className="font-serif text-base sm:text-lg font-bold leading-snug line-clamp-2">
                        {card.front_text}
                      </CardTitle>
                      <div className="text-[11px] font-mono text-muted-foreground pt-0.5">
                        {card.deck_name}
                      </div>
                    </CardHeader>

                    {/* Refined Line Height */}
                    <CardContent className="text-xs text-muted-foreground/90 line-clamp-4 leading-relaxed font-sans">
                      {plain(card.back_text)}
                    </CardContent>

                    <CardFooter className="border-t border-border/60 pt-2 pb-2 flex items-center justify-between text-xs bg-muted/15">
                      <span className="text-[11px] font-mono text-muted-foreground">
                        {card.review_count ? `Reviewed ${card.review_count}x` : 'Not reviewed'}
                      </span>
                      <div className="flex items-center gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 text-muted-foreground hover:text-foreground"
                          onClick={(e) => handleOpenEdit(card, e)}
                          title="Edit Provision"
                        >
                          <Edit2 className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 text-muted-foreground hover:text-destructive"
                          onClick={(e) => { e.stopPropagation(); setDeleteCardId(card.id); }}
                          title="Delete Provision"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </CardFooter>
                  </Card>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Custom Codal Provision Card Creator Modal */}
      <Dialog open={creatorOpen} onOpenChange={setCreatorOpen}>
        <DialogContent className="max-w-[calc(100%-2rem)] md:max-w-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <div className="flex items-center gap-2">
              <ScrollText className="h-5 w-5 text-accent" />
              <DialogTitle className="font-serif text-xl sm:text-2xl">
                {editingCard ? 'Edit Codal Provision Card' : 'Custom Codal Provision Card Creator'}
              </DialogTitle>
            </div>
            <DialogDescription className="text-xs">
              Structure statutory codal provisions with exact verbatim text, essential elements, and bar recitation pointers.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSaveCustomCodalCard} className="space-y-4 py-2">
            {/* Step 1: Statute / Codal Book Selector */}
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              <div className="sm:col-span-8 space-y-1.5">
                <Label>Philippine Statute / Codal Book *</Label>
                <Select value={selectedCodalBook} onValueChange={handleCodalBookChange}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PHILIPPINE_CODAL_BOOKS.map((b) => (
                      <SelectItem key={b.id} value={b.id}>
                        {b.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="sm:col-span-4 space-y-1.5">
                <Label>Legal Category</Label>
                <Select value={category} onValueChange={setCategory}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {availableCategories.map((cat) => (
                      <SelectItem key={cat} value={cat}>
                        {cat}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {selectedCodalBook === 'other' && (
              <div className="space-y-1.5">
                <Label htmlFor="customBook">Custom Statute Title / Republic Act</Label>
                <Input
                  id="customBook"
                  value={customBookName}
                  onChange={(e) => setCustomBookName(e.target.value)}
                  placeholder="e.g. Republic Act No. 9262 (VAWC) / Indigenous Peoples Rights Act"
                  required
                />
              </div>
            )}

            {/* Step 2: Provision Identification and Concept */}
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              <div className="sm:col-span-5 space-y-1.5">
                <Label htmlFor="articleSec">Article / Section / Rule Number *</Label>
                <Input
                  id="articleSec"
                  value={articleSection}
                  onChange={(e) => setArticleSection(e.target.value)}
                  placeholder="e.g. Article 1156 / Section 1 / Rule 65, Sec. 1"
                  required
                />
              </div>

              <div className="sm:col-span-7 space-y-1.5">
                <Label htmlFor="concept">Doctrinal Concept / Subject Title *</Label>
                <Input
                  id="concept"
                  value={conceptTitle}
                  onChange={(e) => setConceptTitle(e.target.value)}
                  placeholder="e.g. Concept and Requisites of an Obligation"
                  required
                />
              </div>
            </div>

            {/* Step 3: Linked Subject */}
            <div className="space-y-1.5">
              <Label>Link to Law Subject (Optional)</Label>
              <Select value={subjectId} onValueChange={setSubjectId}>
                <SelectTrigger>
                  <SelectValue placeholder="Select course (e.g. Obligations & Contracts, Constitutional Law)" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">-- General Codal Library --</SelectItem>
                  {subjects.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.subject_name} ({s.course_code || 'Law'})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Step 4: Verbatim Provision Text */}
            <div className="space-y-1.5">
              <Label>
                Verbatim Codal Provision Text *{' '}
                <span className="text-[11px] font-normal text-muted-foreground">
                  (Word-for-word statutory language)
                </span>
              </Label>
              <RichTextEditor
                value={verbatimText}
                onChange={setVerbatimText}
                placeholder="An obligation is a juridical necessity to give, to do or not to do."
                editorClassName="[&_.ql-editor]:min-h-[90px]"
              />
            </div>

            {/* Step 5: Essential Requisites / Elements Builder */}
            <div className="space-y-1.5">
              <Label>
                Essential Elements / Requisites{' '}
                <span className="text-[11px] font-normal text-muted-foreground">
                  (Numbered elements tested during recitation and bar exams)
                </span>
              </Label>
              <RichTextEditor
                value={elementsText}
                onChange={setElementsText}
                placeholder="Requisites: 1. Active Subject (Creditor / Obligee) 2. Passive Subject (Debtor / Obligor) 3. Prestation (Object) 4. Efficient Cause (Juridical Tie)"
                editorClassName="[&_.ql-editor]:min-h-[110px]"
              />
            </div>

            {/* Step 6: Recitation Pointers / Doctrinal Notes */}
            <div className="space-y-1.5">
              <Label>
                Recitation Pointers / Case Doctrines{' '}
                <span className="text-[11px] font-normal text-muted-foreground">
                  (Correlative rights, exceptions, or leading Supreme Court holdings)
                </span>
              </Label>
              <RichTextEditor
                value={barNotesText}
                onChange={setBarNotesText}
                placeholder="Distinguish natural obligations from civil obligations under Article 1423..."
                editorClassName="[&_.ql-editor]:min-h-[80px]"
              />
            </div>

            {/* Live Preview */}
            <div className="mt-4 p-4 rounded-lg border border-border bg-muted/20 space-y-3">
              <div className="text-xs font-mono font-semibold uppercase text-accent">
                Live Provision Preview
              </div>
              <div className="p-5 rounded-md border border-border bg-card shadow-xs space-y-4">
                <div className="space-y-1">
                  <div className="font-serif text-lg font-bold text-foreground">
                    {articleSection || 'Article ...'}
                  </div>
                  {conceptTitle && (
                    <div className="font-serif text-sm text-foreground/80 italic">
                      ({conceptTitle})
                    </div>
                  )}
                  <div className="text-[11px] font-mono text-muted-foreground pt-1">
                    {computedDeckName} &bull; {category}
                  </div>
                </div>
                <div className="text-xs space-y-2 leading-relaxed text-foreground/90 font-sans border-t border-border/50 pt-3">
                  <div
                    className="font-medium text-foreground prose prose-sm max-w-none [&_p]:my-1 [&_ol]:my-1 [&_ul]:my-1"
                    dangerouslySetInnerHTML={{ __html: richDisplay(verbatimText) || '<p class="text-muted-foreground">Codal provision text...</p>' }}
                  />
                  {!isRichTextEmpty(elementsText) && (
                    <div className="text-muted-foreground prose prose-sm max-w-none [&_p]:my-1 [&_ol]:my-1 [&_ul]:my-1 [&_hr]:my-2" dangerouslySetInnerHTML={{ __html: richDisplay(elementsText) }} />
                  )}
                  {barNotesText.trim() && (
                    <div className="text-accent text-[11px] border-t border-border/40 pt-2 prose prose-sm max-w-none [&_p]:my-1 [&_ol]:my-1 [&_ul]:my-1">
                      <p className="font-semibold not-prose text-accent text-[11px] mb-1">Recitation Notes / Pointers:</p>
                      <div dangerouslySetInnerHTML={{ __html: richDisplay(barNotesText) }} />
                    </div>
                  )}
                </div>
              </div>
            </div>

            <DialogFooter className="pt-4 border-t border-border">
              <Button type="button" variant="outline" onClick={() => setCreatorOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? 'Saving...' : editingCard ? 'Update Codal Card' : 'Save Codal Provision Card'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Provision Viewer */}
      <Dialog open={!!viewCard} onOpenChange={(open) => !open && setViewCard(null)}>
        <DialogContent className="max-w-[calc(100%-2rem)] md:max-w-2xl max-h-[90vh] overflow-y-auto p-5 sm:p-7 gap-5">
          {viewCard && (
            <>
              <DialogHeader className="space-y-2 pr-8 text-left">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="outline" className="text-[10px] font-mono">
                    {viewCard.category}
                  </Badge>
                  {viewCard.subjects && (
                    <Badge variant="secondary" className="text-[10px] font-mono">
                      {viewCard.subjects.course_code || viewCard.subjects.subject_name}
                    </Badge>
                  )}
                </div>
                <DialogTitle className="font-serif text-xl sm:text-2xl whitespace-pre-line leading-snug text-foreground">
                  {viewCard.front_text}
                </DialogTitle>
                <DialogDescription className="text-xs font-mono text-muted-foreground">
                  {viewCard.deck_name}
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-4">
                <div className="text-[11px] font-mono uppercase font-semibold text-accent tracking-wider">
                  Codal Text & Elements
                </div>
                <div className="rounded-md border border-border/60 bg-muted/10 p-4 sm:p-5">
                  <div
                    className="text-sm sm:text-base leading-7 text-foreground prose prose-sm dark:prose-invert max-w-none [&_p]:my-1.5 [&_ol]:my-1.5 [&_ul]:my-1.5 [&_hr]:my-3"
                    dangerouslySetInnerHTML={{ __html: richDisplay(viewCard.back_text) }}
                  />
                </div>
                <div className="text-[11px] font-mono text-muted-foreground pt-3 border-t border-border/50">
                  {viewCard.review_count ? `Reviewed ${viewCard.review_count} time(s)` : 'Not reviewed yet'}
                  {viewCard.last_reviewed_at ? ` • Last: ${new Date(viewCard.last_reviewed_at).toLocaleDateString()}` : ''}
                </div>
              </div>

              <DialogFooter className="pt-4 border-t border-border gap-2 sm:gap-0">
                <Button variant="outline" onClick={() => setViewCard(null)}>Close</Button>
                <Button onClick={() => { const c = viewCard; setViewCard(null); if (c) handleOpenEdit(c); }}>
                  <Edit2 className="h-4 w-4 mr-1.5" /> Edit
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Compile Codal Provisions PDF */}
      <Dialog open={compileOpen} onOpenChange={setCompileOpen}>
        <DialogContent className="max-w-[calc(100%-2rem)] md:max-w-lg">
          <DialogHeader>
            <div className="flex items-center gap-2">
              <FileText className="h-5 w-5 text-accent" />
              <DialogTitle className="font-serif text-xl">Compile Codal Provisions (PDF)</DialogTitle>
            </div>
            <DialogDescription className="text-xs">
              Generate a printable PDF compilation, categorized by legal field and law subject.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label>Legal Field</Label>
              <Select
                value={compileField}
                onValueChange={(v) => {
                  setCompileField(v);
                  setCompileSubject('all');
                }}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Legal Fields</SelectItem>
                  {availableCategories.map((cat) => (
                    <SelectItem key={cat} value={cat}>{cat}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label>Law Subject</Label>
              <Select value={compileSubject} onValueChange={setCompileSubject}>
                <SelectTrigger>
                  <SelectValue placeholder="All Law Subjects" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Law Subjects</SelectItem>
                  {compileSubjectOptions.map((s) => (
                    <SelectItem key={s.key} value={s.key}>{s.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-[11px] text-muted-foreground">Filter which law subject(s) to include in the compilation.</p>
            </div>

            <div className="rounded-md border border-border bg-muted/20 p-3 text-xs space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Provisions to include</span>
                <span className="font-mono font-semibold text-foreground">{compileCount}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Order</span>
                <span className="font-mono text-foreground">{sortOrder === 'asc' ? 'Ascending (A–Z)' : 'Descending (Z–A)'}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Grouping</span>
                <span className="text-foreground">Legal field → Law subject</span>
              </div>
            </div>
            <p className="text-[11px] text-muted-foreground">
              Tip: use the A–Z button on the page to switch between ascending and descending before generating.
            </p>
          </div>

          <DialogFooter className="pt-2 border-t border-border">
            <Button type="button" variant="outline" onClick={() => setCompileOpen(false)}>Cancel</Button>
            <Button onClick={handleGenerateCompilationPdf} disabled={compilingPdf || compileCount === 0}>
              <Download className="h-4 w-4 mr-1.5" />
              {compilingPdf ? 'Generating...' : 'Generate PDF'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation */}
      <AlertDialog open={!!deleteCardId} onOpenChange={(open) => !open && setDeleteCardId(null)}>
        <AlertDialogContent className="max-w-[calc(100%-2rem)] md:max-w-lg">
          <AlertDialogHeader>
            <AlertDialogTitle className="font-serif">Delete Provision?</AlertDialogTitle>
            <AlertDialogDescription className="text-sm">
              Are you sure you want to remove this codal provision?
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
