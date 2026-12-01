import {
  AlertCircle,
  BookOpen,
  Calendar,
  ExternalLink,
  FilePlus2,
  FileText,
  Globe,
  Loader2,
  Scale,
  Search,
  Tag,
} from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useAuth } from '@/contexts/AuthContext';
import { request } from '@/db/client';
import { safeHref } from '@/utils/safeUrl';

type Dataset = 'jurisprudence' | 'republic-acts' | 'constitutions';

const DATASETS: { value: Dataset; label: string; hint: string }[] = [
  { value: 'jurisprudence', label: 'Jurisprudence', hint: 'Supreme Court decisions and case law' },
  { value: 'republic-acts', label: 'Republic Acts', hint: 'Statutes and legislative enactments' },
  { value: 'constitutions', label: 'Constitutions', hint: 'Constitutional text and provisions' },
];

interface SearchResult {
  id?: string;
  url?: string;
  source_url?: string;
  preferred_source_url?: string;
  pdf_url?: string;
  detail?: Record<string, any> | null;
  [key: string]: unknown;
}

export default function KnowledgePage() {
  const { user } = useAuth();

  const [dataset, setDataset] = useState<Dataset>('jurisprudence');
  const [query, setQuery] = useState('');
  const [year, setYear] = useState('');
  const [limit, setLimit] = useState(5);
  const [results, setResults] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [meta, setMeta] = useState<any>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [hasSearched, setHasSearched] = useState(false);
  const [enriching, setEnriching] = useState(false);

  // Request-coordination refs.
  const searchIdRef = useRef(0);
  const searchAbortRef = useRef<AbortController | null>(null);
  const detailAbortRef = useRef<AbortController | null>(null);

  // Cancel in-flight requests on unmount.
  useEffect(() => {
    return () => {
      searchAbortRef.current?.abort();
      detailAbortRef.current?.abort();
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = query.trim();
    if (q.length < 2) {
      toast.error('Please enter at least 2 characters to search.');
      return;
    }
    if (!user) {
      toast.error('You must be signed in to search.');
      return;
    }

    // Coordinate with any in-flight requests: cancel the previous search and
    // detail enrichment so the newer query always wins.
    searchAbortRef.current?.abort();
    detailAbortRef.current?.abort();
    const searchCtrl = new AbortController();
    searchAbortRef.current = searchCtrl;
    const requestId = ++searchIdRef.current;

    // Optional client-side timeout so we never hang forever on a slow upstream.
    const timeoutId = window.setTimeout(() => searchCtrl.abort(), 15000);

    setLoading(true);
    setError(null);
    setNotice(null);
    setHasSearched(true);
    setEnriching(false);

    // Clear stale results immediately so old cards cannot masquerade as the
    // new query result if enrichment/refresh is slow.
    setResults([]);

    const params = new URLSearchParams({
      dataset,
      q,
      limit: String(limit),
    });
    if (year.trim()) params.set('year', year.trim());

    try {
      const { res, body } = await request(`/api/juris/search?${params.toString()}`, {
        signal: searchCtrl.signal,
      });
      if (requestId !== searchIdRef.current) return;
      const bodyJson = body;
      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          throw new Error('Your session is not authorized. Please sign in again to search.');
        }
        throw new Error(bodyJson?.error || bodyJson?.message || `Search failed (HTTP ${res.status})`);
      }
      const searchItems: SearchResult[] = Array.isArray(bodyJson?.items) ? bodyJson.items : [];

      // Render the search results immediately so the page never appears blank
      // while the (optional) detail enrichment is still in flight.
      setResults(searchItems.map((it) => ({ ...it, detail: null })));
      setMeta(bodyJson?.meta ?? null);
      setNotice(bodyJson?.notice || bodyJson?.note || null);

      // Enrich jurisprudence hits with the full Qdrant case payload in the
      // background. Skip when the search payload already has legal_issues.
      const needsEnrichment =
        dataset === 'jurisprudence' &&
        searchItems.length > 0 &&
        searchItems.some((it) => !(Array.isArray((it as any).legal_issues) || typeof (it as any).legal_issues === 'string'));

      if (needsEnrichment) {
        const detailCtrl = new AbortController();
        detailAbortRef.current = detailCtrl;
        const detailTimeout = window.setTimeout(() => detailCtrl.abort(), 15000);
        setEnriching(true);
        void (async () => {
          try {
            const ids = searchItems.map((it) => it.id).filter(Boolean) as string[];
           const { res: r, body: detailBody } = await request('/api/qdrant/juris-decisions/retrieve', {
             method: 'POST',
             headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
             body: JSON.stringify({ ids, with_payload: true }),
             signal: detailCtrl.signal,
           });
           if (requestId !== searchIdRef.current) return;
            if (!r.ok) return;
            const byId = new Map<string, any>();
            for (const row of detailBody?.result || []) {
              if (row && row.id) byId.set(row.id, row.payload || null);
            }
            setResults((prev) =>
              prev.map((it) => ({ ...it, detail: it.id ? (byId.get(it.id) ?? null) : (it.detail ?? null) }))
            );
          } catch {
            // keep the (already displayed) search-only results
          } finally {
            window.clearTimeout(detailTimeout);
            if (requestId === searchIdRef.current) setEnriching(false);
          }
        })();
      }
    } catch (err: any) {
      if (requestId !== searchIdRef.current) return;
      if (err?.name === 'AbortError') {
        setError('Search was cancelled or timed out. Please try again.');
      } else {
        setError(err?.message || 'Search failed.');
      }
      setResults([]);
      setMeta(null);
    } finally {
      window.clearTimeout(timeoutId);
      if (requestId === searchIdRef.current) setLoading(false);
    }
  };

  const resetSearch = () => {
    setQuery('');
    setYear('');
    setResults([]);
    setError(null);
    setMeta(null);
    setNotice(null);
    setHasSearched(false);
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border pb-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-serif font-bold tracking-tight text-foreground flex items-center gap-2">
            <Globe className="h-7 w-7 text-accent" />
            Legal Knowledge Search
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Search Philippine jurisprudence, Republic Acts, and constitutional provisions.
          </p>
        </div>
        {results.length > 0 && (
          <Button variant="outline" size="sm" onClick={resetSearch}>
            New Search
          </Button>
        )}
      </div>

      {/* Search form */}
      <Card className="border-border bg-card/80">
        <CardHeader className="pb-3">
          <CardTitle className="text-base font-serif flex items-center gap-2">
            <Search className="h-4 w-4 text-accent" />
            Compose your query
          </CardTitle>
          <CardDescription className="text-xs">
            Results are retrieved from the public juris.ph research index and are provided as research aids.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
              <div className="md:col-span-3 space-y-1.5">
                <Label htmlFor="dataset">Dataset</Label>
                <Select value={dataset} onValueChange={(v) => setDataset(v as Dataset)}>
                  <SelectTrigger id="dataset">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {DATASETS.map((d) => (
                      <SelectItem key={d.value} value={d.value}>
                        {d.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-[11px] text-muted-foreground">
                  {DATASETS.find((d) => d.value === dataset)?.hint}
                </p>
              </div>

              <div className="md:col-span-7 space-y-1.5">
                <Label htmlFor="query">Search query</Label>
                <Input
                  id="query"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="e.g. right to privacy, obligations and contracts, due process"
                  minLength={2}
                  maxLength={500}
                  required
                />
              </div>

              <div className="md:col-span-1 space-y-1.5">
                <Label htmlFor="year">Year</Label>
                <Input
                  id="year"
                  type="number"
                  value={year}
                  onChange={(e) => setYear(e.target.value)}
                  placeholder="YYYY"
                  min={1900}
                  max={2100}
                />
              </div>

              <div className="md:col-span-1 space-y-1.5">
                <Label htmlFor="limit">Limit</Label>
                <Input
                  id="limit"
                  type="number"
                  value={limit}
                  onChange={(e) => setLimit(Math.max(1, Math.min(10, Number(e.target.value) || 5)))}
                  min={1}
                  max={10}
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2">
              <Button type="submit" disabled={loading} className="min-w-[120px]">
                {loading ? (
                  <>
                    <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />
                    Searching...
                  </>
                ) : (
                  <>
                    <Search className="h-4 w-4 mr-1.5" />
                    Search
                  </>
                )}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Error */}
      {error && (
        <div className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive flex items-start gap-2">
          <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Notice */}
      {notice && (
        <div className="rounded-md border border-amber-500/30 bg-amber-500/5 p-3 text-xs text-amber-700 dark:text-amber-400">
          {notice}
        </div>
      )}

      {/* Results count */}
      {hasSearched && !loading && (
        <div className="flex items-center justify-between gap-2 text-xs font-mono text-muted-foreground px-1">
          <span>
            {results.length} result{results.length === 1 ? '' : 's'}
            {meta?.count != null ? ` (of ${meta.count})` : ''}
            {meta?.query ? ` for "${meta.query}"` : ''}
          </span>
          {enriching && (
            <span className="flex items-center gap-1.5 text-accent">
              <Loader2 className="h-3 w-3 animate-spin" />
              Loading case details...
            </span>
          )}
        </div>
      )}

      {/* Loading */}
      {loading && (
        <div className="grid grid-cols-1 gap-4">
          {[1, 2, 3].map((n) => (
            <Card key={n} className="animate-pulse h-32 bg-muted/30" />
          ))}
        </div>
      )}

      {/* Empty */}
      {hasSearched && !loading && !error && results.length === 0 && (
        <div className="p-8 text-center rounded-xl border border-dashed border-border/80 bg-card/40">
          <Scale className="h-10 w-10 text-accent/70 mx-auto mb-3" />
          <h3 className="font-serif text-lg font-bold text-foreground">No results found</h3>
          <p className="text-xs text-muted-foreground mt-1">
            Try broadening your query, removing the year filter, or switching datasets.
          </p>
        </div>
      )}

      {/* Results */}
      {!loading && results.length > 0 && (
        <div className="space-y-4">
          {results.map((item, idx) => (
            <ResultCard key={(item.id as string) || idx} item={item} dataset={dataset} />
          ))}
        </div>
      )}
    </div>
  );
}

function linkList(item: SearchResult) {
  const links: { label: string; url: string }[] = [];
  const add = (label: string, url?: unknown) => {
    if (typeof url === 'string' && url) links.push({ label, url });
  };
  add('Source', item.source_url);
  add('Juris page', item.url);
  add('Preferred source', item.preferred_source_url);
  add('PDF', item.pdf_url);
  // de-dupe
  const seen = new Set<string>();
  return links.filter((l) => {
    if (seen.has(l.url)) return false;
    seen.add(l.url);
    return true;
  });
}

function ResultCard({ item, dataset }: { item: SearchResult; dataset: Dataset }) {
  const detail = (item.detail as Record<string, any>) || null;
  const title =
    (typeof detail?.case_title === 'string' && detail.case_title) ||
    (typeof item.case_title === 'string' && item.case_title) ||
    (typeof item.title === 'string' && item.title) ||
    (typeof item.ra_number === 'string' && item.ra_number) ||
    'Untitled result';

  const citationNumber =
    (typeof detail?.case_number === 'string' && detail.case_number) ||
    (typeof item.case_number === 'string' && item.case_number) ||
    '';
  const ponente =
    (typeof detail?.ponente === 'string' && detail.ponente) ||
    (typeof item.ponente === 'string' && item.ponente) ||
    '';
  const decisionDate =
    (typeof detail?.decision_date_iso === 'string' && detail.decision_date_iso) ||
    (typeof detail?.decision_date_text === 'string' && detail.decision_date_text) ||
    (typeof item.decision_date === 'string' && item.decision_date) ||
    '';
  const division =
    (typeof detail?.division === 'string' && detail.division) ||
    (typeof item.division === 'string' && item.division) ||
    '';

  const navigate = useNavigate();

  const factsText: string =
    (typeof detail?.factual_background === 'string' && detail.factual_background) ||
    (typeof item.facts === 'string' && item.facts) ||
    '';

  const rawIssues =
    detail?.legal_issues ??
    detail?.legalIssues ??
    item.legal_issues ??
    item.legalIssues ??
    item.issues ??
    item.issue;
  const legalIssues: string[] = [];
  if (Array.isArray(rawIssues)) rawIssues.forEach((x) => legalIssues.push(String(x)));
  else if (typeof rawIssues === 'string' && rawIssues.trim()) {
    rawIssues
      .split(/\n|;/)
      .map((s) => s.trim())
      .filter(Boolean)
      .forEach((s) => legalIssues.push(s));
  }

  const rules: any[] = Array.isArray(detail?.legal_rules_cited)
    ? detail.legal_rules_cited
    : Array.isArray(item.legal_rules_cited)
    ? (item.legal_rules_cited as any[])
    : [];

  const dispositionText: string =
    (typeof detail?.final_disposition === 'string' && detail.final_disposition) ||
    (typeof item.disposition === 'string' && item.disposition) ||
    '';

  const handleAddAsCaseDigest = () => {
    const lines: string[] = [];
    lines.push(title);
    if (citationNumber) lines.push(citationNumber);
    if (factsText) lines.push(`Facts:\n${factsText}`);
    if (legalIssues.length) {
      lines.push(`Legal Issues:\n${legalIssues.map((x) => `- ${x}`).join('\n')}`);
    }
    const ruleLines = rules
      .slice(0, 20)
      .map((rule) => {
        if (typeof rule === 'string') return `- ${rule}`;
        const citation = rule?.citation || rule?.title || rule?.name;
        const desc = rule?.short_description || rule?.description;
        return `- ${citation ? String(citation) : 'Untitled rule'}${desc ? ` — ${String(desc)}` : ''}`;
      });
    if (ruleLines.length) {
      lines.push(`Legal Rules Cited (Law Titles):\n${ruleLines.join('\n')}`);
    }
    if (dispositionText) {
      lines.push(`Final Disposition:\n${dispositionText}`);
    }
    const parties = Array.isArray(detail?.parties) ? detail.parties : [];
    const petitioner =
      parties.find((p: any) => /petitioner/i.test(String(p?.role || '')))?.name || '';
    const respondent =
      parties.find((p: any) => /respondent/i.test(String(p?.role || '')))?.name || '';

    const mappedAuthorities = rules.slice(0, 20).map((rule, idx) => {
      if (typeof rule === 'string') {
        return {
          authority_title: rule,
          authority_type: 'jurisprudence',
          citation: rule,
          relevant_provision: '',
          notes: '',
          sort_order: idx + 1,
        };
      }
      const citation = rule?.citation || rule?.title || rule?.name || 'Legal rule cited';
      const desc = rule?.short_description || rule?.description || '';
      return {
        authority_title: String(citation),
        authority_type: 'jurisprudence',
        citation: String(citation),
        relevant_provision: String(desc),
        notes: '',
        sort_order: idx + 1,
      };
    });

    navigate('/digests/new', {
      state: {
        caseTitle: title,
        petitioner,
        respondent,
        grNumber: citationNumber,
        decisionDate,
        ponente,
        areaOfLaw: typeof detail?.case_type === 'string' ? detail.case_type : '',
        sourceUrl:
          typeof detail?.source_url === 'string'
            ? detail.source_url
            : typeof item.source_url === 'string'
            ? item.source_url
            : '',
        facts: factsText,
        disposition: dispositionText,
        legalIssues,
        authorities: mappedAuthorities,
        tags: Array.isArray(detail?.tags) ? detail.tags : Array.isArray(item.tags) ? item.tags : [],
      },
    });
  };

  const links = linkList(item);

  return (
    <Card className="border-border bg-card/80 hover:shadow-sm transition-shadow">
      <CardHeader className="pb-2">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="space-y-1 min-w-0">
            <CardTitle className="font-serif text-lg leading-snug break-words">{title}</CardTitle>
            <CardDescription className="text-xs flex flex-wrap items-center gap-x-2 gap-y-1">
              {dataset === 'jurisprudence' && (
                <>
                  {citationNumber && <span>{citationNumber}</span>}
                  {typeof (detail?.case_type ?? item.case_type) === 'string' && (
                    <span>&bull; {String(detail?.case_type ?? item.case_type)}</span>
                  )}
                  {division && <span>&bull; {division}</span>}
                  {(typeof detail?.year === 'number' || typeof item.year === 'number') && (
                    <span>&bull; {String(detail?.year ?? item.year)}</span>
                  )}
                  {decisionDate && (
                    <span className="flex items-center gap-1">
                      <Calendar className="h-3 w-3" />
                      {decisionDate}
                    </span>
                  )}
                </>
              )}
              {dataset === 'republic-acts' && (
                <>
                  {typeof item.ra_number === 'string' && <span>{item.ra_number}</span>}
                  {typeof item.year === 'number' && <span>&bull; {item.year}</span>}
                </>
              )}
              {dataset === 'constitutions' && (
                <>
                  {typeof item.constitution_year === 'number' && <span>{item.constitution_year} Constitution</span>}
                  {typeof item.article === 'string' && <span>&bull; Article {item.article}</span>}
                  {typeof item.article_title === 'string' && item.article_title !== item.title && (
                    <span>&bull; {item.article_title}</span>
                  )}
                  {item.section != null && <span>&bull; Section {String(item.section)}</span>}
                </>
              )}
            </CardDescription>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex flex-wrap gap-1.5">
              {Array.isArray(detail?.tags || item.tags) &&
                ((detail?.tags || item.tags) as unknown[]).slice(0, 6).map((t, i) => (
                  <Badge key={i} variant="outline" className="text-[10px] px-1.5 py-0">
                    {String(t)}
                  </Badge>
                ))}
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-8 w-8 text-muted-foreground hover:text-accent"
              onClick={handleAddAsCaseDigest}
              title="Add as Study Note"
            >
              <FilePlus2 className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-3 text-sm">
        {dataset === 'jurisprudence' && (
          <>
            {(ponente || decisionDate) && (
              <div className="text-xs text-muted-foreground">
                {ponente && (
                  <>
                    <span className="font-semibold text-foreground">Ponente:</span> {ponente}
                  </>
                )}
                {division && (
                  <span className="ml-2">
                    &bull; <span className="font-semibold text-foreground">Division:</span> {division}
                  </span>
                )}
                {decisionDate && (
                  <span className="ml-2">
                    &bull; <span className="font-semibold text-foreground">Decision date:</span> {decisionDate}
                  </span>
                )}
              </div>
            )}

            {(() => {
              const factsText: string =
                (typeof detail?.factual_background === 'string' && detail.factual_background) ||
                (typeof item.facts === 'string' && item.facts) ||
                '';

              const legalIssues: string[] = [];
              const rawIssues =
                detail?.legal_issues ??
                detail?.legalIssues ??
                item.legal_issues ??
                item.legalIssues ??
                item.issues ??
                item.issue;
              if (Array.isArray(rawIssues)) rawIssues.forEach((x) => legalIssues.push(String(x)));
              else if (typeof rawIssues === 'string' && rawIssues.trim()) {
                rawIssues
                  .split(/\n|;/)
                  .map((s) => s.trim())
                  .filter(Boolean)
                  .forEach((s) => legalIssues.push(s));
              }

              const rules: any[] = Array.isArray(detail?.legal_rules_cited)
                ? detail.legal_rules_cited
                : Array.isArray(item.legal_rules_cited)
                ? (item.legal_rules_cited as any[])
                : [];

              const dispositionText: string =
                (typeof detail?.final_disposition === 'string' && detail.final_disposition) ||
                (typeof item.disposition === 'string' && item.disposition) ||
                '';

              return (
                <>
                  {factsText && (
                    <div>
                      <div className="text-xs font-semibold text-foreground mb-1 flex items-center gap-1">
                        <FileText className="h-3.5 w-3.5 text-accent" /> 1. Facts
                      </div>
                      <p className="text-sm leading-relaxed text-foreground/90 whitespace-pre-line">{factsText}</p>
                    </div>
                  )}

                  {/* 3. Legal Issues */}
                  <div>
                    <div className="text-xs font-semibold text-foreground mb-1 flex items-center gap-1">
                      <Scale className="h-3.5 w-3.5 text-accent" /> 2. Legal Issues
                    </div>
                    {legalIssues.length > 0 ? (
                      <ul className="list-disc pl-5 space-y-0.5 text-sm text-foreground/90">
                        {legalIssues.slice(0, 12).map((issue, i) => (
                          <li key={i}>{issue}</li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-sm text-muted-foreground italic">No legal issues listed in this record.</p>
                    )}
                  </div>

                  {/* Legal Rules Cited (law titles) */}
                  {rules.length > 0 && (
                    <div>
                      <div className="text-xs font-semibold text-foreground mb-1 flex items-center gap-1">
                        <BookOpen className="h-3.5 w-3.5 text-accent" /> Legal Rules Cited (Law Titles)
                      </div>
                      <ul className="list-disc pl-5 space-y-0.5 text-sm text-foreground/90">
                        {rules.slice(0, 20).map((rule, i) => {
                          if (typeof rule === 'string') return <li key={i}>{rule}</li>;
                          const citation = rule?.citation || rule?.title || rule?.name;
                          const desc = rule?.short_description || rule?.description;
                          return (
                            <li key={i}>
                              {citation ? String(citation) : 'Untitled rule'}
                              {desc ? ` — ${String(desc)}` : ''}
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  )}

                  {/* 4. Final Disposition */}
                  {dispositionText && (
                    <div>
                      <div className="text-xs font-semibold text-foreground mb-1 flex items-center gap-1">
                        <Scale className="h-3.5 w-3.5 text-accent" /> 3. Final Disposition
                      </div>
                      <p className="text-sm leading-relaxed text-foreground/90">{dispositionText}</p>
                    </div>
                  )}
                </>
              );
            })()}
          </>
        )}

        {dataset === 'republic-acts' && (
          <>
            {typeof item.summary === 'string' && (
              <p className="text-sm leading-relaxed text-foreground/90">{item.summary}</p>
            )}
            {typeof item.text === 'string' && !item.summary && (
              <p className="text-sm leading-relaxed text-foreground/90">{item.text}</p>
            )}
          </>
        )}

        {dataset === 'constitutions' && (
          <>
            {typeof item.text === 'string' && item.text.trim().length > 0 && item.text !== item.title && (
              <p className="text-sm leading-relaxed text-foreground/90 whitespace-pre-line">{item.text}</p>
            )}
            {typeof item.category === 'string' && (
              <div className="text-xs text-muted-foreground">
                <Tag className="h-3 w-3 inline mr-1" />
                {item.category}
              </div>
            )}
          </>
        )}

        {/* Fallback for unknown fields rendering a short summary if present */}
        {typeof item.summary === 'string' && dataset !== 'republic-acts' && (
          <p className="text-sm leading-relaxed text-foreground/90">{item.summary}</p>
        )}

        {links.filter((l) => safeHref(l.url)).length > 0 && (
          <div className="pt-2 border-t border-border/60 flex flex-wrap gap-2">
            {links.filter((l) => safeHref(l.url)).map((l) => (
              <a key={l.url} href={safeHref(l.url)} target="_blank" rel="noopener noreferrer">
                <Button variant="outline" size="sm" className="h-8 text-xs">
                  <ExternalLink className="h-3.5 w-3.5 mr-1.5" />
                  {l.label}
                </Button>
              </a>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}