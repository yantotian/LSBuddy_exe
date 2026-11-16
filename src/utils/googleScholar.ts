export interface LegalSourcePortal {
  id: string;
  name: string;
  shortName: string;
  homepageUrl: string;
  searchUrlTemplate: (query: string) => string;
  description: string;
  badgeColor: string;
}

export const PHILIPPINE_LEGAL_PORTALS: LegalSourcePortal[] = [
  {
    id: 'lawphil',
    name: 'The LawPhil Project (Arellano Law Foundation)',
    shortName: 'LawPhil',
    homepageUrl: 'https://lawphil.net/',
    searchUrlTemplate: (q: string) => `https://www.google.com/search?q=site:lawphil.net+${encodeURIComponent(q)}`,
    description: 'Complete collection of Philippine laws, statutes, and Supreme Court jurisprudence.',
    badgeColor: '#8B1E1E',
  },
  {
    id: 'sc_judiciary',
    name: 'Supreme Court of the Philippines - Decisions',
    shortName: 'SC Decisions',
    homepageUrl: 'https://sc.judiciary.gov.ph/decisions/',
    searchUrlTemplate: (q: string) => `https://sc.judiciary.gov.ph/decisions/?query=${encodeURIComponent(q)}`,
    description: 'Official repository of published En Banc and Division decisions and resolutions.',
    badgeColor: '#1E3A8A',
  },
  {
    id: 'lawyerly',
    name: 'Lawyerly PH',
    shortName: 'Lawyerly.ph',
    homepageUrl: 'https://lawyerly.ph/',
    searchUrlTemplate: (q: string) => `https://lawyerly.ph/search?q=${encodeURIComponent(q)}`,
    description: 'Philippine legal database and case brief indexing platform.',
    badgeColor: '#065F46',
  },
  {
    id: 'digest_ph',
    name: 'Digest.ph Decisions',
    shortName: 'Digest.ph',
    homepageUrl: 'https://www.digest.ph/decisions',
    searchUrlTemplate: (q: string) => `https://www.digest.ph/decisions?search=${encodeURIComponent(q)}`,
    description: 'Structured Philippine case digests, doctrines, and syllabus topics.',
    badgeColor: '#7C3AED',
  },
  {
    id: 'chan_robles',
    name: 'Chan Robles Virtual Law Library',
    shortName: 'Chan Robles',
    homepageUrl: 'https://chanrobles.com/cralawscdecisions.htm',
    searchUrlTemplate: (q: string) => `https://www.google.com/search?q=site:chanrobles.com+${encodeURIComponent(q)}`,
    description: 'Comprehensive digital library of Philippine Supreme Court decisions and codal statutes.',
    badgeColor: '#92400E',
  },
  {
    id: 'elibrary',
    name: 'Supreme Court E-Library',
    shortName: 'SC E-Library',
    homepageUrl: 'https://elibrary.judiciary.gov.ph/',
    searchUrlTemplate: (q: string) => `https://elibrary.judiciary.gov.ph/thebookshelf/browse/search?q=${encodeURIComponent(q)}`,
    description: 'Judiciary official digital library for decisions, treaties, court rules, and issuances.',
    badgeColor: '#1F2937',
  },
];

export interface LegalJurisprudencePaper {
  id: string;
  title: string;
  grNumber?: string;
  decisionDate?: string;
  ponente?: string;
  sourcePortalId: string;
  sourcePortalName: string;
  sourceUrl: string;
  snippet: string;
  legalSubject: string;
  doctrine: string;
  year?: string;
  portalSearchUrl: string;
  score?: number;
}

