import type { LegalCitation } from '@/types/database';
import { downloadText, slugifyFileName } from './fileExport';

export interface CitationExportResult {
  success: boolean;
  fileName?: string;
  message: string;
}

function formatCitationLine(c: LegalCitation): string {
  if (c.authority_type === 'constitution') {
    return `${c.authority_title}${c.provision || c.citation ? `, ${c.provision || c.citation}` : ''}`.trim();
  }
  if (c.authority_type === 'statute') {
    return `${c.authority_title}${c.citation ? ` (${c.citation})` : ''}${c.provision ? `, ${c.provision}` : ''}`.trim();
  }
  if (c.authority_type === 'jurisprudence') {
    const year = c.decision_date ? new Date(c.decision_date).getFullYear() : 'Phil.';
    return `${c.authority_title}${c.gr_number ? `, ${c.gr_number}` : ''} (${year})`.trim();
  }
  return `${c.authority_title}${c.citation ? `, ${c.citation}` : ''}${c.provision ? `, ${c.provision}` : ''}`.trim();
}

export function buildCitationMarkdown(cit: LegalCitation, subjectName?: string, linkedCases?: string[]): string {
  const lines: string[] = [
    `# ${cit.authority_title}`,
    `**Authority Type**: ${cit.authority_type}`,
  ];
  if (subjectName) lines.push(`**Course Subject**: ${subjectName}`);
  if (cit.citation) lines.push(`**Citation**: ${cit.citation}`);
  if (cit.gr_number) lines.push(`**G.R. / Case No.**: ${cit.gr_number}`);
  if (cit.decision_date) lines.push(`**Decision Date**: ${new Date(cit.decision_date).toLocaleDateString()}`);
  if (cit.provision) lines.push(`**Provision**: ${cit.provision}`);
  if (cit.source_url) lines.push(`**Source URL**: ${cit.source_url}`);
  if (linkedCases && linkedCases.length > 0) lines.push(`**Linked Case Digests**: ${linkedCases.join('; ')}`);
  lines.push('', '---', '', '## Formatted Reference', '', formatCitationLine(cit), '');
  if (cit.notes) {
    lines.push('## Notes / Doctrine', '', cit.notes, '');
  }
  lines.push('---', '*Archived from LexStudious PH (Philippine Law Student Study Assistant)*', '');
  return lines.join('\n');
}

export function exportCitationAsMarkdown(cit: LegalCitation, subjectName?: string, linkedCases?: string[]): CitationExportResult {
  const fileName = `${slugifyFileName(cit.authority_title, 'Legal_Citation')}.md`;
  try {
    downloadText(fileName, buildCitationMarkdown(cit, subjectName, linkedCases), 'text/markdown;charset=utf-8');
    return { success: true, fileName, message: `Citation downloaded as ${fileName}.` };
  } catch {
    return { success: false, message: 'Failed to export citation.' };
  }
}

export function formatCitationReference(cit: LegalCitation): string {
  return formatCitationLine(cit);
}
