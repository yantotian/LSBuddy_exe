import type { LegalCitation } from '@/types/database';
import { downloadText, slugifyFileName } from './fileExport';
import { richTextToPlainText } from './richText';

export interface CitationExportResult {
  success: boolean;
  fileName?: string;
  message: string;
}

function formatCitationLine(c: LegalCitation): string {
  const provision = richTextToPlainText(c.provision || '');
  const citation = richTextToPlainText(c.citation || '');
  const title = richTextToPlainText(c.authority_title || '');
  if (c.authority_type === 'constitution') {
    return `${title}${provision || citation ? `, ${provision || citation}` : ''}`.trim();
  }
  if (c.authority_type === 'statute') {
    return `${title}${citation ? ` (${citation})` : ''}${provision ? `, ${provision}` : ''}`.trim();
  }
  if (c.authority_type === 'jurisprudence') {
    const year = c.decision_date ? new Date(c.decision_date).getFullYear() : 'Phil.';
    return `${title}${c.gr_number ? `, ${c.gr_number}` : ''} (${year})`.trim();
  }
  return `${title}${citation ? `, ${citation}` : ''}${provision ? `, ${provision}` : ''}`.trim();
}

export function buildCitationMarkdown(cit: LegalCitation, subjectName?: string, linkedCases?: string[]): string {
  const lines: string[] = [
    `# ${cit.authority_title}`,
    `**Authority Type**: ${cit.authority_type}`,
  ];
  if (subjectName) lines.push(`**Course Subject**: ${subjectName}`);
  if (cit.citation) lines.push(`**Citation**: ${richTextToPlainText(cit.citation)}`);
  if (cit.gr_number) lines.push(`**G.R. / Case No.**: ${cit.gr_number}`);
  if (cit.decision_date) lines.push(`**Decision Date**: ${new Date(cit.decision_date).toLocaleDateString()}`);
  if (cit.provision) lines.push(`**Provision**: ${richTextToPlainText(cit.provision)}`);
  if (cit.source_url) lines.push(`**Source URL**: ${cit.source_url}`);
  if (linkedCases && linkedCases.length > 0) lines.push(`**Linked Case Digests**: ${linkedCases.join('; ')}`);
  lines.push('', '---', '', '## Formatted Reference', '', formatCitationLine(cit), '');
  if (cit.notes) {
    lines.push('## Notes / Doctrine', '', richTextToPlainText(cit.notes), '');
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
