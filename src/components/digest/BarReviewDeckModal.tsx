import { useState } from 'react';
import {
  downloadBarReviewDeckHtml,
  buildBarReviewDeckMarkdown,
  type FullCaseDigestForDeck,
} from '@/utils/barReviewDeck';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { toast } from 'sonner';
import {
  Presentation,
  Copy,
  Download,
  ChevronLeft,
  ChevronRight,
  Info,
  Check,
} from 'lucide-react';

interface BarReviewDeckModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  digest: FullCaseDigestForDeck | null;
  subjectName?: string;
}

export function BarReviewDeckModal({
  open,
  onOpenChange,
  digest,
  subjectName,
}: BarReviewDeckModalProps) {
  const [copied, setCopied] = useState(false);
  const [activeSlideIndex, setActiveSlideIndex] = useState(0);

  if (!digest) return null;

  const rawMarkdown = buildBarReviewDeckMarkdown(digest, subjectName);
  const slideSections = rawMarkdown
    .split('\n\n---\n\n')
    .map((s) => s.replace(/^Theme: [^\n]+\n/, '').trim());

  const handleDownloadDeck = () => {
    const fileName = downloadBarReviewDeckHtml(digest, subjectName);
    toast.success(`Deck downloaded as ${fileName}. Open it in any browser or print to PDF.`);
  };

  const handleCopyMarkdown = async () => {
    try {
      await navigator.clipboard.writeText(rawMarkdown);
      setCopied(true);
      toast.success('Bar review presentation outline copied to clipboard');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error('Unable to copy to clipboard');
    }
  };

  const handleDownloadMarkdown = () => {
    const blob = new Blob([rawMarkdown], { type: 'text/markdown;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Bar_Review_Deck_${digest.case_title.replace(/[^a-zA-Z0-9]/g, '_')}.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    toast.success('Presentation outline downloaded');
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[calc(100%-2rem)] md:max-w-3xl max-h-[92vh] overflow-y-auto">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <Presentation className="h-5 w-5 text-accent" />
            <DialogTitle className="font-serif text-xl sm:text-2xl">
              Bar Review Presentation Deck Generator
            </DialogTitle>
          </div>
          <DialogDescription className="text-xs">
            Generate a 6-slide Bar Review lecture and recitation presentation deck from {digest.case_title}.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          {/* Metadata chips */}
          <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
            <Badge variant="outline">{digest.gr_number || 'Philippine SC'}</Badge>
            {subjectName && <Badge variant="secondary">{subjectName}</Badge>}
            {digest.area_of_law && <Badge variant="outline">{digest.area_of_law}</Badge>}
            <Badge variant="outline" className="text-accent border-accent/30">
              6 Slides Structured Deck
            </Badge>
          </div>

          {/* Interactive Slide Preview Box */}
          <div className="rounded-xl border border-border bg-card shadow-sm p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between text-xs font-mono text-muted-foreground border-b border-border/50 pb-2">
              <span className="font-semibold text-accent">
                SLIDE {activeSlideIndex + 1} OF {slideSections.length}
              </span>
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-6 w-6"
                  disabled={activeSlideIndex === 0}
                  onClick={() => setActiveSlideIndex((prev) => Math.max(0, prev - 1))}
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-6 w-6"
                  disabled={activeSlideIndex === slideSections.length - 1}
                  onClick={() =>
                    setActiveSlideIndex((prev) => Math.min(slideSections.length - 1, prev + 1))
                  }
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>

            {/* Slide Body */}
            <div className="min-h-[160px] flex flex-col justify-center px-4 py-3 bg-muted/20 rounded-lg border border-border/40">
              <pre className="font-sans text-xs sm:text-sm whitespace-pre-wrap leading-relaxed text-foreground">
                {slideSections[activeSlideIndex]}
              </pre>
            </div>

            <div className="flex items-center justify-between text-[11px] text-muted-foreground font-mono pt-1">
              <span>Standard 16:9 Presentation Format</span>
              <span>Theme: Corporate Law Blue</span>
            </div>
          </div>

          {/* Local export note */}
          <div className="p-3.5 rounded-lg border border-border/70 bg-muted/15 flex items-start gap-2.5 text-xs text-muted-foreground">
            <Info className="h-4 w-4 text-accent shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p>
                <strong>Local export:</strong> The deck downloads as a self-contained HTML file.
                Open it in any browser to present full-screen or print it to PDF.
              </p>
              <p>
                You can also download the Markdown outline or copy the slide text into any
                presentation software.
              </p>
            </div>
          </div>
        </div>

        <DialogFooter className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-border">
          <div className="flex items-center gap-2 w-full sm:w-auto mr-auto">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleCopyMarkdown}
              className="text-xs"
            >
              {copied ? <Check className="h-3.5 w-3.5 mr-1 text-emerald-600" /> : <Copy className="h-3.5 w-3.5 mr-1" />}
              {copied ? 'Copied' : 'Copy Slides'}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleDownloadMarkdown}
              className="text-xs"
            >
              <Download className="h-3.5 w-3.5 mr-1" />
              Download .md
            </Button>
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto">
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Close
            </Button>
            <Button
              type="button"
              onClick={handleDownloadDeck}
              className="w-full sm:w-auto"
            >
              <Presentation className="h-4 w-4 mr-1.5" />
              Download Deck
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
