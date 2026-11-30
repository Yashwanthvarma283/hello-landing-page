import Editor, { OnMount } from '@monaco-editor/react';
import { useTheme } from '@/lib/theme-context';
import { useEffect, useRef, useState } from 'react';
import { useEditorSettings, getEditorSettings } from '@/lib/editor-settings';
import { completionGroups } from '@/lib/java-completions';
import { memberCompletionsAt, identifierCompletions, docAt, declarationAt, signatureHelpAt, docToMarkdown, docForMember, insideCommentOrString, type CompletionData, type DocEntry } from '@/lib/java-intellisense';
import JavaDocPanel from '@/components/JavaDocPanel';

function importEdit(model: any, line: string) {
  const lines: string[] = model.getLinesContent();
  let after = 0;
  lines.forEach((l, i) => { if (/^\s*(import|package)\s/.test(l)) after = i + 1; });
  return { range: { startLineNumber: after + 1, startColumn: 1, endLineNumber: after + 1, endColumn: 1 }, text: line + '\n' };
}

let completionsRegistered = false;
function registerJavaCompletions(monaco: any) {
  if (completionsRegistered) return;
  completionsRegistered = true;
  const K = monaco.languages.CompletionItemKind;
  const Rule = monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet;
  const kindOf: Record<CompletionData['kind'], number> = { method: K.Method, field: K.Field, class: K.Class, package: K.Module, constructor: K.Constructor, variable: K.Variable, enum: K.Constant };
  const toItem = (model: any, c: CompletionData, range: any) => ({
    label: c.detail || c.description ? { label: c.label, detail: c.detail, description: c.description } : c.label,
    kind: kindOf[c.kind], insertText: c.insertText, insertTextRules: c.snippet ? Rule : undefined, range, sortText: c.sortText,
    documentation: c.documentation ? { value: c.documentation } : undefined,
    additionalTextEdits: c.importLine ? [importEdit(model, c.importLine)] : undefined,
    command: c.snippet && c.insertText.includes('$0') ? { id: 'editor.action.triggerParameterHints', title: 'Parameter hints' } : undefined,
  });

  monaco.languages.registerCompletionItemProvider('java', {
    triggerCharacters: ['.'],
    provideCompletionItems: (model: any, position: any) => {
      const word = model.getWordUntilPosition(position);
      const range = { startLineNumber: position.lineNumber, endLineNumber: position.lineNumber, startColumn: word.startColumn, endColumn: word.endColumn };
      const settings = getEditorSettings();
      const g = completionGroups(settings);
      const code = model.getValue();
      const offset = model.getOffsetAt(position);
      const members = memberCompletionsAt(code, offset);
      if (members) return { suggestions: settings.suggestions ? members.items.map((c) => toItem(model, c, range)) : [] };
      if (insideCommentOrString(code, offset)) return { suggestions: [] };
      return {
        suggestions: [
          ...g.templates.map((t) => ({ label: t.key, kind: K.Snippet, detail: t.description, documentation: t.body.replace(/\$\{\d+:([^}]+)\}/g, '$1').replace(/\$\d/g, ''), insertText: t.body, insertTextRules: Rule, range, sortText: '0' + t.key })),
          ...g.keywords.map((k) => ({ label: k, kind: K.Keyword, insertText: k, range, sortText: '2' + k })),
          ...(g.classes.length ? identifierCompletions(code, offset).map((c) => toItem(model, c, range)) : []),
        ],
      };
    },
  });

  monaco.languages.registerHoverProvider('java', {
    provideHover: (model: any, position: any) => {
      if (!getEditorSettings().quickDocs) return null;
      const d = docAt(model.getValue(), model.getOffsetAt(position));
      if (!d) return null;
      const s = model.getPositionAt(d.start); const e = model.getPositionAt(d.end);
      return { range: { startLineNumber: s.lineNumber, startColumn: s.column, endLineNumber: e.lineNumber, endColumn: e.column }, contents: [{ value: docToMarkdown(d) }] };
    },
  });

  monaco.languages.registerSignatureHelpProvider('java', {
    signatureHelpTriggerCharacters: ['(', ','],
    signatureHelpRetriggerCharacters: [','],
    provideSignatureHelp: (model: any, position: any) => {
      if (!getEditorSettings().suggestions) return null;
      const h = signatureHelpAt(model.getValue(), model.getOffsetAt(position));
      if (!h) return null;
      return {
        value: {
          signatures: h.signatures.map((s) => ({
            label: `${h.name}(${s.params.map((p) => `${p.type} ${p.name}`.trim()).join(', ')})${s.returnType ? ': ' + s.returnType : ''}`,
            documentation: { value: [s.doc, s.returnType && s.returnType !== 'void' ? `**Returns** \`${s.returnType}\`${s.returnsDoc ? ' — ' + s.returnsDoc : ''}` : ''].filter(Boolean).join('\n\n') },
            parameters: s.params.map((p) => ({ label: `${p.type} ${p.name}`.trim() })),
          })),
          activeSignature: h.activeSignature,
          activeParameter: h.activeParameter,
        },
        dispose: () => {},
      };
    },
  });

  monaco.languages.registerDefinitionProvider('java', {
    provideDefinition: (model: any, position: any) => {
      const code = model.getValue();
      const offset = model.getOffsetAt(position);
      const decl = declarationAt(code, offset);
      const target = decl ?? (getEditorSettings().quickDocs ? (() => { const d = docAt(code, offset); return d ? { offset: d.start, length: d.end - d.start } : null; })() : null);
      if (!target) return null;
      const s = model.getPositionAt(target.offset); const e = model.getPositionAt(target.offset + target.length);
      return [{ uri: model.uri, range: { startLineNumber: s.lineNumber, startColumn: s.column, endLineNumber: e.lineNumber, endColumn: e.column } }];
    },
  });
}

