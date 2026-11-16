import type { CaseDigest, CaseDigestIssue, CaseDigestAuthority } from '@/types/database';
import { downloadHtml, slugifyFileName } from './fileExport';

export interface FullCaseDigestForDeck extends CaseDigest {
  case_digest_issues?: CaseDigestIssue[];
  case_digest_authorities?: CaseDigestAuthority[];
}

/**
 * Builds the Bar Review deck as Markdown (title, facts, issues, ruling,
 * authorities, doctrine). Slides are separated by horizontal rules.
 */
export function buildBarReviewDeckMarkdown(
  digest: FullCaseDigestForDeck,
  subjectName?: string
): string {
  const issues = digest.case_digest_issues || digest.issues || [];
  const authorities = digest.case_digest_authorities || digest.authorities || [];

  const slides: string[] = [];

  slides.push(`Theme: corporate_blue
# ${digest.case_title}
Bar Review Case Brief — ${digest.gr_number || 'Philippine Supreme Court'}
${subjectName ? `\n- Subject Course: ${subjectName}` : ''}
${digest.decision_date ? `- Promulgation Date: ${new Date(digest.decision_date).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })}` : ''}
${digest.ponente ? `- Ponente: Justice ${digest.ponente}` : ''}
${digest.area_of_law ? `- Legal Field: ${digest.area_of_law}` : ''}`);

  const factsLines = (digest.facts || 'No material facts recorded.')
    .split('\n')
    .filter((l) => l.trim().length > 0)
    .slice(0, 5)
    .map((l) => `- ${l.trim()}`)
    .join('\n');

  slides.push(`## Material Facts & Antecedents
${factsLines || '- Key factual background of the dispute.'}`);

  if (issues.length > 0) {
    const issuesList = issues
      .slice(0, 4)
      .map((iss, idx) => `- Issue ${idx + 1}: ${iss.issue_text}`)
      .join('\n');
    slides.push(`## Core Legal Issues Presented
${issuesList}`);
  } else {
    slides.push(`## Core Legal Issues Presented
- Whether the petitioner is entitled to the relief prayed for under Philippine statutory and procedural law.`);
  }

  const rulingContent: string[] = [];
  if (issues.length > 0) {
    issues.slice(0, 2).forEach((iss, i) => {
      rulingContent.push(`- Ruling on Issue ${i + 1}: ${iss.ruling_text}`);
    });
  }
  if (digest.ratio_decidendi) {
    rulingContent.push(`- Ratio Decidendi: ${digest.ratio_decidendi.slice(0, 300)}...`);
  }
  slides.push(`## Court Ruling & Ratio Decidendi
${rulingContent.length > 0 ? rulingContent.join('\n') : '- Dispositive portion affirms the judgment of the court a quo.'}`);

  if (authorities.length > 0) {
    const authList = authorities
      .slice(0, 4)
      .map((a) => `- [${a.authority_type}] ${a.authority_title || ''} ${a.relevant_provision ? `(${a.relevant_provision})` : ''}: ${a.notes || 'Governing statutory rule'}`)
      .join('\n');
    slides.push(`## Governing Codal Provisions & Authorities
${authList}`);
  } else {
    slides.push(`## Governing Codal Provisions & Authorities
- Relevant provisions of the Civil Code, Revised Rules of Court, or special penal laws applied by the Supreme Court.`);
  }

  const doctrineText = digest.doctrine ? `> "${digest.doctrine}"` : '> Leading doctrinal jurisprudence established by the Supreme Court.';
  const recitationTips: string[] = [];
  if (digest.personal_notes) {
    recitationTips.push(`- Recitation Pointer: ${digest.personal_notes}`);
  }
  if (digest.tags && digest.tags.length > 0) {
    recitationTips.push(`- Syllabus Concepts: ${digest.tags.map((t) => `#${t}`).join(', ')}`);
  }

  slides.push(`## Landmark Bar Doctrine & Recitation Notes
${doctrineText}
${recitationTips.join('\n')}`);

  return slides.join('\n\n---\n\n');
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderSlideBody(body: string): string {
  const lines = body.split('\n');
  const html: string[] = [];
  let list: string[] = [];

  const flushList = () => {
    if (list.length > 0) {
      html.push(`<ul>${list.join('')}</ul>`);
      list = [];
    }
  };

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('## ')) {
      flushList();
      html.push(`<h2>${escapeHtml(line.slice(3))}</h2>`);
    } else if (line.startsWith('# ')) {
      flushList();
      html.push(`<h1>${escapeHtml(line.slice(2))}</h1>`);
    } else if (line.startsWith('> ')) {
      flushList();
      html.push(`<blockquote>${escapeHtml(line.slice(2))}</blockquote>`);
    } else if (line.startsWith('- ') || line.startsWith('* ')) {
      list.push(`<li>${escapeHtml(line.slice(2))}</li>`);
    } else {
      flushList();
      html.push(`<p>${escapeHtml(line)}</p>`);
    }
  }
  flushList();
  return html.join('\n');
}

