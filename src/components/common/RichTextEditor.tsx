import { useMemo, useRef } from 'react';
import ReactQuill from 'react-quill-new';
import { cn } from '@/lib/utils';
import { isRichTextEmpty, stripRichTextFormatting } from '@/utils/richText';

interface RichTextEditorProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
  editorClassName?: string;
  readOnly?: boolean;
}

const TOOLBAR = [
  [{ header: [1, 2, 3, false] }],
  ['bold', 'italic', 'underline', 'strike'],
  [{ list: 'ordered' }, { list: 'bullet' }],
  ['blockquote', 'link'],
  ['clean'],
];

export function RichTextEditor({
  value,
  onChange,
  placeholder,
  className,
  editorClassName,
  readOnly = false,
}: RichTextEditorProps) {
  const quillRef = useRef<ReactQuill>(null);

  const modules = useMemo(
    () => ({
      toolbar: TOOLBAR,
      table: true,
    }),
    []
  );

  const getTableModule = () => {
    const quill = quillRef.current?.getEditor() as any;
    return quill?.getModule?.('table');
  };

  const runTableAction = (action: (table: any) => void) => {
    const table = getTableModule();
    if (!table) return;
    action(table);
    quillRef.current?.focus();
  };

  const handleClearFormatting = () => {
    if (readOnly || isRichTextEmpty(value)) return;
    const next = stripRichTextFormatting(value);
    if (next === value) return;
    if (typeof window !== 'undefined' && !window.confirm('Clear all formatting from this field?')) return;
    onChange(next);
    quillRef.current?.focus();
  };

  return (
    <div
      className={cn(
        'rich-text-editor rounded-md border border-input bg-background focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2 ring-offset-background',
        readOnly && 'opacity-80',
        className
      )}
    >
      <ReactQuill
        ref={quillRef}
        theme="snow"
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        readOnly={readOnly}
        modules={modules}
        className={cn(
          '[&_.ql-toolbar]:border-0 [&_.ql-toolbar]:border-b [&_.ql-toolbar]:border-border [&_.ql-container]:border-0 [&_.ql-editor]:min-h-[140px] [&_.ql-editor]:text-sm [&_.ql-editor]:leading-relaxed',
          editorClassName
        )}
      />
      {!readOnly && (
        <div className="flex flex-wrap items-center gap-1 border-t border-border bg-muted/20 px-2 py-1.5">
          <span className="mr-1 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">Table</span>
          <button type="button" className="rounded border border-border bg-background px-2 py-0.5 text-[11px] hover:bg-accent" onMouseDown={(e) => e.preventDefault()} onClick={() => runTableAction((t) => t.insertTable(3, 3))}>Insert 3x3</button>
          <button type="button" className="rounded border border-border bg-background px-2 py-0.5 text-[11px] hover:bg-accent" onMouseDown={(e) => e.preventDefault()} onClick={() => runTableAction((t) => t.insertRowAbove())}>+ Row above</button>
          <button type="button" className="rounded border border-border bg-background px-2 py-0.5 text-[11px] hover:bg-accent" onMouseDown={(e) => e.preventDefault()} onClick={() => runTableAction((t) => t.insertRowBelow())}>+ Row below</button>
          <button type="button" className="rounded border border-border bg-background px-2 py-0.5 text-[11px] hover:bg-accent" onMouseDown={(e) => e.preventDefault()} onClick={() => runTableAction((t) => t.insertColumnLeft())}>+ Col left</button>
          <button type="button" className="rounded border border-border bg-background px-2 py-0.5 text-[11px] hover:bg-accent" onMouseDown={(e) => e.preventDefault()} onClick={() => runTableAction((t) => t.insertColumnRight())}>+ Col right</button>
          <button type="button" className="rounded border border-border bg-background px-2 py-0.5 text-[11px] hover:bg-accent" onMouseDown={(e) => e.preventDefault()} onClick={() => runTableAction((t) => t.deleteRow())}>Delete row</button>
          <button type="button" className="rounded border border-border bg-background px-2 py-0.5 text-[11px] hover:bg-accent" onMouseDown={(e) => e.preventDefault()} onClick={() => runTableAction((t) => t.deleteColumn())}>Delete col</button>
          <button type="button" className="rounded border border-border bg-background px-2 py-0.5 text-[11px] text-destructive hover:bg-accent" onMouseDown={(e) => e.preventDefault()} onClick={() => runTableAction((t) => t.deleteTable())}>Delete table</button>
          <span className="mx-1 h-4 w-px bg-border" aria-hidden="true" />
          <button type="button" className="rounded border border-border bg-background px-2 py-0.5 text-[11px] hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50" onMouseDown={(e) => e.preventDefault()} onClick={handleClearFormatting} disabled={isRichTextEmpty(value)} title="Remove formatting from this field">Clear formatting</button>
        </div>
      )}
    </div>
  );
}