interface CodeEditorProps {
  code: string;
  onChange: (value: string) => void;
  practiceMode?: boolean;
}

const CodeEditor = ({ code, onChange, practiceMode = false }: CodeEditorProps) => {
  const { theme } = useTheme();
  const settings = useEditorSettings();
  const editorRef = useRef<any>(null);
  const [docStack, setDocStack] = useState<DocEntry[]>([]);
  const docOpenRef = useRef(false);
  docOpenRef.current = docStack.length > 0;

  useEffect(() => {
    let disposed = false;
    document.fonts.ready.then(() => {
      if (!disposed) editorRef.current?.updateOptions({ fontFamily: "'JetBrains Mono', monospace" });
    });
    return () => { disposed = true; editorRef.current = null; };
  }, []);

  const handleEditorDidMount: OnMount = (editor, monaco) => {
    editorRef.current = editor;
    registerJavaCompletions(monaco);
    document.fonts.ready.then(() => {
      if (editorRef.current === editor) {
        monaco.editor.remeasureFonts();
        editor.layout();
      }
    });

    const openDocAt = (position: any) => {
      const model = editor.getModel();
      if (!model || !position) return false;
      const d = docAt(model.getValue(), model.getOffsetAt(position));
      if (!d) return false;
      setDocStack([d]);
      return true;
    };

    // IntelliJ-style Ctrl + Click: your own symbols jump to their declaration, library symbols open documentation.
    editor.onMouseDown((e: any) => {
      if (!(e.event.ctrlKey || e.event.metaKey) || !e.event.leftButton || !e.target.position) return;
      if (!getEditorSettings().quickDocs) return;
      const model = editor.getModel();
      if (!model) return;
      const offset = model.getOffsetAt(e.target.position);
      if (declarationAt(model.getValue(), offset)) return;
      openDocAt(e.target.position);
    });
    editor.onKeyDown((e: any) => {
      if (e.keyCode === monaco.KeyCode.Escape && docOpenRef.current) setDocStack([]);
    });

    editor.addAction({
      id: 'java-quick-documentation',
      label: 'Show Documentation',
      keybindings: [monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyQ, monaco.KeyCode.F1],
      contextMenuOrder: 0,
      contextMenuGroupId: 'navigation',
      run: (ed: any) => { openDocAt(ed.getPosition()); },
    });

    // Add custom context menu actions
    editor.addAction({
      id: 'select-all-custom',
      label: 'Select All',
      contextMenuOrder: 1,
      contextMenuGroupId: 'navigation',
      run: () => {
        editor.setSelection(editor.getModel()?.getFullModelRange() || { startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 1 });
      },
    });

    editor.addAction({
      id: 'copy-all-custom',
      label: 'Copy All Code',
      contextMenuOrder: 2,
      contextMenuGroupId: 'navigation',
      run: () => {
        const fullCode = editor.getValue();
        navigator.clipboard.writeText(fullCode);
      },
    });

    editor.addAction({
      id: 'explain-ai-custom',
      label: '✨ Explain Selection with AI',
      contextMenuOrder: 3,
      contextMenuGroupId: 'navigation',
      run: (ed) => {
        const selection = ed.getSelection();
        const selectedText = ed.getModel()?.getValueInRange(selection || { startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 1 });
        if (selectedText) {
          window.dispatchEvent(new CustomEvent('trigger-explain', { detail: `Please explain this specific section of my code:\n\n${selectedText}` }));
        } else {
          window.dispatchEvent(new CustomEvent('trigger-explain', { detail: '__analyze__' }));
        }
      },
    });

    editor.addAction({
      id: 'find-bugs-custom',
      label: '🐛 Find Bugs in This Selection',
      contextMenuOrder: 4,
      contextMenuGroupId: 'navigation',
      run: (ed) => {
        const selection = ed.getSelection();
        const selectedText = ed.getModel()?.getValueInRange(selection || { startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 1 });
        if (selectedText) {
          window.dispatchEvent(new CustomEvent('trigger-explain', { detail: `__mistakes__\n(Focus on this section: ${selectedText})` }));
        } else {
          window.dispatchEvent(new CustomEvent('trigger-explain', { detail: '__mistakes__' }));
        }
      },
    });

    // Ensure global shortcuts work when editor is focused
    // Run Code: Ctrl + Enter
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true }));
    });

    // Save: Ctrl + S
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true }));
    });

    // Explain: Ctrl + Shift + E
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyMod.Shift | monaco.KeyCode.KeyE, () => {
      window.dispatchEvent(new CustomEvent('trigger-explain', { detail: '__analyze__' }));
    });

    // Run Tests: Ctrl + Shift + T
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyMod.Shift | monaco.KeyCode.KeyT, () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'T', ctrlKey: true, shiftKey: true, bubbles: true }));
    });
  };

  const openMember = (typeName: string, member: string) => {
    const d = docForMember(editorRef.current?.getValue() ?? code, typeName, member);
    if (d) setDocStack((st) => [...st, d]);
  };

  return (
    <div className="relative h-full w-full">
    <Editor
      height="100%"
      language="java"
      value={code}
      onChange={(v) => onChange(v || '')}
      onMount={handleEditorDidMount}
      theme={theme === 'dark' ? 'vs-dark' : 'vs'}
      options={{
        fontSize: settings.fontSize,
        fontFamily: "'JetBrains Mono', Consolas, 'Courier New', monospace",
        fontLigatures: false,
        letterSpacing: 0,
        lineHeight: Math.round(settings.fontSize * 1.6),
        automaticLayout: true,
        minimap: { enabled: settings.minimap, scale: 1, renderCharacters: false },
        lineNumbers: settings.lineNumbers ? 'on' : 'off',
        lineNumbersMinChars: 3,
        glyphMargin: false,
        folding: true,
        showFoldingControls: 'mouseover',
        autoClosingBrackets: settings.autoCloseBrackets ? 'languageDefined' : 'never',
        autoClosingQuotes: settings.autoCloseBrackets ? 'languageDefined' : 'never',
        autoClosingOvertype: 'always',
        autoClosingDelete: 'always',
        autoSurround: settings.autoCloseBrackets ? 'languageDefined' : 'never',
        autoIndent: 'full',
        tabSize: 4,
        insertSpaces: true,
        formatOnPaste: false,
        formatOnType: false,
        scrollBeyondLastLine: false,
        wordWrap: settings.wordWrap ? 'on' : 'off',
        padding: { top: 12, bottom: 12 },
        renderLineHighlight: 'all',
        renderWhitespace: 'selection',
        guides: { indentation: true, bracketPairs: 'active', highlightActiveIndentation: true },
        bracketPairColorization: { enabled: true },
        matchBrackets: 'always',
        stickyScroll: { enabled: settings.stickyScroll },
        smoothScrolling: true,
        cursorBlinking: 'smooth',
        cursorStyle: 'line',
        cursorWidth: 2,
        cursorSmoothCaretAnimation: 'on',
        mouseWheelZoom: true,
        scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10, useShadows: false },
        overviewRulerBorder: false,
        contextmenu: true,
        quickSuggestions: settings.suggestions || settings.liveTemplates ? { other: true, comments: false, strings: false } : false,
        suggestOnTriggerCharacters: settings.suggestions,
        wordBasedSuggestions: settings.suggestions ? 'currentDocument' : 'off',
        snippetSuggestions: settings.liveTemplates ? 'top' : 'none',
        suggest: { showWords: settings.suggestions, showKeywords: settings.suggestions, showSnippets: settings.liveTemplates, preview: true, insertMode: 'replace' },
        acceptSuggestionOnEnter: practiceMode ? 'smart' : 'on',
        acceptSuggestionOnCommitCharacter: false,
        tabCompletion: settings.liveTemplates ? 'on' : 'off',
        parameterHints: { enabled: settings.suggestions },
        hover: { enabled: settings.quickDocs, delay: 350, sticky: true },
        definitionLinkOpensInPeek: false,
        gotoLocation: { alternativeDefinitionCommand: '', multipleDefinitions: 'goto' },
      }}
    />
    {docStack.length > 0 && (
      <JavaDocPanel
        doc={docStack[docStack.length - 1]}
        canGoBack={docStack.length > 1}
        onBack={() => setDocStack((st) => st.slice(0, -1))}
        onClose={() => { setDocStack([]); editorRef.current?.focus(); }}
        onOpenMember={openMember}
      />
    )}
    </div>
  );
};

export default CodeEditor;
