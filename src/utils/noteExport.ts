import type { StudyNote } from '@/types/database';
import { downloadText, slugifyFileName } from './fileExport';

export interface NoteExportResult {
  success: boolean;
  fileName?: string;
  message: string;
}

export function buildNoteMarkdown(note: StudyNote, subjectName?: string): string {
  return `# ${note.title}
${subjectName ? `**Course Subject**: ${subjectName}  \n` : ''}**Last Updated**: ${new Date(note.updated_at).toLocaleDateString()}  
${note.tags && note.tags.length > 0 ? `**Tags**: ${note.tags.map((t) => `#${t}`).join(', ')}  \n` : ''}

---

## Study Notes & Legal Synthesis

${note.content}

---
*Archived from LexStudious PH (Philippine Law Student Study Assistant)*
`;
}

/** Downloads a study note as a portable Markdown file. */
export function exportNoteAsMarkdown(note: StudyNote, subjectName?: string): NoteExportResult {
  const fileName = `${slugifyFileName(note.title, 'Study_Note')}.md`;
  try {
    downloadText(fileName, buildNoteMarkdown(note, subjectName), 'text/markdown;charset=utf-8');
    return {
      success: true,
      fileName,
      message: `Note downloaded as ${fileName}.`,
    };
  } catch {
    return {
      success: false,
      message: 'Failed to export note.',
    };
  }
}
