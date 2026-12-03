import {
  Box,
  ChevronLeft,
  ChevronRight,
  Clock,
  Edit2,
  Eye,
  Flame,
  Layers,
  Play,
  RotateCcw,
  ScrollText,
  Trash2,
} from 'lucide-react';
import { useEffect, useState } from 'react';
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
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/contexts/AuthContext';
import { fetchSubjects, supabase } from '@/db/client';
import type { Flashcard, FlashcardConfidence, Subject } from '@/types/database';
import { legalFieldsStorageKey, loadLegalFields } from '@/utils/legalFields';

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

const LEITNER_BOXES = [
  { level: 1, name: 'Box 1', label: 'Daily Review', intervalDays: 1, desc: 'New & unmemorized codal rules', color: 'border-red-500/40 text-red-600 bg-red-50/50 dark:bg-red-950/20' },
  { level: 2, name: 'Box 2', label: 'Every 2 Days', intervalDays: 2, desc: 'Recalled once, needs consolidation', color: 'border-amber-500/40 text-amber-600 bg-amber-50/50 dark:bg-amber-950/20' },
  { level: 3, name: 'Box 3', label: 'Every 4 Days', intervalDays: 4, desc: 'Elements & exceptions remembered', color: 'border-blue-500/40 text-blue-600 bg-blue-50/50 dark:bg-blue-950/20' },
  { level: 4, name: 'Box 4', label: 'Weekly (7d)', intervalDays: 7, desc: 'Strong recitation recall', color: 'border-purple-500/40 text-purple-600 bg-purple-50/50 dark:bg-purple-950/20' },
  { level: 5, name: 'Box 5', label: 'Mastered (14d)', intervalDays: 14, desc: 'Permanent bar exam memory', color: 'border-emerald-500/40 text-emerald-600 bg-emerald-50/50 dark:bg-emerald-950/20' },
];

const SEED_CODAL_CARDS = [
  {
    deck_name: 'Civil Code of the Philippines',
    category: 'Civil Law',
    leitner_box: 1,
    front_text: 'Article 1156, Civil Code of the Philippines\n(Concept of Obligation)',
    back_text: 'An obligation is a juridical necessity to give, to do or not to do.\n\nRequisites:\n1. Active Subject (Creditor / Obligee) - Has the right to demand.\n2. Passive Subject (Debtor / Obligor) - Bound to perform.\n3. Prestation (Object) - Conduct to be observed.\n4. Efficient Cause (Juridical Tie / Vinculum Juris) - The legal relation binding the parties.',
  },
  {
    deck_name: 'Civil Code of the Philippines',
    category: 'Civil Law',
    leitner_box: 1,
    front_text: 'Article 19, Civil Code of the Philippines\n(Principle of Abuse of Rights)',
    back_text: 'Every person must, in the exercise of his rights and in the performance of his duties, act with justice, give everyone his due, and observe honesty and good faith.\n\nElements:\n1. Legal right or duty exists.\n2. Right exercised in bad faith.\n3. Sole intent to prejudice or injure another.',
  },
  {
    deck_name: 'Civil Code of the Philippines',
    category: 'Civil Law',
    leitner_box: 2,
    front_text: 'Article 2176, Civil Code of the Philippines\n(Quasi-Delict / Culpa Aquiliana)',
    back_text: 'Whoever by act or omission causes damage to another, there being fault or negligence, is obliged to pay for the damage done, provided there is no pre-existing contractual relation between the parties.\n\nRequisites:\n1. Act or omission.\n2. Fault or negligence.\n3. Damage or injury caused.\n4. Direct causal connection between negligence and damage.\n5. No pre-existing contractual relation.',
  },
  {
    deck_name: '1987 Philippine Constitution',
    category: 'Constitutional Law',
    leitner_box: 3,
    front_text: 'Article III, Section 1, 1987 Constitution\n(Due Process & Equal Protection)',
    back_text: 'No person shall be deprived of life, liberty, or property without due process of law, nor shall any person be denied the equal protection of the laws.\n\nAspects:\n1. Substantive Due Process - Law itself must be fair, reasonable, and just.\n2. Procedural Due Process - Notice and opportunity to be heard before an impartial tribunal.',
  },
  {
    deck_name: 'Revised Penal Code',
    category: 'Criminal Law',
    leitner_box: 1,
    front_text: 'Article 3, Revised Penal Code\n(Definition of Felonies: Dolo vs. Culpa)',
    back_text: 'Acts and omissions punishable by law are felonies (delitos).\n\nFelonies are committed not only by means of deceit (dolo) but also by means of fault (culpa).\n\n- Deceit (Dolo): With deliberate fraudulent intent.\n- Fault (Culpa): Resulting from imprudence, negligence, lack of foresight, or lack of skill.',
  },
];

