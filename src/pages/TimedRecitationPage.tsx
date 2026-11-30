import { useState, useEffect, useRef } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { fetchSubjects, supabase } from '@/db/client';
import type { Subject, Flashcard, CaseDigest } from '@/types/database';
import { Card, CardContent, CardDescription, CardHeader, CardTitle, CardFooter } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Label } from '@/components/ui/label';
import { toast } from 'sonner';
import {
  Timer,
  Play,
  RotateCcw,
  CheckCircle2,
  XCircle,
  Eye,
  Award,
  Flame,
  Pause,
  AlertTriangle,
  Scale,
  ScrollText,
  ArrowLeft,
  GraduationCap,
  Clock,
  ShieldCheck,
} from 'lucide-react';

type RecitationScope = 'all' | 'codal' | 'cases';

interface RecitationPrompt {
  id: string;
  type: 'codal' | 'case';
  title: string;
  subtitle?: string;
  category?: string;
  subjectName?: string;
  promptQuestion: string;
  targetAnswer: string;
  secondaryAnswer?: string;
}

export default function TimedRecitationPage() {
  const { user } = useAuth();

  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [flashcards, setFlashcards] = useState<Flashcard[]>([]);
  const [digests, setDigests] = useState<CaseDigest[]>([]);
  const [loading, setLoading] = useState(true);

  // Setup configuration state
  const [scope, setScope] = useState<RecitationScope>('all');
  const [selectedSubject, setSelectedSubject] = useState('all');
  const [timerDuration, setTimerDuration] = useState(60); // seconds: 30, 45, 60, 90, 120
  const [promptCount, setPromptCount] = useState(10); // 5, 10, 15, 20

  // Active Session state
  const [inSession, setInSession] = useState(false);
  const [sessionCompleted, setSessionCompleted] = useState(false);
  const [queue, setQueue] = useState<RecitationPrompt[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [timeLeft, setTimeLeft] = useState(60);
  const [isTimerRunning, setIsTimerRunning] = useState(false);
  const [isAnswerRevealed, setIsAnswerRevealed] = useState(false);

  // Results tracking
  const [results, setResults] = useState<{
    prompt: RecitationPrompt;
    passed: boolean;
    timeSpent: number;
  }[]>([]);

  const timerRef = useRef<any>(null);

  // Fetch student's flashcards and case digests
  const fetchData = async () => {
    if (!user) return;
    setLoading(true);
    try {
      const [{ data: sData }, { data: fData }, { data: dData }] = await Promise.all([
        fetchSubjects(user.id),
        supabase
          .from('flashcards')
          .select('*, subjects(subject_name, course_code)')
          .eq('user_id', user.id),
        supabase
          .from('case_digests')
          .select('id, case_title, gr_number, ponente, area_of_law, facts, ratio_decidendi, doctrine, subject_id, updated_at, subjects(subject_name, course_code)')
          .eq('user_id', user.id)
          .order('updated_at', { ascending: false }),
      ]);

      setSubjects(sData || []);
      setFlashcards((fData as Flashcard[]) || []);
      setDigests((dData as CaseDigest[]) || []);
    } catch (err: any) {
      toast.error('Failed to load recitation data: ' + err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [user]);

  // Timer countdown hook
  useEffect(() => {
    if (inSession && !sessionCompleted && isTimerRunning) {
      timerRef.current = setInterval(() => {
        setTimeLeft((prev) => {
          if (prev <= 1) {
            clearInterval(timerRef.current);
            setIsTimerRunning(false);
            toast.warning("Time's up! Conclude your recitation and reveal the answer.");
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
    } else {
      if (timerRef.current) clearInterval(timerRef.current);
    }

    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [inSession, sessionCompleted, isTimerRunning]);

  // Build and start randomized drill
  const handleStartDrill = () => {
    const pool: RecitationPrompt[] = [];

    // 1. Add Codal flashcards
    if (scope === 'all' || scope === 'codal') {
      const filteredCards = flashcards.filter(
        (c) => selectedSubject === 'all' || c.subject_id === selectedSubject
      );

      filteredCards.forEach((c) => {
        pool.push({
          id: `codal-${c.id}`,
          type: 'codal',
          title: (c.front_text ?? "").split('\n')[0] || (c.front_text ?? ""),
          subtitle: c.deck_name,
          category: c.category,
          subjectName: c.subjects?.subject_name,
          promptQuestion: `Recite verbatim and give the essential requisites for: ${(c.front_text ?? '').replace(/\n/g, ' ')}`,
          targetAnswer: c.back_text,
        });
      });
    }

    // 2. Add Case digests
    if (scope === 'all' || scope === 'cases') {
      const filteredDigests = digests.filter(
        (d) => selectedSubject === 'all' || d.subject_id === selectedSubject
      );

      filteredDigests.forEach((d) => {
        pool.push({
          id: `case-${d.id}`,
          type: 'case',
          title: d.case_title,
          subtitle: `${d.gr_number || 'Philippine SC'} • ${d.ponente ? `Ponente: Justice ${d.ponente}` : 'En Banc'}`,
          category: d.area_of_law || undefined,
          subjectName: d.subjects?.subject_name,
          promptQuestion: `Recite the material facts, legal issue, and Supreme Court doctrine in: ${d.case_title}`,
          targetAnswer: `MATERIAL FACTS:\n${d.facts || 'No facts recorded.'}\n\nCORE LEGAL ISSUE & RATIO DECIDENDI:\n${d.ratio_decidendi || 'See doctrine below.'}\n\nSUPREME COURT DOCTRINE:\n${d.doctrine || 'No doctrine recorded.'}`,
        });
      });
    }

    if (pool.length === 0) {
      toast.error('No items found for the selected scope and subject.');
      return;
    }

    // Fisher-Yates shuffle
    const shuffled = [...pool];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }

    const selectedQueue = shuffled.slice(0, Math.min(promptCount, shuffled.length));

    setQueue(selectedQueue);
    setCurrentIndex(0);
    setTimeLeft(timerDuration);
    setIsTimerRunning(true);
    setIsAnswerRevealed(false);
    setResults([]);
    setSessionCompleted(false);
    setInSession(true);
  };

  // User evaluation
  const handleScorePrompt = (passed: boolean) => {
    const currentPrompt = queue[currentIndex];
    const spent = timerDuration - timeLeft;

    setResults((prev) => [
      ...prev,
      {
        prompt: currentPrompt,
        passed,
        timeSpent: Math.max(1, spent),
      },
    ]);

    if (currentIndex < queue.length - 1) {
      setCurrentIndex((prev) => prev + 1);
      setTimeLeft(timerDuration);
      setIsTimerRunning(true);
      setIsAnswerRevealed(false);
    } else {
      setSessionCompleted(true);
      setIsTimerRunning(false);
      toast.success('Timed Recitation Drill Completed!');
    }
  };

  const handleRestartFailed = () => {
    const failedPrompts = results.filter((r) => !r.passed).map((r) => r.prompt);
    if (failedPrompts.length === 0) {
      toast.info('No stumbled items to retry! Excellent job.');
      return;
    }

    setQueue(failedPrompts);
    setCurrentIndex(0);
    setTimeLeft(timerDuration);
    setIsTimerRunning(true);
    setIsAnswerRevealed(false);
    setResults([]);
    setSessionCompleted(false);
    setInSession(true);
  };

  const currentPrompt = queue[currentIndex];
  const passedCount = results.filter((r) => r.passed).length;
  const accuracyPercent = results.length > 0 ? Math.round((passedCount / results.length) * 100) : 0;

  // Format MM:SS
  const formatTime = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  return (
    <div className="space-y-6 max-w-5xl mx-auto pb-16">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border pb-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl sm:text-3xl font-serif font-bold tracking-tight text-foreground">
              Randomized Timed Recitation Drill
            </h1>
            <Badge variant="outline" className="text-xs font-mono text-accent border-accent/40">
              Bar Recitation Simulator
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            Simulate high-pressure law school classroom recitations and bar oral examinations with randomized prompts and active countdown timers.
          </p>
        </div>

        {inSession && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setInSession(false);
              setSessionCompleted(false);
              setIsTimerRunning(false);
            }}
            className="self-start sm:self-auto text-xs"
          >
            <ArrowLeft className="h-3.5 w-3.5 mr-1" /> Exit Drill Setup
          </Button>
        )}
      </div>

      {loading ? (
        <div className="p-12 text-center text-muted-foreground text-sm">
          Loading recitation prompt pool...
        </div>
      ) : !inSession ? (
        /* Setup Drill Screen */
        <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
          <div className="md:col-span-8 space-y-6">
            <Card>
              <CardHeader>
                <CardTitle className="font-serif text-xl flex items-center gap-2">
                  <Timer className="h-5 w-5 text-accent" /> Configure Recitation Drill
                </CardTitle>
                <CardDescription className="text-xs">
                  Customize the recitation scope, question bank, countdown timer, and prompt pool size.
                </CardDescription>
              </CardHeader>

              <CardContent className="space-y-5">
                {/* 1. Recitation Scope Selection */}
                <div className="space-y-2">
                  <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    1. Recitation Prompt Scope
                  </Label>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <button
                      type="button"
                      onClick={() => setScope('all')}
                      className={`p-3.5 rounded-lg border text-left transition-all ${
                        scope === 'all'
                          ? 'border-primary ring-2 ring-primary/30 bg-primary/5 font-semibold shadow-xs'
                          : 'border-border bg-card hover:border-border/80'
                      }`}
                    >
                      <div className="flex items-center gap-2 font-serif text-sm">
                        <Flame className="h-4 w-4 text-accent" /> Combined Bar Mix
                      </div>
                      <div className="text-[11px] text-muted-foreground mt-1">
                        Random codal provisions & landmark case facts
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setScope('codal')}
                      className={`p-3.5 rounded-lg border text-left transition-all ${
                        scope === 'codal'
                          ? 'border-primary ring-2 ring-primary/30 bg-primary/5 font-semibold shadow-xs'
                          : 'border-border bg-card hover:border-border/80'
                      }`}
                    >
                      <div className="flex items-center gap-2 font-serif text-sm">
                        <ScrollText className="h-4 w-4 text-accent" /> Codal Provisions Only
                      </div>
                      <div className="text-[11px] text-muted-foreground mt-1">
                        Verbatim codal text, elements & requisites
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setScope('cases')}
                      className={`p-3.5 rounded-lg border text-left transition-all ${
                        scope === 'cases'
                          ? 'border-primary ring-2 ring-primary/30 bg-primary/5 font-semibold shadow-xs'
                          : 'border-border bg-card hover:border-border/80'
                      }`}
                    >
                      <div className="flex items-center gap-2 font-serif text-sm">
                        <Scale className="h-4 w-4 text-accent" /> Case Facts & Rulings
                      </div>
                      <div className="text-[11px] text-muted-foreground mt-1">
                        Material facts, issues & Supreme Court doctrines
                      </div>
                    </button>
                  </div>
                </div>

                {/* 2. Course / Subject Selection */}
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    2. Filter by Course Subject
                  </Label>
                  <Select value={selectedSubject} onValueChange={setSelectedSubject}>
                    <SelectTrigger>
                      <SelectValue placeholder="All Subjects" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Law School Courses</SelectItem>
                      {subjects.map((s) => (
                        <SelectItem key={s.id} value={s.id}>
                          {s.subject_name} ({s.course_code || 'Law'})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {/* 3. Timer Duration */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      3. Countdown Timer per Prompt
                    </Label>
                    <span className="text-xs font-mono font-bold text-accent">
                      {timerDuration} seconds ({formatTime(timerDuration)})
                    </span>
                  </div>
                  <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                    {[30, 45, 60, 90, 120].map((t) => (
                      <Button
                        key={t}
                        type="button"
                        variant={timerDuration === t ? 'default' : 'outline'}
                        size="sm"
                        onClick={() => setTimerDuration(t)}
                        className="text-xs font-mono font-semibold"
                      >
                        {t}s
                      </Button>
                    ))}
                  </div>
                </div>

                {/* 4. Number of Prompts */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      4. Drill Session Length
                    </Label>
                    <span className="text-xs font-mono font-bold text-accent">
                      {promptCount} random prompts
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {[5, 10, 15, 20].map((c) => (
                      <Button
                        key={c}
                        type="button"
                        variant={promptCount === c ? 'default' : 'outline'}
                        size="sm"
                        onClick={() => setPromptCount(c)}
                        className="text-xs font-mono font-semibold"
                      >
                        {c} Prompts
                      </Button>
                    ))}
                  </div>
                </div>
              </CardContent>

              <CardFooter className="pt-2 border-t border-border flex justify-between items-center">
                <div className="text-xs font-mono text-muted-foreground">
                  Available Prompts: {flashcards.length} Codals &bull; {digests.length} Case Digests
                </div>
                <Button onClick={handleStartDrill} size="lg" className="font-semibold shadow-sm">
                  <Play className="h-4 w-4 mr-1.5" />
                  Launch Recitation Drill
                </Button>
              </CardFooter>
            </Card>
          </div>

          {/* Tips Sidebar */}
          <div className="md:col-span-4 space-y-4">
            <Card className="bg-muted/15 border-border">
              <CardHeader className="pb-3">
                <CardTitle className="font-serif text-base flex items-center gap-2">
                  <GraduationCap className="h-4 w-4 text-accent" /> Recitation Protocol
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-xs text-muted-foreground leading-relaxed font-sans">
                <p>
                  <strong>1. Speak Aloud:</strong> Treat every prompt as an oral question from your law professor. Stand or sit upright and articulate without hesitation.
                </p>
                <p>
                  <strong>2. Beat the Clock:</strong> Recite the core statutory rule or legal doctrine before the countdown reaches zero.
                </p>
                <p>
                  <strong>3. Strict Self-Scoring:</strong> Only mark &ldquo;Recited Accurately&rdquo; if you captured the critical codal elements or doctrinal holding.
                </p>
                <p>
                  <strong>4. Retry Queue:</strong> Any stumbled prompt can be instantly reviewed at the end of the session.
                </p>
              </CardContent>
            </Card>
          </div>
        </div>
      ) : sessionCompleted ? (
        /* Results Summary Screen */
        <div className="max-w-2xl mx-auto space-y-6">
          <Card className="border-border">
            <CardHeader className="text-center pb-2">
              <div className="inline-flex p-3 rounded-full bg-accent/10 text-accent mx-auto mb-2">
                <Award className="h-8 w-8" />
              </div>
              <CardTitle className="font-serif text-2xl">Recitation Session Complete!</CardTitle>
              <CardDescription className="text-xs">
                Performance evaluation from your timed Philippine law recitation drill.
              </CardDescription>
            </CardHeader>

            <CardContent className="space-y-6 pt-4">
              {/* Score Badges */}
              <div className="grid grid-cols-3 gap-3 text-center">
                <div className="p-4 rounded-lg bg-muted/20 border border-border">
                  <div className="text-xs font-mono text-muted-foreground uppercase">Accuracy</div>
                  <div className="text-2xl font-bold font-serif text-foreground mt-1">
                    {accuracyPercent}%
                  </div>
                  <div className="text-[10px] text-muted-foreground mt-0.5">
                    {passedCount} of {results.length} passed
                  </div>
                </div>

                <div className="p-4 rounded-lg bg-muted/20 border border-border">
                  <div className="text-xs font-mono text-muted-foreground uppercase">Passed</div>
                  <div className="text-2xl font-bold font-serif text-emerald-600 dark:text-emerald-400 mt-1">
                    {passedCount}
                  </div>
                  <div className="text-[10px] text-muted-foreground mt-0.5">Firm recall</div>
                </div>

                <div className="p-4 rounded-lg bg-muted/20 border border-border">
                  <div className="text-xs font-mono text-muted-foreground uppercase">Stumbled</div>
                  <div className="text-2xl font-bold font-serif text-red-600 dark:text-red-400 mt-1">
                    {results.length - passedCount}
                  </div>
                  <div className="text-[10px] text-muted-foreground mt-0.5">Needs practice</div>
                </div>
              </div>

              {/* Item by Item Summary */}
              <div className="space-y-2">
                <div className="text-xs font-mono text-muted-foreground uppercase font-semibold">
                  Recitation Breakdown:
                </div>
                <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                  {results.map((r, i) => (
                    <div
                      key={i}
                      className={`p-3 rounded-lg border text-xs flex items-center justify-between gap-3 ${
                        r.passed
                          ? 'border-emerald-500/20 bg-emerald-50/30 dark:bg-emerald-950/20'
                          : 'border-red-500/20 bg-red-50/30 dark:bg-red-950/20'
                      }`}
                    >
                      <div className="space-y-0.5 min-w-0 flex-1">
                        <div className="font-serif font-bold text-foreground truncate">
                          {r.prompt.title}
                        </div>
                        <div className="text-[11px] text-muted-foreground truncate">
                          {r.prompt.subtitle || r.prompt.category}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <span className="font-mono text-[10px] text-muted-foreground">
                          {r.timeSpent}s
                        </span>
                        {r.passed ? (
                          <Badge variant="outline" className="text-emerald-600 border-emerald-500/30">
                            Passed
                          </Badge>
                        ) : (
                          <Badge variant="destructive" className="text-[10px]">
                            Stumbled
                          </Badge>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </CardContent>

            <CardFooter className="pt-4 border-t border-border flex flex-col sm:flex-row gap-2 justify-between">
              <Button
                variant="outline"
                onClick={() => {
                  setInSession(false);
                  setSessionCompleted(false);
                }}
              >
                Back to Drill Setup
              </Button>

              <div className="flex items-center gap-2">
                {results.length - passedCount > 0 && (
                  <Button variant="secondary" onClick={handleRestartFailed}>
                    <RotateCcw className="h-3.5 w-3.5 mr-1.5" />
                    Retry Stumbled Items ({results.length - passedCount})
                  </Button>
                )}
                <Button onClick={handleStartDrill}>
                  <Play className="h-3.5 w-3.5 mr-1.5" /> Start New Drill
                </Button>
              </div>
            </CardFooter>
          </Card>
        </div>
      ) : (
        /* Active Timed Recitation Session */
        currentPrompt && (
          <div className="max-w-2xl mx-auto space-y-7">
            {/* Top Bar with Prompt Progress & Active Countdown */}
            <div className="flex items-center justify-between text-xs font-mono text-muted-foreground">
              <span className="font-bold tracking-wider">
                PROMPT {currentIndex + 1} OF {queue.length}
              </span>

              <div className="flex items-center gap-2">
                <Badge variant="outline" className="text-xs font-mono border-border/80">
                  {currentPrompt.type === 'codal' ? 'Codal Provision' : 'Case Digest'}
                </Badge>
                {currentPrompt.subjectName && (
                  <Badge variant="secondary" className="text-xs font-mono">
                    {currentPrompt.subjectName}
                  </Badge>
                )}
              </div>
            </div>

            <Progress
              value={((currentIndex + 1) / queue.length) * 100}
              className="h-2 rounded-full"
            />

            {/* Refined Countdown Timer Typography & Elevation */}
            <div className={`p-5 rounded-2xl border-2 transition-all duration-300 shadow-sm flex items-center justify-between gap-4 ${
              timeLeft <= 10
                ? 'border-red-500/80 bg-red-500/10 ring-2 ring-red-500/20'
                : timeLeft <= 20
                ? 'border-amber-500/70 bg-amber-500/10 ring-1 ring-amber-500/20'
                : 'border-border bg-card'
            }`}>
              <div className="flex items-center gap-4">
                {/* Timer Clock Badge with Refined Tabular Typography */}
                <div
                  className={`flex flex-col items-center justify-center min-w-[76px] h-[76px] rounded-xl font-mono tabular-nums tracking-tighter transition-all shadow-inner ${
                    timeLeft <= 10
                      ? 'bg-red-600 text-white animate-pulse shadow-red-900/40'
                      : timeLeft <= 20
                      ? 'bg-amber-500 text-white shadow-amber-900/30'
                      : 'bg-primary text-primary-foreground shadow-black/20'
                  }`}
                >
                  <span className="text-3xl font-extrabold leading-none">{timeLeft}</span>
                  <span className="text-[10px] font-sans font-semibold uppercase tracking-widest mt-1 opacity-90">
                    SECS
                  </span>
                </div>

                <div className="space-y-1">
                  <div className="text-base font-bold font-serif text-foreground flex items-center gap-1.5">
                    {timeLeft === 0 ? (
                      <span className="text-red-600 dark:text-red-400 flex items-center gap-1">
                        <AlertTriangle className="h-4 w-4" /> Time Expired!
                      </span>
                    ) : (
                      <>
                        <Clock className="h-4 w-4 text-accent" /> Recite Aloud Now
                      </>
                    )}
                  </div>
                  <div className="text-xs font-mono text-muted-foreground">
                    <span className="font-semibold text-foreground">{formatTime(timeLeft)}</span> remaining on timer
                  </div>
                </div>
              </div>

              {/* Timer Controls */}
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setIsTimerRunning(!isTimerRunning)}
                  className="h-9 px-3 text-xs font-mono font-medium border-border/80"
                >
                  {isTimerRunning ? (
                    <>
                      <Pause className="h-3.5 w-3.5 mr-1 text-amber-500" /> Pause
                    </>
                  ) : (
                    <>
                      <Play className="h-3.5 w-3.5 mr-1 text-emerald-500" /> Resume
                    </>
                  )}
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => {
                    setTimeLeft(timerDuration);
                    setIsTimerRunning(true);
                  }}
                  className="h-9 w-9 text-xs"
                  title="Reset Timer"
                >
                  <RotateCcw className="h-4 w-4" />
                </Button>
              </div>
            </div>

            {/* High-Contrast Recitation Prompt Card */}
            <div className="p-7 sm:p-9 rounded-2xl border-2 border-border/90 bg-card shadow-md space-y-5">
              <div className="flex items-center justify-between border-b border-border/70 pb-3">
                <span className="text-xs font-mono text-accent uppercase font-bold tracking-widest flex items-center gap-1.5">
                  <Flame className="h-3.5 w-3.5" /> CLASSROOM RECITATION CALL:
                </span>
                <span className="text-[11px] font-mono text-muted-foreground uppercase">
                  {currentPrompt.type}
                </span>
              </div>

              <h2 className="font-serif text-xl sm:text-2xl font-bold leading-relaxed text-foreground tracking-tight">
                {currentPrompt.promptQuestion}
              </h2>

              <div className="text-xs font-mono text-muted-foreground pt-1 flex items-center gap-2">
                <Badge variant="outline" className="text-[10px] font-mono">
                  Target Authority
                </Badge>
                <span className="truncate">{currentPrompt.subtitle}</span>
              </div>

              {/* Reveal Answer Box with High Contrast Parchment Styling */}
              {isAnswerRevealed && (
                <div className="mt-8 pt-6 border-t-2 border-border/80 space-y-3 animate-in fade-in-50 duration-200">
                  <div className="text-xs font-mono uppercase font-bold text-accent tracking-wider flex items-center gap-1.5">
                    <ShieldCheck className="h-4 w-4" /> TARGET VERBATIM TEXT / SUPREME COURT DOCTRINE:
                  </div>
                  <div className="p-5 rounded-xl bg-muted/40 dark:bg-muted/20 border-2 border-border/70 text-xs sm:text-sm whitespace-pre-wrap leading-relaxed font-sans text-foreground shadow-inner">
                    {currentPrompt.targetAnswer}
                  </div>
                </div>
              )}
            </div>

            {/* Answer Control & Evaluation with Refined Layout Spacing */}
            <div className="pt-2">
              {!isAnswerRevealed ? (
                <div className="flex justify-center">
                  <Button
                    onClick={() => {
                      setIsAnswerRevealed(true);
                      setIsTimerRunning(false);
                    }}
                    size="lg"
                    className="w-full sm:w-80 h-13 font-semibold text-sm shadow-md"
                  >
                    <Eye className="h-4 w-4 mr-2" />
                    Reveal Target Answer & Self-Score
                  </Button>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="text-center text-xs font-mono font-semibold text-muted-foreground uppercase tracking-wider">
                    Evaluate your oral recitation performance:
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <Button
                      variant="outline"
                      size="lg"
                      onClick={() => handleScorePrompt(false)}
                      className="min-h-14 border-2 border-red-300 dark:border-red-900/60 hover:bg-red-50/60 dark:hover:bg-red-950/40 text-red-600 dark:text-red-400 font-bold text-sm shadow-xs transition-all"
                    >
                      <XCircle className="h-5 w-5 mr-2 shrink-0" />
                      Stumbled / Needs Practice
                    </Button>

                    <Button
                      variant="default"
                      size="lg"
                      onClick={() => handleScorePrompt(true)}
                      className="min-h-14 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm shadow-md transition-all"
                    >
                      <CheckCircle2 className="h-5 w-5 mr-2 shrink-0" />
                      Recited Accurately & Passed
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )
      )}
    </div>
  );
}
