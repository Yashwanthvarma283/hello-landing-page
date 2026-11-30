import { X, ArrowLeft, Box, Braces, Variable, Package } from 'lucide-react';
import type { DocEntry } from '@/lib/java-intellisense';

interface Props {
  doc: DocEntry;
  canGoBack: boolean;
  onBack: () => void;
  onClose: () => void;
  onOpenMember: (typeName: string, member: string) => void;
}

const KIND_LABEL: Record<DocEntry['kind'], string> = {
  class: 'class', interface: 'interface', enum: 'enum', record: 'record', method: 'method', field: 'field', constructor: 'constructor', variable: 'variable', package: 'package',
};

/** IntelliJ-style documentation card shown over the editor on Ctrl + Click or Ctrl + Q. */
const JavaDocPanel = ({ doc, canGoBack, onBack, onClose, onOpenMember }: Props) => {
  const isType = doc.kind === 'class' || doc.kind === 'interface' || doc.kind === 'enum' || doc.kind === 'record';
  const Icon = isType ? Box : doc.kind === 'variable' ? Variable : doc.kind === 'package' ? Package : Braces;
  const fields = doc.members?.filter((m) => m.kind === 'field') ?? [];
  const ctors = doc.members?.filter((m) => m.kind === 'constructor') ?? [];
  const methods = doc.members?.filter((m) => m.kind === 'method') ?? [];
  const location = [doc.pkg, doc.owner && doc.owner !== doc.name ? doc.owner : ''].filter(Boolean).join('.');

  const memberList = (title: string, items: typeof fields) => items.length > 0 && (
    <div className="mt-4">
      <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">{title}</div>
      <ul className="divide-y divide-border/60 rounded-md border border-border/60">
        {items.map((m, i) => (
          <li key={m.name + m.detail + i}>
            <button type="button" onClick={() => onOpenMember(doc.name, m.name)} className="flex w-full items-baseline gap-2 px-2.5 py-1.5 text-left font-mono text-[12px] hover:bg-accent focus:bg-accent focus:outline-none">
              {m.isStatic && <span className="text-[10px] text-muted-foreground">static</span>}
              <span className="font-semibold text-primary">{m.name}</span>
              <span className="truncate text-muted-foreground">{m.detail}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );

  return (
    <div role="dialog" aria-label={`Documentation for ${doc.name}`} className="absolute right-3 top-3 z-30 flex max-h-[min(75%,560px)] w-[min(460px,calc(100%-24px))] flex-col overflow-hidden rounded-lg border border-border bg-popover text-popover-foreground shadow-2xl">
      <div className="flex items-center gap-2 border-b border-border px-3 py-2">
        {canGoBack && (
          <button type="button" onClick={onBack} aria-label="Back" className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"><ArrowLeft className="h-3.5 w-3.5" /></button>
        )}
        <Icon className="h-4 w-4 shrink-0 text-primary" />
        <div className="min-w-0 flex-1">
          <div className="truncate font-mono text-[13px] font-semibold">{doc.name}</div>
          {location && <div className="truncate font-mono text-[10.5px] text-muted-foreground">{location}</div>}
        </div>
        <span className="rounded bg-secondary px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-secondary-foreground">{KIND_LABEL[doc.kind]}</span>
        <button type="button" onClick={onClose} aria-label="Close documentation" className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"><X className="h-3.5 w-3.5" /></button>
      </div>

      <div className="overflow-y-auto px-3.5 py-3 text-[12.5px] leading-relaxed">
        {doc.signatures.map((s, i) => (
          <div key={s.text + i} className={i > 0 ? 'mt-4 border-t border-border/60 pt-4' : ''}>
            <pre className="whitespace-pre-wrap break-words rounded-md bg-muted px-2.5 py-2 font-mono text-[12px] text-foreground">{s.text}</pre>
            {(s.doc || (i === 0 && doc.doc)) && <p className="mt-2 text-foreground/90">{s.doc || doc.doc}</p>}
            {s.params.length > 0 && (
              <div className="mt-2.5">
                <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Parameters</div>
                <ul className="space-y-0.5">
                  {s.params.map((p) => (
                    <li key={p.name + p.type} className="font-mono text-[12px]"><span className="font-semibold text-primary">{p.name || 'arg'}</span> <span className="text-muted-foreground">— {p.type}</span></li>
                  ))}
                </ul>
              </div>
            )}
            {s.returnType && (
              <div className="mt-2.5">
                <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Returns</div>
                <div className="font-mono text-[12px]"><span className="font-semibold">{s.returnType}</span>{s.returnsDoc && <span className="font-sans text-muted-foreground"> — {s.returnsDoc}</span>}</div>
              </div>
            )}
          </div>
        ))}
        {memberList('Fields', fields)}
        {memberList('Constructors', ctors)}
        {memberList('Methods', methods)}
      </div>
      <div className="border-t border-border px-3 py-1.5 text-[10.5px] text-muted-foreground">Esc to close · Ctrl + Click any class or method for its docs</div>
    </div>
  );
};

export default JavaDocPanel;