export default function FlashcardsPage() {
  const { user } = useAuth();

  const [cards, setCards] = useState<Flashcard[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [loading, setLoading] = useState(true);
  const [legalFields, setLegalFields] = useState<string[]>(() => loadLegalFields(null));

  // Filters
  const [selectedSubject, setSelectedSubject] = useState('all');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [selectedBox, setSelectedBox] = useState<string>('all'); // 'all', '1', '2', '3', '4', '5', 'due'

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
          .select('id, subject_id, deck_name, category, front_text, back_text, confidence_level, leitner_box, review_count, last_reviewed_at, next_review_at, created_at, updated_at, subjects(subject_name, course_code, color_tag)')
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
          leitner_box: item.leitner_box || 1,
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
    const key = legalFieldsStorageKey(user?.id);
    const onStorage = (event: StorageEvent) => {
      if (event.key !== key) return;
      setLegalFields(loadLegalFields(user?.id));
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [user?.id]);

  // Check if a card is due for review today
  const isCardDue = (c: Flashcard) => {
    if (!c.next_review_at) return true;
    return new Date(c.next_review_at) <= new Date();
  };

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
    setVerbatimText(backParts[0]?.trim() || card.back_text);
    setElementsText(backParts[1]?.trim() || '');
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

  const assembledBackText = `${verbatimText.trim()}${
    elementsText.trim() ? `\n\n${elementsText.trim()}` : ''
  }${barNotesText.trim() ? `\n\nRecitation Notes / Pointers:\n${barNotesText.trim()}` : ''}`;

  const handleSaveCustomCodalCard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!articleSection.trim()) {
      toast.error('Article or Section number is required');
      return;
    }
    if (!verbatimText.trim()) {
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
          leitner_box: 1,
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

  // Filter cards by Subject, Category, and Leitner Box
  const filteredCards = cards.filter((c) => {
    const matchesSubject = selectedSubject === 'all' || c.subject_id === selectedSubject;
    const matchesCategory = selectedCategory === 'all' || c.category === selectedCategory;

    let matchesBox = true;
    if (selectedBox === 'due') {
      matchesBox = isCardDue(c);
    } else if (selectedBox !== 'all') {
      const targetBox = parseInt(selectedBox, 10);
      matchesBox = (c.leitner_box || 1) === targetBox;
    }

    return matchesSubject && matchesCategory && matchesBox;
  });

  const availableCategories = Array.from(
    new Set([...legalFields, ...cards.map((c) => c.category).filter(Boolean)])
  );

  // Calculate box counts
  const totalDueCount = cards.filter(isCardDue).length;
  const getBoxCardCount = (boxLevel: number) =>
    cards.filter((c) => (c.leitner_box || 1) === boxLevel).length;
  const getBoxDueCount = (boxLevel: number) =>
    cards.filter((c) => (c.leitner_box || 1) === boxLevel && isCardDue(c)).length;

  // Leitner Spaced Repetition Rating Handler
  const handleRateCard = async (rating: FlashcardConfidence) => {
    const currentCard = filteredCards[currentCardIndex];
    if (!currentCard || !user) return;

    const currentBox = currentCard.leitner_box || 1;
    let nextBox = currentBox;
    let intervalDays = 1;

    // Leitner scheduling algorithm
    if (rating === 'easy' || rating === 'good') {
      // Advance to next box (capped at Box 5)
      nextBox = Math.min(5, currentBox + 1);
      const boxConfig = LEITNER_BOXES.find((b) => b.level === nextBox);
      intervalDays = boxConfig ? boxConfig.intervalDays : 7;
    } else if (rating === 'hard') {
      // Demote by 1 box (or remain in Box 1)
      nextBox = Math.max(1, currentBox - 1);
      intervalDays = 1;
    } else if (rating === 'again') {
      // Fail/Stumbled: Demote straight back to Box 1 for daily review
      nextBox = 1;
      intervalDays = 1;
    }

    const nextReview = new Date(Date.now() + intervalDays * 24 * 60 * 60 * 1000).toISOString();
    const updatedReviewCount = (currentCard.review_count || 0) + 1;

    try {
      const { error } = await supabase
        .from('flashcards')
        .update({
          leitner_box: nextBox,
          confidence_level: rating,
          review_count: updatedReviewCount,
          last_reviewed_at: new Date().toISOString(),
          next_review_at: nextReview,
          updated_at: new Date().toISOString(),
        })
        .eq('id', currentCard.id);

      if (error) throw error;

      setCards((prev) =>
        prev.map((c) =>
          c.id === currentCard.id
            ? {
                ...c,
                leitner_box: nextBox,
                confidence_level: rating,
                review_count: updatedReviewCount,
                last_reviewed_at: new Date().toISOString(),
                next_review_at: nextReview,
              }
            : c
        )
      );

      toast.success(
        nextBox > currentBox
          ? `Promoted to Leitner Box ${nextBox} (Review in ${intervalDays}d)`
          : nextBox < currentBox
          ? `Demoted to Box ${nextBox} for daily review`
          : `Kept in Box ${nextBox} (Review in ${intervalDays}d)`
      );

      if (currentCardIndex < filteredCards.length - 1) {
        setCurrentCardIndex((prev) => prev + 1);
        setIsRevealed(false);
      } else {
        toast.success('Completed all cards in this Leitner session!');
        setIsRevealed(false);
      }
    } catch (err: any) {
      toast.error('Failed to save Leitner review status: ' + err.message);
    }
  };

  const startPracticeDue = () => {
    setSelectedBox('due');
    setPracticeMode(true);
    setCurrentCardIndex(0);
    setIsRevealed(false);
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
            <Badge variant="outline" className="text-xs font-mono text-accent border-accent/40">
              Leitner Spaced Repetition
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            5-Stage Leitner Box memory scheduler for Philippine codal provisions, statutory elements, and bar recitations.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {totalDueCount > 0 && (
            <Button
              variant="default"
              onClick={startPracticeDue}
              className="bg-accent hover:bg-accent/90 text-accent-foreground"
            >
              <Flame className="h-4 w-4 mr-1.5" />
              Practice Due Cards ({totalDueCount})
            </Button>
          )}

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

      {/* 5-Stage Leitner Box Spaced Repetition Dashboard */}
      <div className="space-y-2">
        <div className="flex items-center justify-between text-xs font-mono text-muted-foreground px-1">
          <span className="flex items-center gap-1.5">
            <Box className="h-3.5 w-3.5 text-accent" />
            LEITNER BOX REVIEW SCHEDULER:
          </span>
          <span>Click any box to filter and practice</span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2.5">
          {/* Box 'All' */}
          <button
            type="button"
            onClick={() => setSelectedBox('all')}
            className={`p-3 rounded-lg border text-left transition-all ${
              selectedBox === 'all'
                ? 'border-primary ring-1 ring-primary bg-primary/5 font-semibold'
                : 'border-border bg-card hover:border-border/80'
            }`}
          >
            <div className="text-[11px] font-mono text-muted-foreground uppercase">All Boxes</div>
            <div className="text-xl font-bold font-serif text-foreground mt-0.5">{cards.length}</div>
            <div className="text-[10px] text-muted-foreground">Total Deck Cards</div>
          </button>

          {/* Boxes 1 to 5 */}
          {LEITNER_BOXES.map((box) => {
            const count = getBoxCardCount(box.level);
            const due = getBoxDueCount(box.level);
            const isSelected = selectedBox === String(box.level);

            return (
              <button
                key={box.level}
                type="button"
                onClick={() => setSelectedBox(String(box.level))}
                className={`p-3 rounded-lg border text-left transition-all ${
                  isSelected
                    ? 'border-primary ring-1 ring-primary bg-primary/5 font-semibold'
                    : 'border-border bg-card hover:border-border/80'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-mono font-bold text-foreground">
                    {box.name}
                  </span>
                  {due > 0 && (
                    <span className="text-[10px] px-1.5 py-0.2 rounded bg-red-500/10 text-red-600 font-mono font-bold">
                      {due} due
                    </span>
                  )}
                </div>

                <div className="text-xl font-bold font-serif text-foreground mt-0.5">
                  {count}
                </div>
                <div className="text-[10px] text-muted-foreground truncate" title={box.label}>
                  {box.label}
                </div>
              </button>
            );
          })}
        </div>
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

          <Select value={selectedSubject} onValueChange={setSelectedSubject}>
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
        </div>

        {selectedBox !== 'all' && (
          <div className="flex items-center gap-2 self-start sm:self-auto">
            <span className="text-xs text-muted-foreground font-mono">
              Filtered: {selectedBox === 'due' ? 'Cards Due Today' : `Box ${selectedBox}`}
            </span>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setSelectedBox('all')}
              className="h-6 text-xs text-accent"
            >
              Reset Filter
            </Button>
          </div>
        )}
      </div>

      {/* Practice Mode Active Session */}
      {practiceMode && currentCard ? (
        <div className="max-w-2xl mx-auto space-y-6 pt-2">
          {/* Progress Header */}
          <div className="flex items-center justify-between text-xs font-mono text-muted-foreground">
            <span>
              Card {currentCardIndex + 1} of {filteredCards.length}
            </span>

            {/* Refined Citation Badges Spacing & Leitner Level */}
            <div className="flex items-center gap-2">
              <Badge variant="outline" className="px-2.5 py-0.5 text-xs font-mono tracking-wide bg-accent/5 text-accent border-accent/30 font-semibold">
                Box {currentCard.leitner_box || 1} &bull; {LEITNER_BOXES[(currentCard.leitner_box || 1) - 1]?.label}
              </Badge>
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
                  <div className="pt-5 border-t border-border/60 whitespace-pre-line text-left text-sm sm:text-base leading-relaxed text-foreground font-sans">
                    {currentCard.back_text}
                  </div>
                )}
              </div>
            </div>

            <div className="text-center pt-4 border-t border-border/60 text-xs text-muted-foreground font-mono">
              {isRevealed ? 'Rate your memory to schedule next Leitner review' : 'Review the prompt, then reveal the codal provision'}
            </div>
          </div>

          {isRevealed ? (
            <div className="space-y-3">
              <div className="text-center text-xs font-mono text-muted-foreground">
                Rate your recitation accuracy (updates card's Leitner Box):
              </div>
              <div className="grid grid-cols-4 gap-2.5">
                <Button
                  variant="outline"
                  onClick={() => handleRateCard('again')}
                  className="flex flex-col h-16 border-red-300 dark:border-red-900 hover:bg-red-50 dark:hover:bg-red-950/40 text-red-600 dark:text-red-400"
                >
                  <span className="font-bold text-xs uppercase">Again</span>
                  <span className="text-[10px] font-mono mt-0.5">Demote to Box 1</span>
                  <span className="text-[9px] opacity-75">Review in 1d</span>
                </Button>
                <Button
                  variant="outline"
                  onClick={() => handleRateCard('hard')}
                  className="flex flex-col h-16 border-amber-300 dark:border-amber-900 hover:bg-amber-50 dark:hover:bg-amber-950/40 text-amber-600 dark:text-amber-400"
                >
                  <span className="font-bold text-xs uppercase">Hard</span>
                  <span className="text-[10px] font-mono mt-0.5">Step Down</span>
                  <span className="text-[9px] opacity-75">Review in 1d</span>
                </Button>
                <Button
                  variant="outline"
                  onClick={() => handleRateCard('good')}
                  className="flex flex-col h-16 border-blue-300 dark:border-blue-900 hover:bg-blue-50 dark:hover:bg-blue-950/40 text-blue-600 dark:text-blue-400"
                >
                  <span className="font-bold text-xs uppercase">Good</span>
                  <span className="text-[10px] font-mono mt-0.5">Promote +1 Box</span>
                  <span className="text-[9px] opacity-75">Scheduled interval</span>
                </Button>
                <Button
                  variant="outline"
                  onClick={() => handleRateCard('easy')}
                  className="flex flex-col h-16 border-emerald-300 dark:border-emerald-900 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400"
                >
                  <span className="font-bold text-xs uppercase">Easy</span>
                  <span className="text-[10px] font-mono mt-0.5">Promote +1 Box</span>
                  <span className="text-[9px] opacity-75">Scheduled interval</span>
                </Button>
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
              title="No codal flashcards found"
              description={
                selectedCategory !== 'all' || selectedSubject !== 'all' || selectedBox !== 'all'
                  ? 'No cards matched your category, subject, or Leitner box filter.'
                  : 'Build your active recall decks for codal provisions, statutory elements, and bar recitation pointers.'
              }
              actionLabel="Create Custom Codal Card"
              onAction={handleOpenCreator}
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {filteredCards.map((card) => {
                const boxLevel = card.leitner_box || 1;
                const boxInfo = LEITNER_BOXES[boxLevel - 1];
                const due = isCardDue(card);

                return (
                  <Card
                    key={card.id}
                    onClick={() => setViewCard(card)}
                    className={`h-full flex flex-col justify-between border-border hover:shadow-sm transition-shadow group cursor-pointer ${
                      due ? 'ring-1 ring-red-500/20' : ''
                    }`}
                  >
                    <CardHeader className="pb-2.5">
                      {/* Refined Citation Badge Spacing & Leitner Box Badge */}
                      <div className="flex flex-wrap items-center gap-2 mb-2">
                        <Badge
                          variant="outline"
                          className={`px-2 py-0.5 text-[10px] font-mono font-semibold ${boxInfo?.color || ''}`}
                        >
                          Box {boxLevel} ({boxInfo?.label})
                        </Badge>
                        {due ? (
                          <Badge variant="destructive" className="px-1.5 py-0.5 text-[9px] uppercase font-mono">
                            Due Today
                          </Badge>
                        ) : card.next_review_at ? (
                          <span className="text-[10px] font-mono text-muted-foreground flex items-center gap-1">
                            <Clock className="h-3 w-3" /> Due {new Date(card.next_review_at).toLocaleDateString()}
                          </span>
                        ) : null}
                        <Badge variant="outline" className="px-2 py-0.5 text-[10px] font-mono tracking-wide">
                          {card.category}
                        </Badge>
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
                      {card.back_text}
                    </CardContent>

                    <CardFooter className="border-t border-border/60 pt-2 pb-2 flex items-center justify-between text-xs bg-muted/15">
                      <span className="text-[11px] font-mono text-muted-foreground">
                        Reviews: {card.review_count || 0}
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
                );
              })}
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
              <Label htmlFor="verbatim">
                Verbatim Codal Provision Text *{' '}
                <span className="text-[11px] font-normal text-muted-foreground">
                  (Word-for-word statutory language)
                </span>
              </Label>
              <Textarea
                id="verbatim"
                value={verbatimText}
                onChange={(e) => setVerbatimText(e.target.value)}
                placeholder="An obligation is a juridical necessity to give, to do or not to do."
                rows={3}
                required
              />
            </div>

            {/* Step 5: Essential Requisites / Elements Builder */}
            <div className="space-y-1.5">
              <Label htmlFor="elements">
                Essential Elements / Requisites{' '}
                <span className="text-[11px] font-normal text-muted-foreground">
                  (Numbered elements tested during recitation and bar exams)
                </span>
              </Label>
              <Textarea
                id="elements"
                value={elementsText}
                onChange={(e) => setElementsText(e.target.value)}
                placeholder="Requisites:&#10;1. Active Subject (Creditor / Obligee)&#10;2. Passive Subject (Debtor / Obligor)&#10;3. Prestation (Object)&#10;4. Efficient Cause (Juridical Tie)"
                rows={4}
              />
            </div>

            {/* Step 6: Recitation Pointers / Doctrinal Notes */}
            <div className="space-y-1.5">
              <Label htmlFor="barnotes">
                Recitation Pointers / Case Doctrines{' '}
                <span className="text-[11px] font-normal text-muted-foreground">
                  (Correlative rights, exceptions, or leading Supreme Court holdings)
                </span>
              </Label>
              <Textarea
                id="barnotes"
                value={barNotesText}
                onChange={(e) => setBarNotesText(e.target.value)}
                placeholder="Distinguish natural obligations from civil obligations under Article 1423..."
                rows={2}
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
                <div className="text-xs space-y-2 whitespace-pre-line leading-relaxed text-foreground/90 font-sans border-t border-border/50 pt-3">
                  <p className="font-medium text-foreground">{verbatimText || 'Codal provision text...'}</p>
                  {elementsText && <p className="text-muted-foreground">{elementsText}</p>}
                  {barNotesText && <p className="text-accent text-[11px] border-t border-border/40 pt-1">Recitation Notes: {barNotesText}</p>}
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
        <DialogContent className="max-w-[calc(100%-2rem)] md:max-w-2xl max-h-[90vh] overflow-y-auto">
          {viewCard && (
            <>
              <DialogHeader>
                <div className="flex flex-wrap items-center gap-2 mb-1">
                  <Badge variant="outline" className="text-[10px] font-mono">
                    Box {viewCard.leitner_box || 1}
                  </Badge>
                  <Badge variant="outline" className="text-[10px] font-mono">
                    {viewCard.category}
                  </Badge>
                </div>
                <DialogTitle className="font-serif text-xl sm:text-2xl whitespace-pre-line leading-snug">
                  {viewCard.front_text}
                </DialogTitle>
                <DialogDescription className="text-xs font-mono">
                  {viewCard.deck_name}
                </DialogDescription>
              </DialogHeader>
              <div className="py-2 space-y-3">
                <div className="text-xs font-mono uppercase font-semibold text-accent tracking-wider">
                  Codal Text & Elements
                </div>
                <div className="whitespace-pre-line text-sm sm:text-base leading-relaxed text-foreground">
                  {viewCard.back_text}
                </div>
              </div>
              <DialogFooter className="pt-4 border-t border-border">
                <Button variant="outline" onClick={() => setViewCard(null)}>Close</Button>
                <Button onClick={() => { const c = viewCard; setViewCard(null); if (c) handleOpenEdit(c); }}>
                  <Edit2 className="h-4 w-4 mr-1.5" /> Edit
                </Button>
              </DialogFooter>
            </>
          )}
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