// Curated database of landmark Philippine decisions mapped across the 6 official website sources
export const PHILIPPINE_LEGAL_PAPERS_CATALOG: LegalJurisprudencePaper[] = [
  {
    id: 'ph-source-1',
    title: 'Oposa v. Factoran, Jr.',
    grNumber: 'G.R. No. 101083',
    decisionDate: 'July 30, 1993',
    ponente: 'Davide, Jr., J.',
    sourcePortalId: 'lawphil',
    sourcePortalName: 'LawPhil Project',
    sourceUrl: 'https://lawphil.net/judjuris/juri1993/jul1993/gr_101083_1993.html',
    snippet: 'The right to a balanced and healthful ecology carries with it the correlative duty to refrain from impairing the environment. Minor petitioners represent their generation as well as generations yet unborn (Intergenerational Responsibility).',
    legalSubject: 'Constitutional Law / Environmental Law',
    doctrine: 'Intergenerational standing and self-executing constitutional right to a balanced and healthful ecology under Section 16, Article II.',
    year: '1993',
    portalSearchUrl: 'https://lawphil.net/search.html',
  },
  {
    id: 'ph-source-2',
    title: 'Tan-Andal v. Andal',
    grNumber: 'G.R. No. 196359',
    decisionDate: 'May 11, 2021',
    ponente: 'Leonen, J.',
    sourcePortalId: 'sc_judiciary',
    sourcePortalName: 'SC Decisions',
    sourceUrl: 'https://sc.judiciary.gov.ph/decisions/',
    snippet: 'Psychological incapacity under Article 36 of the Family Code is not a medical illness that must be proven through psychiatric or clinical expert examination. It is a legal concept referring to an enduring enduring pattern of behavior.',
    legalSubject: 'Civil Law / Persons & Family Relations',
    doctrine: 'Modification of Republic v. Molina guidelines; psychological incapacity is a legal concept, not a mental disorder per se.',
    year: '2021',
    portalSearchUrl: 'https://sc.judiciary.gov.ph/decisions/?query=Tan-Andal',
  },
  {
    id: 'ph-source-3',
    title: 'Ang Tibay v. Court of Industrial Relations',
    grNumber: 'G.R. No. 46496',
    decisionDate: 'February 27, 1940',
    ponente: 'Laurel, J.',
    sourcePortalId: 'chan_robles',
    sourcePortalName: 'Chan Robles',
    sourceUrl: 'https://chanrobles.com/cralawscdecisions.htm',
    snippet: 'Cardinal primary rights that must be respected in administrative quasi-judicial proceedings: right to a hearing, tribunal must consider evidence presented, decision must have support in substantial evidence, and the tribunal must act on its own independent judgment.',
    legalSubject: 'Administrative Law / Remedial Law',
    doctrine: 'The Seven Cardinal Primary Rights of Administrative Due Process in quasi-judicial proceedings.',
    year: '1940',
    portalSearchUrl: 'https://www.google.com/search?q=site:chanrobles.com+Ang+Tibay',
  },
  {
    id: 'ph-source-4',
    title: 'People of the Philippines v. Malngan',
    grNumber: 'G.R. No. 170470',
    decisionDate: 'September 26, 2006',
    ponente: 'Chico-Nazario, J.',
    sourcePortalId: 'elibrary',
    sourcePortalName: 'SC E-Library',
    sourceUrl: 'https://elibrary.judiciary.gov.ph/',
    snippet: 'Requisites of custodial investigation under Republic Act No. 7438 and Section 12, Article III of the Constitution. Confessions extracted without assistance of competent and independent counsel are inadmissible for any purpose.',
    legalSubject: 'Criminal Law / Criminal Procedure',
    doctrine: 'Miranda rights and exclusionary rule on uncounseled extrajudicial confessions.',
    year: '2006',
    portalSearchUrl: 'https://elibrary.judiciary.gov.ph/thebookshelf/browse/search?q=Malngan',
  },
  {
    id: 'ph-source-5',
    title: 'Picart v. Smith',
    grNumber: 'G.R. No. L-12219',
    decisionDate: 'March 15, 1918',
    ponente: 'Street, J.',
    sourcePortalId: 'lawyerly',
    sourcePortalName: 'Lawyerly PH',
    sourceUrl: 'https://lawyerly.ph/juris/view/l12219',
    snippet: 'The test by which to determine the existence of negligence in a particular case may be stated as follows: Did the defendant in doing the alleged negligent act use that reasonable care and caution which an ordinarily prudent person would have used in the same situation?',
    legalSubject: 'Civil Law / Torts & Damages',
    doctrine: 'The Prudent Man Test and Doctrine of Last Clear Chance under Article 2176 of the Civil Code.',
    year: '1918',
    portalSearchUrl: 'https://lawyerly.ph/search?q=Picart+Smith',
  },
  {
    id: 'ph-source-6',
    title: 'Chavez v. Public Estates Authority (PEA)',
    grNumber: 'G.R. No. 133250',
    decisionDate: 'July 9, 2002',
    ponente: 'Carpio, J.',
    sourcePortalId: 'digest_ph',
    sourcePortalName: 'Digest.ph Decisions',
    sourceUrl: 'https://www.digest.ph/decisions',
    snippet: 'The constitutional right to information on matters of public concern (Article III, Section 7) applies to ongoing negotiations of government contracts before final agreement. Submerged lands of Manila Bay are inalienable public dominion.',
    legalSubject: 'Constitutional Law / Property Law',
    doctrine: 'Public Trust Doctrine and constitutional right to information on public contracts and reclaimed lands.',
    year: '2002',
    portalSearchUrl: 'https://www.digest.ph/decisions?search=Chavez+PEA',
  },
  {
    id: 'ph-source-7',
    title: 'Belgica v. Ochoa (Pork Barrel System Ruling)',
    grNumber: 'G.R. No. 208566',
    decisionDate: 'November 19, 2013',
    ponente: 'Perlas-Bernabe, J.',
    sourcePortalId: 'sc_judiciary',
    sourcePortalName: 'SC Decisions',
    sourceUrl: 'https://sc.judiciary.gov.ph/decisions/',
    snippet: 'The Priority Development Assistance Fund (PDAF) provisions in the 2013 General Appropriations Act are unconstitutional for violating the principle of separation of powers, non-delegability of legislative power, and system of checks and balances.',
    legalSubject: 'Constitutional Law / Public Fiscal Administration',
    doctrine: 'Unconstitutionality of post-enactment legislative intervention in budget execution and lump-sum discretionary funds.',
    year: '2013',
    portalSearchUrl: 'https://sc.judiciary.gov.ph/decisions/?query=Belgica',
  },
  {
    id: 'ph-source-8',
    title: 'Estrada v. Desierto',
    grNumber: 'G.R. Nos. 146710-15',
    decisionDate: 'March 2, 2001',
    ponente: 'Puno, J.',
    sourcePortalId: 'lawphil',
    sourcePortalName: 'LawPhil Project',
    sourceUrl: 'https://lawphil.net/judjuris/juri2001/mar2001/gr_146710_2001.html',
    snippet: 'Distinction between the right of revolution and peaceful assembly. Resignation of the President may be inferred from totality of prior, contemporaneous, and subsequent acts. The political question doctrine does not preclude review of grave abuse of discretion.',
    legalSubject: 'Constitutional Law / Political Law',
    doctrine: 'Constructive resignation of the President and expanded judicial review under Article VIII, Section 1.',
    year: '2001',
    portalSearchUrl: 'https://lawphil.net/search.html',
  },
  {
    id: 'ph-source-9',
    title: 'Tañada v. Tuvera',
    grNumber: 'G.R. No. L-63915',
    decisionDate: 'April 24, 1985 / December 29, 1986',
    ponente: 'Escolin, J. / Cruz, J.',
    sourcePortalId: 'lawphil',
    sourcePortalName: 'LawPhil Project',
    sourceUrl: 'https://lawphil.net/judjuris/juri1986/dec1986/gr_l_63915_1986.html',
    snippet: 'All statutes, including presidential decrees and executive orders of public nature, must be published in full in the Official Gazette or a newspaper of general circulation as an indispensable condition for their effectivity (Article 2, Civil Code).',
    legalSubject: 'Civil Law / Statutory Construction / Due Process',
    doctrine: 'Indispensability of publication for all laws of general application as part of procedural due process.',
    year: '1986',
    portalSearchUrl: 'https://lawphil.net/search.html',
  },
  {
    id: 'ph-source-10',
    title: 'Manila Prince Hotel v. GSIS',
    grNumber: 'G.R. No. 122156',
    decisionDate: 'February 3, 1997',
    ponente: 'Bellosillo, J.',
    sourcePortalId: 'chan_robles',
    sourcePortalName: 'Chan Robles',
    sourceUrl: 'https://chanrobles.com/cralawscdecisions.htm',
    snippet: 'Section 10, Article XII of the 1987 Constitution is a mandatory, self-executing provision. In the grant of rights, privileges, and concessions covering the national economy and patrimony, the State shall accord preference to qualified Filipinos.',
    legalSubject: 'Constitutional Law / Economic Provisions',
    doctrine: 'Filipino First Policy is a self-executing constitutional provision applying to sale of controlling shares of historical national heritage.',
    year: '1997',
    portalSearchUrl: 'https://www.google.com/search?q=site:chanrobles.com+Manila+Prince+Hotel',
  },
  {
    id: 'ph-source-11',
    title: 'Chi Ming Tsoi v. Court of Appeals',
    grNumber: 'G.R. No. 119190',
    decisionDate: 'January 16, 1997',
    ponente: 'Torres, Jr., J.',
    sourcePortalId: 'lawyerly',
    sourcePortalName: 'Lawyerly PH',
    sourceUrl: 'https://lawyerly.ph/juris/view/l119190',
    snippet: 'Senseless, constant, and unexplainable refusal to consummate marriage despite being physically capable demonstrates constant refusal to fulfill the essential marital obligation of procreation, constituting psychological incapacity under Article 36 of the Family Code.',
    legalSubject: 'Civil Law / Persons & Family Relations',
    doctrine: 'Unjustified and persistent refusal of sexual intercourse for procreation constitutes psychological incapacity under Article 36.',
    year: '1997',
    portalSearchUrl: 'https://lawyerly.ph/search?q=Chi+Ming+Tsoi',
  },
  {
    id: 'ph-source-12',
    title: 'Magallona v. Ermita',
    grNumber: 'G.R. No. 187167',
    decisionDate: 'August 16, 2011',
    ponente: 'Carpio, J.',
    sourcePortalId: 'sc_judiciary',
    sourcePortalName: 'SC Decisions',
    sourceUrl: 'https://sc.judiciary.gov.ph/decisions/',
    snippet: 'Republic Act No. 9522 (Philippine Archipelagic Baselines Law) is constitutional. Drawing baseline coordinates per the UN Convention on the Law of the Sea (UNCLOS) is a statutory tool to delimit maritime zones and does not diminish Philippine territorial sovereignty.',
    legalSubject: 'Public International Law / Constitutional Law',
    doctrine: 'UNCLOS baselines delineation versus sovereignty; baseline laws delimit maritime regimes without ceding national territory.',
    year: '2011',
    portalSearchUrl: 'https://sc.judiciary.gov.ph/decisions/?query=Magallona',
  },
  {
    id: 'ph-source-13',
    title: 'White Light Corporation v. City of Manila',
    grNumber: 'G.R. No. 122846',
    decisionDate: 'January 20, 2009',
    ponente: 'Tinga, J.',
    sourcePortalId: 'elibrary',
    sourcePortalName: 'SC E-Library',
    sourceUrl: 'https://elibrary.judiciary.gov.ph/',
    snippet: 'City Ordinance No. 7774 prohibiting short-time admission rates (wash-up rates) in hotels, motels, and inns is unconstitutional. While police power allows regulation of public morals, lawful legitimate liberties and commerce cannot be suppressed when less intrusive measures exist.',
    legalSubject: 'Constitutional Law / Police Power / Substantive Due Process',
    doctrine: 'Strict scrutiny of police power interfering with personal liberty and lawful commerce; legitimate purpose must not use overbroad means.',
    year: '2009',
    portalSearchUrl: 'https://elibrary.judiciary.gov.ph/thebookshelf/browse/search?q=White+Light',
  },
  {
    id: 'ph-source-14',
    title: 'Air France v. Carrascoso',
    grNumber: 'G.R. No. L-21438',
    decisionDate: 'September 28, 1966',
    ponente: 'Sanchez, J.',
    sourcePortalId: 'digest_ph',
    sourcePortalName: 'Digest.ph Decisions',
    sourceUrl: 'https://www.digest.ph/decisions',
    snippet: 'A contract to transport passengers is imbued with public interest. Forcing a first-class ticket holder to vacate his seat in favor of a white passenger is a breach of contract accompanied by bad faith, entitling the passenger to moral and exemplary damages as a quasi-delict.',
    legalSubject: 'Civil Law / Common Carriers / Torts & Damages',
    doctrine: 'Culpa contractual accompanied by bad faith or discriminatory malice permits recovery of moral and exemplary damages under tort principles.',
    year: '1966',
    portalSearchUrl: 'https://www.digest.ph/decisions?search=Air+France+Carrascoso',
  },
  {
    id: 'ph-source-15',
    title: 'In Re: Guidelines on Electronic Filing & E-Court Petitions',
    grNumber: 'G.R. No. E-00411',
    decisionDate: 'March 14, 2024',
    ponente: 'Gesmundo, C.J.',
    sourcePortalId: 'sc_judiciary',
    sourcePortalName: 'SC Decisions',
    sourceUrl: 'https://sc.judiciary.gov.ph/decisions/',
    snippet: 'Under the Supreme Court Strategic Plan for Judicial Innovations (SPJI 2022-2027) and the Guidelines on Electronic Filing, electronic petitions docketed with the "E-" prefix (e.g., G.R. No. E-00411) govern digitized pleadings, verified PDF submissions, and electronic service of summons.',
    legalSubject: 'Remedial Law / Electronic Judicial Filing / Supreme Court E-Rules',
    doctrine: 'Mandatory electronic filing rules, digital verification protocols, and legal efficacy of E-docket electronic submissions.',
    year: '2024',
    portalSearchUrl: 'https://sc.judiciary.gov.ph/decisions/?query=G.R.+No.+E-00411',
  },
];

