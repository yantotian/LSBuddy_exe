import React from 'react';
import { Button } from '@/components/ui/button';
import { Plus } from 'lucide-react';

interface EmptyStateProps {
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
  iconType?: 'scales' | 'books' | 'notes' | 'tasks' | 'calendar' | 'cards' | 'citations' | 'library';
  className?: string;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  title,
  description,
  actionLabel,
  onAction,
  iconType = 'scales',
  className = '',
}) => {
  const renderIllustration = () => {
    switch (iconType) {
      case 'books':
        return (
          <svg
            className="w-24 h-24 text-accent/80 mx-auto"
            viewBox="0 0 100 100"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            {/* Book Stack */}
            <rect x="25" y="65" width="50" height="12" rx="2" fill="currentColor" fillOpacity="0.08" />
            <path d="M25 65h50M25 77h50M70 65v12" />
            <rect x="20" y="48" width="60" height="12" rx="2" fill="currentColor" fillOpacity="0.12" />
            <path d="M20 48h60M20 60h60M75 48v12" />
            <rect x="28" y="31" width="44" height="12" rx="2" fill="currentColor" fillOpacity="0.16" />
            <path d="M28 31h44M28 43h44M68 31v12" />
            {/* Ribbon bookmark */}
            <path d="M40 31v18l5-4 5 4V31" fill="currentColor" fillOpacity="0.3" />
          </svg>
        );
      case 'cards':
        return (
          <svg
            className="w-24 h-24 text-accent/80 mx-auto"
            viewBox="0 0 100 100"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            {/* Flashcard back */}
            <rect x="28" y="20" width="52" height="40" rx="4" fill="currentColor" fillOpacity="0.06" transform="rotate(8 54 40)" />
            {/* Flashcard front */}
            <rect x="22" y="30" width="56" height="44" rx="4" fill="currentColor" fillOpacity="0.12" />
            <path d="M30 42h40M30 50h26M30 58h34" strokeWidth="2.5" />
            {/* Brain/Star bulb */}
            <circle cx="62" cy="55" r="4" fill="currentColor" fillOpacity="0.3" />
          </svg>
        );
      case 'notes':
        return (
          <svg
            className="w-24 h-24 text-accent/80 mx-auto"
            viewBox="0 0 100 100"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            {/* Legal Pad with folded corner */}
            <path d="M30 18h32l16 16v48a4 4 0 0 1-4 4H30a4 4 0 0 1-4-4V22a4 4 0 0 1 4-4z" fill="currentColor" fillOpacity="0.08" />
            <path d="M62 18v16h16" />
            {/* Text lines */}
            <line x1="36" y1="42" x2="64" y2="42" />
            <line x1="36" y1="52" x2="60" y2="52" />
            <line x1="36" y1="62" x2="52" y2="62" />
            {/* Pen */}
            <path d="M68 62l8-8 4 4-8 8-5 1 1-5z" fill="currentColor" fillOpacity="0.3" />
          </svg>
        );
      case 'tasks':
        return (
          <svg
            className="w-24 h-24 text-accent/80 mx-auto"
            viewBox="0 0 100 100"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <rect x="26" y="22" width="48" height="58" rx="4" fill="currentColor" fillOpacity="0.08" />
            <rect x="38" y="16" width="24" height="10" rx="2" fill="currentColor" fillOpacity="0.2" />
            <circle cx="36" cy="38" r="4" fill="currentColor" fillOpacity="0.25" />
            <line x1="46" y1="38" x2="64" y2="38" />
            <circle cx="36" cy="50" r="4" fill="currentColor" fillOpacity="0.25" />
            <line x1="46" y1="50" x2="64" y2="50" />
            <path d="M33 62l3 3 6-6" strokeWidth="2.5" />
            <line x1="46" y1="62" x2="64" y2="62" />
          </svg>
        );
      case 'calendar':
        return (
          <svg
            className="w-24 h-24 text-accent/80 mx-auto"
            viewBox="0 0 100 100"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <rect x="22" y="26" width="56" height="52" rx="4" fill="currentColor" fillOpacity="0.08" />
            <line x1="22" y1="40" x2="78" y2="40" strokeWidth="2.5" />
            <line x1="36" y1="20" x2="36" y2="28" strokeWidth="3" />
            <line x1="64" y1="20" x2="64" y2="28" strokeWidth="3" />
            <circle cx="36" cy="52" r="3" fill="currentColor" fillOpacity="0.2" />
            <circle cx="50" cy="52" r="3" fill="currentColor" fillOpacity="0.2" />
            <circle cx="64" cy="52" r="3" fill="currentColor" fillOpacity="0.4" />
            <circle cx="36" cy="64" r="3" fill="currentColor" fillOpacity="0.2" />
            <circle cx="50" cy="64" r="3" fill="currentColor" fillOpacity="0.4" />
          </svg>
        );
      case 'library':
        return (
          <svg
            className="w-24 h-24 text-accent/80 mx-auto"
            viewBox="0 0 100 100"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            {/* Columns & Pediment */}
            <polygon points="50,18 20,32 80,32" fill="currentColor" fillOpacity="0.12" />
            <line x1="18" y1="32" x2="82" y2="32" strokeWidth="3" />
            <line x1="28" y1="36" x2="28" y2="68" strokeWidth="3" />
            <line x1="42" y1="36" x2="42" y2="68" strokeWidth="3" />
            <line x1="58" y1="36" x2="58" y2="68" strokeWidth="3" />
            <line x1="72" y1="36" x2="72" y2="68" strokeWidth="3" />
            <line x1="16" y1="70" x2="84" y2="70" strokeWidth="3" />
            <line x1="12" y1="76" x2="88" y2="76" strokeWidth="3" />
          </svg>
        );
      case 'citations':
        return (
          <svg
            className="w-24 h-24 text-accent/80 mx-auto"
            viewBox="0 0 100 100"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M34 24h32v56l-16-10-16 10V24z" fill="currentColor" fillOpacity="0.12" />
            <line x1="42" y1="36" x2="58" y2="36" strokeWidth="2" />
            <line x1="42" y1="46" x2="58" y2="46" strokeWidth="2" />
          </svg>
        );
      case 'scales':
      default:
        return (
          <svg
            className="w-24 h-24 text-accent/80 mx-auto"
            viewBox="0 0 100 100"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            {/* Scales of Justice */}
            <line x1="50" y1="16" x2="50" y2="78" strokeWidth="3" />
            <line x1="30" y1="84" x2="70" y2="84" strokeWidth="4" />
            <line x1="20" y1="28" x2="80" y2="28" strokeWidth="3" />
            <circle cx="50" cy="18" r="4" fill="currentColor" fillOpacity="0.2" />
            {/* Left Pan */}
            <path d="M22 28L14 50h20L26 28" />
            <path d="M12 50c0 6 6 10 12 10s12-4 12-10H12z" fill="currentColor" fillOpacity="0.12" />
            {/* Right Pan */}
            <path d="M74 28L66 50h20L78 28" />
            <path d="M64 50c0 6 6 10 12 10s12-4 12-10H64z" fill="currentColor" fillOpacity="0.12" />
          </svg>
        );
    }
  };

  return (
    <div className={`p-8 sm:p-12 text-center rounded-xl border border-dashed border-border/80 bg-card/40 ${className}`}>
      <div className="mb-4">
        {renderIllustration()}
      </div>
      <h3 className="font-serif text-xl font-bold tracking-tight text-foreground mb-1">
        {title}
      </h3>
      <p className="text-xs sm:text-sm text-muted-foreground max-w-md mx-auto mb-6 leading-relaxed">
        {description}
      </p>
      {actionLabel && onAction && (
        <Button onClick={onAction} className="bg-primary text-primary-foreground hover:bg-primary/90 text-xs px-4 h-9">
          <Plus className="h-4 w-4 mr-1.5" />
          {actionLabel}
        </Button>
      )}
    </div>
  );
};
