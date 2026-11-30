import { Bookmark, BookOpen, CheckSquare, FileText, Scale } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/db/client';

interface GlobalSearchDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function GlobalSearchDialog({ open, onOpenChange }: GlobalSearchDialogProps) {
  const { user, isAdmin } = useAuth();
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<{
    digests: any[];
    subjects: any[];
    notes: any[];
    tasks: any[];
    citations: any[];
  }>({
    digests: [],
    subjects: [],
    notes: [],
    tasks: [],
    citations: [],
  });
  const [loading, setLoading] = useState(false);

  const trimmed = query.trim();
  const ready = trimmed.length >= 3;

  useEffect(() => {
    if (!open || !user || !ready) {
      setResults({ digests: [], subjects: [], notes: [], tasks: [], citations: [] });
      setLoading(false);
      return;
    }

    const timer = setTimeout(async () => {
      setLoading(true);
      const searchTerm = `%${trimmed}%`;

      try {
        // Super admins search across every account; students see their own records only.
        const owner = (builder: any) => (isAdmin ? builder : builder.eq('user_id', user!.id));

        const [
          { data: digests },
          { data: subjects },
          { data: notes },
          { data: tasks },
          { data: citations },
        ] = await Promise.all([
          owner(
            supabase
              .from('case_digests')
              .select('id, case_title, gr_number, doctrine, user_id')
          )
            .or(`case_title.ilike.${searchTerm},gr_number.ilike.${searchTerm},doctrine.ilike.${searchTerm}`)
            .limit(5),
          owner(
            supabase
              .from('subjects')
              .select('id, subject_name, course_code, user_id')
          )
            .or(`subject_name.ilike.${searchTerm},course_code.ilike.${searchTerm}`)
            .limit(5),
          owner(
            supabase
              .from('study_notes')
              .select('id, title, content, user_id')
          )
            .or(`title.ilike.${searchTerm},content.ilike.${searchTerm}`)
            .limit(5),
          owner(
            supabase
              .from('study_tasks')
              .select('id, title, priority, status, user_id')
          )
            .ilike('title', searchTerm)
            .limit(5),
          owner(
            supabase
              .from('legal_citations')
              .select('id, authority_title, provision, citation, user_id')
          )
            .or(`authority_title.ilike.${searchTerm},provision.ilike.${searchTerm},citation.ilike.${searchTerm}`)
            .limit(5),
        ]);

        setResults({
          digests: digests || [],
          subjects: subjects || [],
          notes: notes || [],
          tasks: tasks || [],
          citations: citations || [],
        });
      } catch (err) {
        console.error('Search query error:', err);
      } finally {
        setLoading(false);
      }
    }, 250);

    return () => clearTimeout(timer);
  }, [trimmed, ready, open, user, isAdmin]);

  const handleSelect = (path: string) => {
    onOpenChange(false);
    navigate(path);
  };

  const hasAnyResults =
    results.digests.length > 0 ||
    results.subjects.length > 0 ||
    results.notes.length > 0 ||
    results.tasks.length > 0 ||
    results.citations.length > 0;

  return (
    <CommandDialog open={open} onOpenChange={onOpenChange}>
      <CommandInput
        placeholder="Search case digests, G.R. numbers, doctrines, subjects, notes..."
        value={query}
        onValueChange={setQuery}
      />
      <CommandList>
        {loading && <div className="p-4 text-center text-xs text-muted-foreground">Searching law records...</div>}
        {!loading && open && !ready && (
          <div className="p-4 text-center text-xs text-muted-foreground">
            Type at least 3 characters to search.
          </div>
        )}
        {!loading && ready && query && !hasAnyResults && (
          <CommandEmpty>No matching Philippine jurisprudence, subjects, or notes found.</CommandEmpty>
        )}

        {results.digests.length > 0 && (
          <CommandGroup heading="Case Digests">
            {results.digests.map((item) => (
              <CommandItem
                key={item.id}
                onSelect={() => handleSelect(`/digests/${item.id}`)}
                className="flex items-center gap-2 cursor-pointer"
              >
                <Scale className="h-4 w-4 text-accent shrink-0" />
                <div className="flex-1 min-w-0">
                  <div className="font-serif font-medium truncate">{item.case_title}</div>
                  <div className="text-[11px] text-muted-foreground truncate">
                    {item.gr_number || 'No G.R. number'} {item.doctrine ? `• ${item.doctrine}` : ''}
                  </div>
                </div>
              </CommandItem>
            ))}
          </CommandGroup>
        )}

        {results.subjects.length > 0 && (
          <CommandGroup heading="Subjects">
            {results.subjects.map((item) => (
              <CommandItem
                key={item.id}
                onSelect={() => handleSelect(`/subjects/${item.id}`)}
                className="flex items-center gap-2 cursor-pointer"
              >
                <BookOpen className="h-4 w-4 text-accent shrink-0" />
                <div className="flex-1 min-w-0">
                  <div className="font-medium truncate">{item.subject_name}</div>
                  {item.course_code && (
                    <div className="text-[11px] text-muted-foreground">{item.course_code}</div>
                  )}
                </div>
              </CommandItem>
            ))}
          </CommandGroup>
        )}

        {results.notes.length > 0 && (
          <CommandGroup heading="Study Notes">
            {results.notes.map((item) => (
              <CommandItem
                key={item.id}
                onSelect={() => handleSelect(`/notes?id=${item.id}`)}
                className="flex items-center gap-2 cursor-pointer"
              >
                <FileText className="h-4 w-4 text-accent shrink-0" />
                <div className="flex-1 min-w-0">
                  <div className="font-medium truncate">{item.title}</div>
                  <div className="text-[11px] text-muted-foreground truncate">{item.content}</div>
                </div>
              </CommandItem>
            ))}
          </CommandGroup>
        )}

        {results.tasks.length > 0 && (
          <CommandGroup heading="Study Tasks">
            {results.tasks.map((item) => (
              <CommandItem
                key={item.id}
                onSelect={() => handleSelect('/tasks')}
                className="flex items-center gap-2 cursor-pointer"
              >
                <CheckSquare className="h-4 w-4 text-accent shrink-0" />
                <div className="flex-1 min-w-0">
                  <div className="font-medium truncate">{item.title}</div>
                  <div className="text-[11px] text-muted-foreground capitalize">Status: {item.status}</div>
                </div>
              </CommandItem>
            ))}
          </CommandGroup>
        )}

        {results.citations.length > 0 && (
          <CommandGroup heading="Legal Citations">
            {results.citations.map((item) => (
              <CommandItem
                key={item.id}
                onSelect={() => handleSelect('/citations')}
                className="flex items-center gap-2 cursor-pointer"
              >
                <Bookmark className="h-4 w-4 text-accent shrink-0" />
                <div className="flex-1 min-w-0">
                  <div className="font-medium truncate">{item.authority_title}</div>
                  <div className="text-[11px] text-muted-foreground truncate">
                    {item.provision || item.citation}
                  </div>
                </div>
              </CommandItem>
            ))}
          </CommandGroup>
        )}
      </CommandList>
    </CommandDialog>
  );
}