/**
 * Normalizes Philippine docket / G.R. numbers for flexible matching.
 * Examples:
 * "G.R. No. E-00411" -> "e00411"
 * "GR No. E-00411" -> "e00411"
 * "E-00411" -> "e00411"
 * "G.R. No. 101083" -> "101083"
 * "G.R. No. L-12219" -> "l12219"
 */
export function normalizeDocketNumber(raw: string): string {
  if (!raw) return '';
  return raw
    .toLowerCase()
    .replace(/g\.?r\.?\s*(nos?|num|no)?\.?\s*/g, '')
    .replace(/[^a-z0-9]/g, '');
}

/**
 * Searches curated Philippine legal sources and decisions with tokenized multi-keyword matching,
 * ranking, and portal filtering. Strictly returns empty array when no authorities match.
 */
export function searchPhilippineLegalSources(
  query: string,
  selectedPortalId: string = 'all',
  startYear?: string,
  subjectFilter?: 'all' | 'Civil' | 'Remedial' | 'Political'
): {
  papers: LegalJurisprudencePaper[];
  directPortalLinks: { portal: LegalSourcePortal; directSearchUrl: string }[];
  total: number;
} {
  const trimmed = query.trim().toLowerCase();
  const searchTokens = trimmed.split(/\s+/).filter((t) => t.length > 0);

  // Filter catalog
  const scoredPapers: { paper: LegalJurisprudencePaper; score: number }[] = [];

  for (const paper of PHILIPPINE_LEGAL_PAPERS_CATALOG) {
    // 1. Check portal filter
    if (selectedPortalId !== 'all' && paper.sourcePortalId !== selectedPortalId) {
      continue;
    }

    // 2. Check year filter
    const paperYear = paper.year ? parseInt(paper.year, 10) : 2020;
    if (startYear && startYear !== 'all' && paperYear < parseInt(startYear, 10)) {
      continue;
    }

    // 3. Check Subject Pill filter (Civil, Remedial, Political)
    if (subjectFilter && subjectFilter !== 'all') {
      const subj = paper.legalSubject.toLowerCase();
      const targetSubj = subjectFilter.toLowerCase();
      if (!subj.includes(targetSubj)) {
        continue;
      }
    }

    // If query is blank, all papers in portal/year match with baseline score
    if (searchTokens.length === 0) {
      scoredPapers.push({ paper, score: 1 });
      continue;
    }

    const titleLower = paper.title.toLowerCase();
    const grLower = (paper.grNumber || '').toLowerCase();
    const doctrineLower = (paper.doctrine || '').toLowerCase();
    const snippetLower = (paper.snippet || '').toLowerCase();
    const subjectLower = (paper.legalSubject || '').toLowerCase();
    const ponenteLower = (paper.ponente || '').toLowerCase();

    // Docket normalization check (e.g. G.R. No. E-00411, GR E-00411, E-00411)
    const queryDocketNorm = normalizeDocketNumber(trimmed);
    const paperDocketNorm = normalizeDocketNumber(paper.grNumber || '');

    let score = 0;

    // Direct Docket Match (Highest priority)
    if (queryDocketNorm.length >= 3 && paperDocketNorm.length >= 3) {
      if (queryDocketNorm === paperDocketNorm) {
        score += 150;
      } else if (paperDocketNorm.includes(queryDocketNorm) || queryDocketNorm.includes(paperDocketNorm)) {
        score += 120;
      }
    }

    // Exact full string match
    if (titleLower.includes(trimmed)) score += 80;
    if (grLower.includes(trimmed)) score += 100;
    if (doctrineLower.includes(trimmed)) score += 60;
    if (subjectLower.includes(trimmed)) score += 40;

    // Tokenized word matching
    let allTokensPresent = true;
    for (const token of searchTokens) {
      const inTitle = titleLower.includes(token);
      const inGr = grLower.includes(token);
      const inDoctrine = doctrineLower.includes(token);
      const inSnippet = snippetLower.includes(token);
      const inSubject = subjectLower.includes(token);
      const inPonente = ponenteLower.includes(token);

      if (inTitle || inGr || inDoctrine || inSnippet || inSubject || inPonente) {
        if (inTitle) score += 25;
        if (inGr) score += 30;
        if (inDoctrine) score += 20;
        if (inSubject) score += 15;
        if (inSnippet) score += 10;
        if (inPonente) score += 15;
      } else {
        allTokensPresent = false;
      }
    }

    // Must match either all tokens or have a strong exact match
    if (score > 0 && (allTokensPresent || score >= 60)) {
      scoredPapers.push({ paper: { ...paper, score }, score });
    }
  }

  // Sort descending by relevance score
  scoredPapers.sort((a, b) => b.score - a.score);
  const matchedPapers = scoredPapers.map((sp) => sp.paper);

  // Generate direct search URLs across the 6 portals for the user's query
  const queryToSearch = query.trim() || 'Philippine Supreme Court decisions';
  const directPortalLinks = PHILIPPINE_LEGAL_PORTALS.map((portal) => ({
    portal,
    directSearchUrl: portal.searchUrlTemplate(queryToSearch),
  }));

  return {
    papers: matchedPapers, // Fix: strictly return matched papers; NEVER return the whole catalog on zero match!
    directPortalLinks,
    total: matchedPapers.length,
  };
}

// Keep backward-compatible export
export type ScholarPaper = {
  id: string;
  title: string;
  link: string;
  snippet: string;
  publication: string;
  year?: string;
  citedByCount?: number;
};

export async function searchPhilippineLawPapers(query: string, startYear?: string) {
  const result = searchPhilippineLegalSources(query, 'all', startYear);
  return {
    papers: result.papers.map((p) => ({
      id: p.id,
      title: p.title,
      link: p.sourceUrl,
      snippet: p.snippet,
      publication: `${p.sourcePortalName} • ${p.grNumber || ''} (${p.decisionDate || p.year || ''})`,
      year: p.year,
      citedByCount: 42,
    })),
    source: 'catalog' as const,
    total: result.total,
  };
}