/** Builds a self-contained HTML presentation deck (open in a browser or print to PDF). */
export function buildBarReviewDeckHtml(
  digest: FullCaseDigestForDeck,
  subjectName?: string
): string {
  const markdown = buildBarReviewDeckMarkdown(digest, subjectName);
  const sections = markdown
    .split('\n\n---\n\n')
    .map((section) => section.replace(/^Theme: [^\n]+\n/, '').trim())
    .filter(Boolean);

  const slides = sections
    .map(
      (section, index) => `      <section class="slide" data-index="${index}">
        <div class="slide-content">
${renderSlideBody(section)}
        </div>
        <footer class="slide-footer">${index + 1} / ${sections.length}</footer>
      </section>`
    )
    .join('\n');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(digest.case_title)} — Bar Review Deck</title>
  <style>
    :root { color-scheme: light; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      background: #0f172a;
      font-family: "Georgia", "Times New Roman", serif;
      color: #1e293b;
    }
    .deck { width: min(96vw, 1200px); }
    .slide {
      display: none;
      aspect-ratio: 16 / 9;
      background: #f8fafc;
      border-radius: 14px;
      padding: clamp(1.5rem, 4vw, 4rem);
      box-shadow: 0 20px 60px rgba(0, 0, 0, 0.45);
      overflow: hidden;
      position: relative;
      border-top: 6px solid #8b1e1e;
    }
    .slide.active { display: flex; flex-direction: column; }
    .slide-content { flex: 1; overflow-y: auto; }
    .slide h1 { font-size: clamp(1.8rem, 4vw, 3.2rem); margin: 0 0 1rem; color: #8b1e1e; line-height: 1.15; }
    .slide h2 { font-size: clamp(1.4rem, 3vw, 2.4rem); margin: 0 0 1rem; color: #8b1e1e; border-bottom: 2px solid #e2e8f0; padding-bottom: 0.4rem; }
    .slide p { font-size: clamp(1rem, 1.8vw, 1.35rem); line-height: 1.6; margin: 0 0 0.8rem; }
    .slide ul { margin: 0 0 1rem; padding-left: 1.4rem; }
    .slide li { font-size: clamp(1rem, 1.7vw, 1.3rem); line-height: 1.55; margin-bottom: 0.5rem; }
    .slide blockquote {
      margin: 1rem 0;
      padding: 0.75rem 1.25rem;
      border-left: 5px solid #8b1e1e;
      background: #f1f5f9;
      font-style: italic;
      font-size: clamp(1rem, 1.8vw, 1.35rem);
    }
    .slide-footer {
      margin-top: 1rem;
      text-align: right;
      font-family: monospace;
      font-size: 0.85rem;
      color: #64748b;
    }
    .deck-nav {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 1rem;
      margin-top: 1rem;
      color: #e2e8f0;
      font-family: monospace;
      font-size: 0.85rem;
    }
    .deck-nav button {
      background: #1e293b;
      color: #e2e8f0;
      border: 1px solid #334155;
      border-radius: 8px;
      padding: 0.5rem 1rem;
      cursor: pointer;
      font: inherit;
    }
    .deck-nav button:hover { background: #334155; }
    @media print {
      @page { size: landscape; margin: 0; }
      body { background: #fff; color: #000; display: block; }
      .deck { width: 100%; }
      .slide { display: flex !important; page-break-after: always; box-shadow: none; border-radius: 0; width: 100vw; height: 100vh; }
      .deck-nav { display: none; }
    }
  </style>
</head>
<body>
  <div class="deck">
${slides}
    <nav class="deck-nav">
      <button type="button" onclick="go(-1)" aria-label="Previous slide">← Prev</button>
      <span id="counter">1 / ${sections.length}</span>
      <button type="button" onclick="go(1)" aria-label="Next slide">Next →</button>
    </nav>
  </div>
  <script>
    var slides = Array.prototype.slice.call(document.querySelectorAll('.slide'));
    var current = 0;
    var counter = document.getElementById('counter');
    function show(index) {
      current = Math.max(0, Math.min(slides.length - 1, index));
      slides.forEach(function (slide, i) {
        slide.classList.toggle('active', i === current);
      });
      counter.textContent = (current + 1) + ' / ' + slides.length;
    }
    function go(step) { show(current + step); }
    document.addEventListener('keydown', function (event) {
      if (event.key === 'ArrowRight' || event.key === 'PageDown') go(1);
      if (event.key === 'ArrowLeft' || event.key === 'PageUp') go(-1);
    });
    show(0);
  </script>
</body>
</html>
`;
}

/** Downloads the bar-review deck as a self-contained HTML file. */
export function downloadBarReviewDeckHtml(
  digest: FullCaseDigestForDeck,
  subjectName?: string
): string {
  const fileName = `Bar_Review_Deck_${slugifyFileName(digest.case_title, 'Case')}.html`;
  downloadHtml(fileName, buildBarReviewDeckHtml(digest, subjectName));
  return fileName;
}
