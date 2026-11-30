/**
 * Lightweight Java "IntelliSense" for the Monaco editor: resolves the type of
 * an expression before a dot (System.out., list.get(0)., new StringBuilder().)
 * and returns members, hover docs, parameter hints and declarations.
 * Pure functions — no Monaco imports — so it can be unit tested.
 */
import { JAVA_API } from './java-api-data';

export interface ParamInfo { type: string; name: string }
export interface MemberInfo {
  kind: 'method' | 'field' | 'constructor';
  name: string;
  owner: string;
  isStatic: boolean;
  type: string; // return / field type ('' for constructors)
  params: ParamInfo[];
  doc: string;
  returnsDoc?: string;
}
export interface ClassInfo {
  name: string; simpleName: string; pkg: string; kind: 'class' | 'interface' | 'enum' | 'record';
  params: string[]; supers: string[]; doc: string; members: MemberInfo[]; user?: boolean; offset?: number;
}

const PRIMITIVES = new Set(['int', 'long', 'double', 'float', 'char', 'byte', 'short', 'boolean', 'void']);
const NOT_TYPES = new Set(['return', 'new', 'else', 'throw', 'case', 'package', 'import', 'yield', 'instanceof', 'extends', 'implements', 'throws', 'class', 'interface', 'enum', 'record', 'assert', 'goto', 'do', 'if', 'for', 'while', 'switch', 'try', 'catch', 'finally', 'break', 'continue', 'default', 'public', 'private', 'protected', 'static', 'abstract', 'synchronized', 'this', 'super']);

// ───────────── catalogue ─────────────
function splitTop(s: string, sep = ','): string[] {
  const out: string[] = []; let depth = 0; let cur = '';
  for (const ch of s) {
    if (ch === '<' || ch === '(' || ch === '[') depth++;
    else if (ch === '>' || ch === ')' || ch === ']') depth--;
    if (ch === sep && depth === 0) { out.push(cur); cur = ''; } else cur += ch;
  }
  if (cur.trim()) out.push(cur);
  return out.map((x) => x.trim()).filter(Boolean);
}

function parseParams(s: string): ParamInfo[] {
  return splitTop(s).map((p) => {
    const clean = p.replace(/@\w+\s*/g, '').replace(/\bfinal\s+/g, '').trim();
    const m = clean.match(/^(.*?)\s*([\w$]+)$/);
    return m && m[1] ? { type: m[1].trim(), name: m[2] } : { type: clean, name: '' };
  });
}

function parseMember(owner: string, spec: string): MemberInfo | null {
  const [sigRaw, doc = '', returnsDoc] = spec.split(' | ');
  let sig = sigRaw.trim();
  let isStatic = false;
  if (sig.startsWith('static ')) { isStatic = true; sig = sig.slice(7).trim(); }
  if (sig.startsWith('<')) { const end = matchForward(sig, 0, '<', '>'); sig = sig.slice(end + 1).trim(); }
  const ctor = sig.match(/^new\((.*)\)$/);
  if (ctor) return { kind: 'constructor', name: owner.split('.').pop()!, owner, isStatic: false, type: '', params: parseParams(ctor[1]), doc, returnsDoc };
  const meth = sig.match(/^(.+?)\s+([\w$]+)\((.*)\)$/);
  if (meth) return { kind: 'method', name: meth[2], owner, isStatic, type: meth[1].trim(), params: parseParams(meth[3]), doc, returnsDoc };
  const field = sig.match(/^(.+?)\s+([\w$]+)$/);
  if (field) return { kind: 'field', name: field[2], owner, isStatic, type: field[1].trim(), params: [], doc, returnsDoc };
  return null;
}

function matchForward(s: string, i: number, open: string, close: string): number {
  let d = 0;
  for (let j = i; j < s.length; j++) { if (s[j] === open) d++; else if (s[j] === close && --d === 0) return j; }
  return s.length - 1;
}

export const LIBRARY = new Map<string, ClassInfo>();
for (const c of JAVA_API) {
  LIBRARY.set(c.name, {
    name: c.name, simpleName: c.name.split('.').pop()!, pkg: c.pkg, kind: c.kind ?? 'class', params: c.params ?? [],
    supers: c.supers ?? [], doc: c.doc, members: c.members.map((m) => parseMember(c.name, m)).filter(Boolean) as MemberInfo[],
  });
}
export const PACKAGES = new Set<string>();
for (const c of LIBRARY.values()) { const parts = c.pkg.split('.'); for (let i = 1; i <= parts.length; i++) PACKAGES.add(parts.slice(0, i).join('.')); }
export const LIBRARY_CLASS_NAMES = [...LIBRARY.values()].filter((c) => !c.name.includes('.')).map((c) => c.name);

// ───────────── types ─────────────
export interface TypeRef { base: string; args: string[]; dims: number }
export function parseType(raw: string): TypeRef {
  let s = raw.trim().replace(/^\?\s*(extends|super)\s+/, '');
  if (s === '?') s = 'Object';
  let dims = 0;
  while (/(\[\s*\]|\.\.\.)$/.test(s)) { dims++; s = s.replace(/(\[\s*\]|\.\.\.)$/, '').trim(); }
  const lt = s.indexOf('<');
  if (lt < 0) return { base: s.replace(/^java\.\w+(\.\w+)*\.(?=[A-Z])/, ''), args: [], dims };
  const gt = s.lastIndexOf('>');
  return { base: s.slice(0, lt).trim().replace(/^java\.\w+(\.\w+)*\.(?=[A-Z])/, ''), args: splitTop(s.slice(lt + 1, gt)), dims };
}
export function formatType(t: TypeRef): string {
  return t.base + (t.args.length ? `<${t.args.join(', ')}>` : '') + '[]'.repeat(t.dims);
}
function substitute(type: string, map: Record<string, string>): string {
  const keys = Object.keys(map);
  if (!keys.length) return type;
  return type.replace(new RegExp(`\\b(${keys.join('|')})\\b`, 'g'), (k) => map[k]);
}

// ───────────── user code analysis ─────────────
interface VarDecl { name: string; type: string; offset: number; init?: string }
export interface CodeModel { classes: Map<string, ClassInfo>; vars: VarDecl[]; code: string }

function stripCommentsAndStrings(code: string): string {
  // Replace comments and string contents with spaces, keeping offsets stable.
  return code
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/\/\/[^\n]*/g, (m) => ' '.repeat(m.length))
    .replace(/"(?:[^"\\\n]|\\.)*"/g, (m) => '"' + ' '.repeat(Math.max(0, m.length - 2)) + (m.length > 1 ? '"' : ''))
    .replace(/'(?:[^'\\\n]|\\.)*'/g, (m) => "'" + ' '.repeat(Math.max(0, m.length - 2)) + (m.length > 1 ? "'" : ''));
}

function flattenBlocks(body: string): string {
  // Blank out everything inside nested braces so only top-level declarations remain.
  let out = ''; let depth = 0;
  for (const ch of body) {
    if (ch === '{') { depth++; out += depth === 1 ? '{' : ' '; continue; }
    if (ch === '}') { out += depth === 1 ? '}' : ' '; depth--; continue; }
    out += depth > 0 ? (ch === '\n' ? '\n' : ' ') : ch;
  }
  return out;
}

const cache = { code: '', model: null as CodeModel | null };
export function analyzeCode(code: string): CodeModel {
  if (cache.code === code && cache.model) return cache.model;
  const clean = stripCommentsAndStrings(code);
  const classes = new Map<string, ClassInfo>();
  const classRe = /\b(class|interface|enum|record)\s+([A-Za-z_$][\w$]*)\s*(<[^{]*?>)?\s*(\([^)]*\))?([^{;]*)\{/g;
  let m: RegExpExecArray | null;
  while ((m = classRe.exec(clean))) {
    const [, kind, name, generics, recordParams, heritage] = m;
    const bodyStart = m.index + m[0].length;
    let depth = 1; let j = bodyStart;
    for (; j < clean.length && depth > 0; j++) { if (clean[j] === '{') depth++; else if (clean[j] === '}') depth--; }
    const body = flattenBlocks(clean.slice(bodyStart, j - 1));
    const members: MemberInfo[] = [];
    if (recordParams) for (const p of parseParams(recordParams.slice(1, -1))) {
      members.push({ kind: 'field', name: p.name, owner: name, isStatic: false, type: p.type, params: [], doc: 'Record component.' });
      members.push({ kind: 'method', name: p.name, owner: name, isStatic: false, type: p.type, params: [], doc: 'Accessor for the record component.' });
    }
    const methRe = /((?:\b(?:public|private|protected|static|final|abstract|synchronized|default)\s+)*)(?:<[^>]+>\s+)?([\w$.]+(?:\s*<[^(){};=]*>)?(?:\s*\[\s*\])*)\s+([\w$]+)\s*\(([^)]*)\)\s*(?:throws\s+[\w$.,\s]+)?[{;]/g;
    let mm: RegExpExecArray | null;
    while ((mm = methRe.exec(body))) {
      if (NOT_TYPES.has(mm[2])) continue;
      members.push({ kind: 'method', name: mm[3], owner: name, isStatic: /\bstatic\b/.test(mm[1]), type: mm[2].replace(/\s+/g, ''), params: parseParams(mm[4]), doc: '' });
      (members[members.length - 1] as any).offset = bodyStart + mm.index + mm[0].search(new RegExp(`\\b${mm[3]}\\s*\\(`));
    }
    const ctorRe = new RegExp(`(?:\\b(?:public|private|protected)\\s+)?\\b${name}\\s*\\(([^)]*)\\)\\s*\\{`, 'g');
    while ((mm = ctorRe.exec(body))) members.push({ kind: 'constructor', name, owner: name, isStatic: false, type: '', params: parseParams(mm[1]), doc: '' });
    const fieldRe = /((?:\b(?:public|private|protected|static|final|transient|volatile)\s+)*)([\w$.]+(?:\s*<[^(){};=]*>)?(?:\s*\[\s*\])*)\s+([\w$]+)\s*(?:=[^;]*)?;/g;
    while ((mm = fieldRe.exec(body))) {
      if (NOT_TYPES.has(mm[2])) continue;
      members.push({ kind: 'field', name: mm[3], owner: name, isStatic: /\bstatic\b/.test(mm[1]), type: mm[2].replace(/\s+/g, ''), params: [], doc: '' });
      (members[members.length - 1] as any).offset = bodyStart + mm.index + mm[0].lastIndexOf(mm[3]);
    }
    if (kind === 'enum') {
      const constants = body.split(/[;{}]/)[0];
      for (const c of constants.split(',')) { const id = c.trim().match(/^([A-Z_$][\w$]*)/); if (id) members.push({ kind: 'field', name: id[1], owner: name, isStatic: true, type: name, params: [], doc: 'Enum constant.' }); }
      members.push({ kind: 'method', name: 'values', owner: name, isStatic: true, type: `${name}[]`, params: [], doc: 'All constants in declaration order.' });
      members.push({ kind: 'method', name: 'ordinal', owner: name, isStatic: false, type: 'int', params: [], doc: 'Position of this constant.' });
      members.push({ kind: 'method', name: 'name', owner: name, isStatic: false, type: 'String', params: [], doc: 'Name of this constant.' });
    }
    const supers: string[] = [];
    const ext = heritage.match(/extends\s+([\w$.<>,\s]+?)(?=\s+implements|$)/); if (ext) supers.push(...splitTop(ext[1]));
    const imp = heritage.match(/implements\s+([\w$.<>,\s]+)$/); if (imp) supers.push(...splitTop(imp[1]));
    classes.set(name, {
      name, simpleName: name, pkg: '', kind: kind as ClassInfo['kind'], params: generics ? splitTop(generics.slice(1, -1)).map((g) => g.split(/\s/)[0]) : [],
      supers, doc: '', members, user: true, offset: m.index + m[0].indexOf(name),
    });
  }

  const vars: VarDecl[] = [];
  const varRe = /(^|[;{}(,]|\bfinal|\bfor\s*\()\s*([A-Za-z_$][\w$.]*(?:\s*<[^;=(){}]*?>)?(?:\s*\[\s*\])*)\s+([a-zA-Z_$][\w$]*)\s*(=|;|,|:|\))/g;
  while ((m = varRe.exec(clean))) {
    const type = m[2].replace(/\s+/g, '');
    if (NOT_TYPES.has(type) || PRIMITIVES.has(m[3])) continue;
    const nameOffset = m.index + m[0].lastIndexOf(m[3]);
    let init: string | undefined;
    if (m[4] === '=') { const rest = code.slice(m.index + m[0].length); const end = rest.search(/;/); init = rest.slice(0, end < 0 ? 200 : end).trim(); }
    vars.push({ name: m[3], type, offset: nameOffset, init });
    varRe.lastIndex = m.index + m[0].length - 1; // allow `int a, b` and `(int a, int b)`
  }
  const model = { classes, vars, code };
  cache.code = code; cache.model = model;
  return model;
}

function classInfo(model: CodeModel, name: string): ClassInfo | undefined {
  return model.classes.get(name) ?? LIBRARY.get(name);
}

function enclosingClass(model: CodeModel, offset: number): ClassInfo | undefined {
  let best: ClassInfo | undefined;
  for (const c of model.classes.values()) if ((c.offset ?? 0) < offset && (!best || (c.offset ?? 0) > (best.offset ?? 0))) best = c;
  return best;
}

function findVar(model: CodeModel, name: string, offset: number, depth = 0): string | undefined {
  const all = model.vars.filter((v) => v.name === name);
  if (!all.length) return undefined;
  const before = all.filter((v) => v.offset <= offset);
  const best = before.length ? before[before.length - 1] : all[0];
  if (best.type === 'var' && best.init && depth < 3) {
    const ctx = resolveExpression(model, best.init, best.offset, depth + 1);
    return ctx && ctx.kind === 'type' && !ctx.isStatic ? ctx.type : undefined;
  }
  return best.type;
}

// ───────────── members of a type ─────────────
export function membersOf(model: CodeModel, typeStr: string, seen = new Set<string>()): MemberInfo[] {
  const t = parseType(typeStr);
  if (t.dims > 0) {
    return [
      { kind: 'field', name: 'length', owner: 'array', isStatic: false, type: 'int', params: [], doc: 'The number of elements in the array.', returnsDoc: 'the array length' },
      { kind: 'method', name: 'clone', owner: 'array', isStatic: false, type: typeStr, params: [], doc: 'A shallow copy of the array.', returnsDoc: 'the copy' },
      ...membersOf(model, 'Object', seen),
    ];
  }
  if (PRIMITIVES.has(t.base) || seen.has(t.base)) return [];
  seen.add(t.base);
  const cls = classInfo(model, t.base);
  if (!cls) return [];
  const map: Record<string, string> = {};
  cls.params.forEach((p, i) => { map[p] = t.args[i] ?? 'Object'; });
  const out: MemberInfo[] = cls.members.map((mem) => ({ ...mem, type: substitute(mem.type, map), params: mem.params.map((p) => ({ ...p, type: substitute(p.type, map) })) }));
  const supers = [...cls.supers];
  if (cls.name !== 'Object' && !supers.length) supers.push('Object');
  for (const s of supers) {
    for (const inherited of membersOf(model, substitute(s, map), seen)) {
      if (inherited.kind === 'constructor') continue;
      const sig = inherited.name + '(' + inherited.params.map((p) => p.type).join(',');
      if (!out.some((o) => o.kind === inherited.kind && o.name + '(' + o.params.map((p) => p.type).join(',') === sig)) out.push(inherited);
    }
  }
  return out;
}

// ───────────── expression chains ─────────────
type Seg = { kind: 'id' | 'call' | 'new' | 'string' | 'char' | 'index'; name: string };

export function parseChain(src: string): Seg[] | null {
  let i = src.length - 1;
  const segs: Seg[] = [];
  const ws = () => { while (i >= 0 && /\s/.test(src[i])) i--; };
  const back = (open: string, close: string) => { let d = 0; for (; i >= 0; i--) { if (src[i] === close) d++; else if (src[i] === open && --d === 0) return true; } return false; };
  const ident = () => { const end = i; while (i >= 0 && /[\w$]/.test(src[i])) i--; return src.slice(i + 1, end + 1); };
  for (;;) {
    ws();
    if (i < 0) return null;
    const idx: Seg[] = [];
    while (src[i] === ']') { if (!back('[', ']')) return null; i--; ws(); idx.push({ kind: 'index', name: '[]' }); }
    if (src[i] === ')') {
      if (!back('(', ')')) return null;
      i--; ws();
      let generic = '';
      if (src[i] === '>') { const end = i; if (!back('<', '>')) return null; generic = src.slice(i, end + 1); i--; ws(); }
      const name = ident();
      if (!name || /^\d/.test(name)) return null;
      const save = i; ws();
      if (src.slice(i - 2, i + 1) === 'new' && (i - 3 < 0 || !/[\w$.]/.test(src[i - 3]))) {
        segs.push(...idx, { kind: 'new', name: name + (generic === '<>' ? '' : generic) });
        return segs.reverse();
      }
      i = save;
      segs.push(...idx, { kind: 'call', name });
    } else if (src[i] === '"') {
      i--; while (i >= 0 && !(src[i] === '"' && src[i - 1] !== '\\')) i--;
      if (i < 0) return null;
      segs.push(...idx, { kind: 'string', name: 'String' });
      return segs.reverse();
    } else if (src[i] === "'") {
      segs.push(...idx, { kind: 'char', name: 'char' });
      return segs.reverse();
    } else {
      const name = ident();
      if (!name || /^\d/.test(name)) return null;
      segs.push(...idx, { kind: 'id', name });
    }
    ws();
    if (src[i] === '.') { i--; continue; }
    return segs.reverse();
  }
}

export type Ctx = { kind: 'type'; type: string; isStatic: boolean } | { kind: 'package'; pkg: string };

function pickMember(model: CodeModel, type: string, name: string, kind: 'method' | 'field', isStatic: boolean): MemberInfo | undefined {
  const all = membersOf(model, type).filter((m) => m.name === name && m.kind === kind);
  return all.find((m) => m.isStatic === isStatic) ?? all[0];
}

export function resolveSegments(model: CodeModel, segs: Seg[], offset: number, depth = 0): Ctx | null {
  let ctx: Ctx | null = rootContext(model, segs[0], offset, depth);
  for (let i = 1; i < segs.length && ctx; i++) ctx = stepContext(model, ctx, segs[i]);
  return ctx;
}

function rootContext(model: CodeModel, seg: Seg, offset: number, depth: number): Ctx | null {
  if (!seg) return null;
  if (seg.kind === 'string') return { kind: 'type', type: 'String', isStatic: false };
  if (seg.kind === 'char') return { kind: 'type', type: 'char', isStatic: false };
  if (seg.kind === 'new') return { kind: 'type', type: seg.name, isStatic: false };
  const own = enclosingClass(model, offset);
  if (seg.kind === 'call') {
    const m = (own && pickMember(model, own.name, seg.name, 'method', false)) || [...model.classes.values()].flatMap((c) => c.members).find((x) => x.kind === 'method' && x.name === seg.name);
    return m ? { kind: 'type', type: m.type, isStatic: false } : null;
  }
  if (seg.kind !== 'id') return null;
  if (seg.name === 'this') return own ? { kind: 'type', type: own.name, isStatic: false } : null;
  if (seg.name === 'super') return own?.supers[0] ? { kind: 'type', type: own.supers[0], isStatic: false } : null;
  const v = findVar(model, seg.name, offset, depth);
  if (v) return { kind: 'type', type: v, isStatic: false };
  const f = own && pickMember(model, own.name, seg.name, 'field', false);
  if (f) return { kind: 'type', type: f.type, isStatic: false };
  if (classInfo(model, seg.name)) return { kind: 'type', type: seg.name, isStatic: true };
  if (PACKAGES.has(seg.name)) return { kind: 'package', pkg: seg.name };
  return null;
}

function stepContext(model: CodeModel, cur: Ctx, seg: Seg): Ctx | null {
  if (cur.kind === 'package') {
    const sub = `${cur.pkg}.${seg.name}`;
    if (PACKAGES.has(sub)) return { kind: 'package', pkg: sub };
    const cls = [...LIBRARY.values()].find((c) => c.pkg === cur.pkg && c.name === seg.name);
    return cls ? { kind: 'type', type: cls.name, isStatic: true } : null;
  }
  if (seg.kind === 'index') {
    const t = parseType(cur.type);
    return t.dims > 0 ? { kind: 'type', type: formatType({ ...t, dims: t.dims - 1 }), isStatic: false } : null;
  }
  if (seg.kind === 'id') {
    const nested = `${parseType(cur.type).base}.${seg.name}`;
    if (cur.isStatic && classInfo(model, nested)) return { kind: 'type', type: nested, isStatic: true };
    const f = pickMember(model, cur.type, seg.name, 'field', cur.isStatic);
    return f ? { kind: 'type', type: f.type, isStatic: false } : null;
  }
  if (seg.kind === 'call') {
    const m = pickMember(model, cur.type, seg.name, 'method', cur.isStatic);
    return m ? { kind: 'type', type: m.type, isStatic: false } : null;
  }
  return null;
}

export function resolveExpression(model: CodeModel, expr: string, offset: number, depth = 0): Ctx | null {
  const segs = parseChain(expr);
  return segs ? resolveSegments(model, segs, offset, depth) : null;
}

// ───────────── completions ─────────────
export interface CompletionData {
  label: string; kind: 'method' | 'field' | 'class' | 'package' | 'constructor' | 'variable' | 'enum';
  insertText: string; snippet: boolean; detail?: string; description?: string; documentation?: string; sortText: string;
  importLine?: string;
}

export const paramList = (m: MemberInfo) => m.params.map((p) => `${p.type} ${p.name}`.trim()).join(', ');

export function insideCommentOrString(code: string, offset: number): boolean {
  let state: 'code' | 'line' | 'block' | 'str' | 'chr' = 'code';
  for (let i = 0; i < offset && i < code.length; i++) {
    const c = code[i]; const n = code[i + 1];
    if (state === 'code') {
      if (c === '/' && n === '/') { state = 'line'; i++; }
      else if (c === '/' && n === '*') { state = 'block'; i++; }
      else if (c === '"') state = 'str';
      else if (c === "'") state = 'chr';
    } else if (state === 'line') { if (c === '\n') state = 'code'; }
    else if (state === 'block') { if (c === '*' && n === '/') { state = 'code'; i++; } }
    else if (c === '\\') i++;
    else if ((state === 'str' && c === '"') || (state === 'chr' && c === "'") || c === '\n') state = 'code';
  }
  return state !== 'code';
}

/** Member completions after a dot. Returns null when the cursor is not right after `expr.` */
export function memberCompletionsAt(code: string, offset: number): { items: CompletionData[]; prefix: string } | null {
  const before = code.slice(0, offset);
  const pm = before.match(/([\w$]*)$/)!;
  const prefix = pm[1];
  const dot = before.length - prefix.length - 1;
  if (before[dot] !== '.') return null;
  if (insideCommentOrString(code, dot)) return { items: [], prefix };
  const model = analyzeCode(code);
  const exprText = before.slice(Math.max(0, dot - 600), dot);
  const importMatch = before.slice(before.lastIndexOf('\n') + 1).match(/^\s*import\s+(static\s+)?([\w.]+)\.[\w$]*$/);
  const ctx = importMatch ? resolveImportPath(importMatch[2]) : resolveExpression(model, exprText, dot);
  if (!ctx) return { items: [], prefix };
  if (ctx.kind === 'package') {
    const items: CompletionData[] = [];
    for (const p of PACKAGES) if (p.startsWith(ctx.pkg + '.') && !p.slice(ctx.pkg.length + 1).includes('.')) {
      const n = p.slice(ctx.pkg.length + 1); items.push({ label: n, kind: 'package', insertText: n, snippet: false, detail: p, sortText: '1' + n });
    }
    for (const c of LIBRARY.values()) if (c.pkg === ctx.pkg && !c.name.includes('.')) items.push({ label: c.name, kind: c.kind === 'interface' ? 'class' : 'class', insertText: c.name, snippet: false, description: c.pkg, documentation: c.doc, sortText: '0' + c.name });
    if (importMatch) items.push({ label: '*', kind: 'package', insertText: '*', snippet: false, detail: `every class in ${ctx.pkg}`, sortText: '2*' });
    return { items, prefix };
  }
  const t = parseType(ctx.type);
  const items: CompletionData[] = [];
  if (ctx.isStatic) {
    for (const c of LIBRARY.values()) if (c.name.startsWith(t.base + '.')) { const n = c.name.slice(t.base.length + 1); items.push({ label: n, kind: 'class', insertText: n, snippet: false, documentation: c.doc, sortText: '0' + n }); }
  }
  const members = membersOf(model, ctx.type).filter((m) => m.kind !== 'constructor' && (ctx.isStatic ? m.isStatic : true));
  members.forEach((m, idx) => {
    const order = String(idx).padStart(3, '0');
    if (m.kind === 'field') items.push({ label: m.name, kind: m.isStatic && /^[A-Z_]+$/.test(m.name) ? 'enum' : 'field', insertText: m.name, snippet: false, description: m.type, documentation: m.doc, sortText: (m.owner === t.base ? '0' : '1') + order });
    else items.push({ label: m.name, kind: 'method', insertText: m.params.length ? `${m.name}($0)` : `${m.name}()`, snippet: true, detail: `(${paramList(m)})`, description: m.type, documentation: m.doc, sortText: (m.owner === t.base || m.owner === 'array' ? '0' : '1') + order });
  });
  return { items, prefix };
}

function resolveImportPath(path: string): Ctx | null {
  if (PACKAGES.has(path)) return { kind: 'package', pkg: path };
  const cls = [...LIBRARY.values()].find((c) => `${c.pkg}.${c.name}` === path);
  return cls ? { kind: 'type', type: cls.name, isStatic: true } : null;
}

/** Whether using `className` requires adding an import, and the line to add. */
export function importFor(code: string, className: string): string | null {
  const cls = LIBRARY.get(className);
  if (!cls || cls.pkg === 'java.lang' || analyzeCode(code).classes.has(className)) return null;
  const esc = cls.pkg.replace(/\./g, '\\.');
  if (new RegExp(`^\\s*import\\s+${esc}\\.(\\*|${className})\\s*;`, 'm').test(code)) return null;
  return `import ${cls.pkg}.${className};`;
}

/** Variables, user classes and methods, and library classes for plain (non-dot) completion. */
export function identifierCompletions(code: string, offset: number): CompletionData[] {
  const model = analyzeCode(code);
  const items: CompletionData[] = [];
  const seen = new Set<string>();
  for (const v of model.vars) if (!seen.has(v.name)) { seen.add(v.name); items.push({ label: v.name, kind: 'variable', insertText: v.name, snippet: false, description: findVar(model, v.name, offset) ?? v.type, sortText: '0' + v.name }); }
  for (const c of model.classes.values()) {
    if (!seen.has(c.name)) { seen.add(c.name); items.push({ label: c.name, kind: 'class', insertText: c.name, snippet: false, description: 'your class', sortText: '1' + c.name }); }
    for (const m of c.members) if (m.kind === 'method' && !seen.has(m.name)) { seen.add(m.name); items.push({ label: m.name, kind: 'method', insertText: m.params.length ? `${m.name}($0)` : `${m.name}()`, snippet: true, detail: `(${paramList(m)})`, description: m.type, sortText: '1' + m.name }); }
  }
  for (const name of LIBRARY_CLASS_NAMES) if (!seen.has(name)) {
    const c = LIBRARY.get(name)!;
    items.push({ label: name, kind: 'class', insertText: name, snippet: false, description: c.pkg, documentation: c.doc, sortText: '3' + name, importLine: importFor(code, name) ?? undefined });
  }
  return items;
}

// ───────────── documentation ─────────────
export interface DocSignature { text: string; params: ParamInfo[]; returnType?: string; doc: string; returnsDoc?: string; isStatic?: boolean }
export interface DocEntry {
  kind: 'class' | 'interface' | 'enum' | 'record' | 'method' | 'field' | 'constructor' | 'variable' | 'package';
  name: string; owner?: string; pkg?: string; doc: string; signatures: DocSignature[];
  members?: { name: string; detail: string; isStatic: boolean; kind: string }[];
  userDefined?: boolean; declarationOffset?: number;
}

const memberSig = (m: MemberInfo): DocSignature => ({
  text: m.kind === 'constructor' ? `${m.name}(${paramList(m)})` : m.kind === 'field' ? `${m.isStatic ? 'static ' : ''}${m.type} ${m.name}` : `${m.isStatic ? 'static ' : ''}${m.type} ${m.name}(${paramList(m)})`,
  params: m.params, returnType: m.kind === 'method' ? m.type : undefined, doc: m.doc, returnsDoc: m.returnsDoc, isStatic: m.isStatic,
});

function classDoc(model: CodeModel, cls: ClassInfo): DocEntry {
  const members = membersOf(model, cls.name + (cls.params.length ? `<${cls.params.join(', ')}>` : ''));
  return {
    kind: cls.kind, name: cls.name, pkg: cls.pkg || undefined, doc: cls.doc || (cls.user ? 'Declared in your code.' : ''), userDefined: cls.user, declarationOffset: cls.offset,
    signatures: [{ text: `${cls.kind} ${cls.name}${cls.params.length ? `<${cls.params.join(', ')}>` : ''}${cls.supers.length ? ` ${cls.kind === 'interface' ? 'extends' : 'implements'} ${cls.supers.join(', ')}` : ''}`, params: [], doc: '' }],
    members: members.filter((m) => m.owner !== 'Object' || cls.name === 'Object').map((m) => ({ name: m.kind === 'constructor' ? `new ${m.name}` : m.name, detail: m.kind === 'field' ? m.type : `(${paramList(m)})${m.type ? ' → ' + m.type : ''}`, isStatic: m.isStatic, kind: m.kind })),
  };
}

function wordAt(code: string, offset: number): { word: string; start: number; end: number } | null {
  let s = offset; let e = offset;
  while (s > 0 && /[\w$]/.test(code[s - 1])) s--;
  while (e < code.length && /[\w$]/.test(code[e])) e++;
  if (s === e) return null;
  return { word: code.slice(s, e), start: s, end: e };
}

/** Documentation for the symbol at offset (hover, Ctrl+Click, quick docs). */
export function docAt(code: string, offset: number): (DocEntry & { start: number; end: number }) | null {
  const w = wordAt(code, offset);
  if (!w || /^\d/.test(w.word) || insideCommentOrString(code, w.start)) return null;
  const model = analyzeCode(code);
  const after = code.slice(w.end).match(/^\s*(\(|<)?/)!;
  const isCall = after[1] === '(' || after[1] === '<';
  let k = w.start - 1; while (k >= 0 && /\s/.test(code[k])) k--;
  const wrap = (d: DocEntry | null) => (d ? { ...d, start: w.start, end: w.end } : null);
  if (code[k] === '.') {
    const ctx = resolveExpression(model, code.slice(Math.max(0, k - 600), k), k);
    if (!ctx) return null;
    if (ctx.kind === 'package') {
      const sub = `${ctx.pkg}.${w.word}`;
      if (PACKAGES.has(sub)) return wrap({ kind: 'package', name: sub, doc: `Package ${sub}`, signatures: [] });
      const cls = [...LIBRARY.values()].find((c) => c.pkg === ctx.pkg && c.name === w.word);
      return wrap(cls ? classDoc(model, cls) : null);
    }
    const nested = ctx.isStatic ? classInfo(model, `${parseType(ctx.type).base}.${w.word}`) : undefined;
    if (nested) return wrap(classDoc(model, nested));
    const all = membersOf(model, ctx.type).filter((m) => m.name === w.word && m.kind !== 'constructor');
    const chosen = all.filter((m) => (isCall ? m.kind === 'method' : m.kind === 'field'));
    const list = chosen.length ? chosen : all;
    if (!list.length) return null;
    const first = list[0];
    const userCls = model.classes.get(first.owner);
    return wrap({ kind: first.kind, name: first.name, owner: first.owner, pkg: LIBRARY.get(first.owner)?.pkg, doc: first.doc, signatures: list.map(memberSig), userDefined: !!userCls, declarationOffset: (first as any).offset });
  }
  const prev = code.slice(0, w.start).match(/\bnew\s+$/);
  if (prev) {
    const cls = classInfo(model, w.word);
    if (!cls) return null;
    const ctors = cls.members.filter((m) => m.kind === 'constructor');
    return wrap({ kind: 'constructor', name: cls.name, owner: cls.name, pkg: cls.pkg || undefined, doc: cls.doc, signatures: ctors.length ? ctors.map(memberSig) : [{ text: `${cls.name}()`, params: [], doc: 'Default constructor.' }], userDefined: cls.user, declarationOffset: cls.offset });
  }
  const varType = findVar(model, w.word, w.start);
  if (varType) {
    const decl = model.vars.filter((v) => v.name === w.word).sort((a, b) => Math.abs(a.offset - w.start) - Math.abs(b.offset - w.start))[0];
    const vt = parseType(varType);
    const typeCls = classInfo(model, vt.base);
    return wrap({ kind: 'variable', name: w.word, doc: typeCls?.doc ? `Type ${formatType(vt)}: ${typeCls.doc}` : '', signatures: [{ text: `${varType} ${w.word}`, params: [], doc: '' }], userDefined: true, declarationOffset: decl?.offset });
  }
  const own = enclosingClass(model, w.start);
  const ownMembers = own ? own.members.filter((m) => m.name === w.word && m.kind !== 'constructor') : [];
  if (ownMembers.length) return wrap({ kind: ownMembers[0].kind, name: w.word, owner: own!.name, doc: ownMembers[0].doc || 'Declared in your code.', signatures: ownMembers.map(memberSig), userDefined: true, declarationOffset: (ownMembers[0] as any).offset });
  const cls = classInfo(model, w.word);
  if (cls) return wrap(classDoc(model, cls));
  return null;
}

/** Offset of the declaration for a symbol declared in the user's own code. */
export function declarationAt(code: string, offset: number): { offset: number; length: number } | null {
  const d = docAt(code, offset);
  if (!d || !d.userDefined || d.declarationOffset == null || d.declarationOffset === d.start) return null;
  return { offset: d.declarationOffset, length: d.name.length };
}

// ───────────── signature help ─────────────
export function signatureHelpAt(code: string, offset: number): { signatures: DocSignature[]; activeSignature: number; activeParameter: number; name: string } | null {
  const clean = stripCommentsAndStrings(code.slice(0, offset));
  let depth = 0; let commas = 0; let i = clean.length - 1;
  for (; i >= 0; i--) {
    const ch = clean[i];
    if (ch === ')' || ch === ']' || ch === '}') depth++;
    else if (ch === '(' || ch === '[' || ch === '{') { if (depth === 0) break; depth--; }
    else if (ch === ',' && depth === 0) commas++;
    else if (ch === ';' && depth === 0) return null;
  }
  if (i < 0 || clean[i] !== '(') return null;
  let j = i - 1; while (j >= 0 && /\s/.test(clean[j])) j--;
  if (clean[j] === '>') { let d = 0; for (; j >= 0; j--) { if (clean[j] === '>') d++; else if (clean[j] === '<' && --d === 0) break; } j--; while (j >= 0 && /\s/.test(clean[j])) j--; }
  const end = j + 1; while (j >= 0 && /[\w$]/.test(clean[j])) j--;
  const name = clean.slice(j + 1, end);
  if (!name || /^(if|for|while|switch|catch|return|synchronized)$/.test(name)) return null;
  const model = analyzeCode(code);
  let k = j; while (k >= 0 && /\s/.test(clean[k])) k--;
  let members: MemberInfo[] = [];
  if (/\bnew\s*$/.test(clean.slice(0, j + 1))) {
    const cls = classInfo(model, name);
    members = cls ? cls.members.filter((m) => m.kind === 'constructor') : [];
  } else if (clean[k] === '.') {
    const ctx = resolveExpression(model, code.slice(Math.max(0, k - 600), k), k);
    if (ctx && ctx.kind === 'type') members = membersOf(model, ctx.type).filter((m) => m.kind === 'method' && m.name === name);
  } else {
    const own = enclosingClass(model, i);
    members = own ? membersOf(model, own.name).filter((m) => m.kind === 'method' && m.name === name) : [];
  }
  if (!members.length) return null;
  const signatures = members.map(memberSig);
  let activeSignature = signatures.findIndex((s) => s.params.length > commas || s.params.some((p) => p.type.endsWith('...')));
  if (activeSignature < 0) activeSignature = 0;
  return { signatures, activeSignature, activeParameter: commas, name };
}

/** Markdown for Monaco hover cards. */
export function docToMarkdown(d: DocEntry): string {
  const parts: string[] = [];
  const where = [d.pkg, d.owner && d.owner !== d.name ? d.owner : ''].filter(Boolean).join(' · ');
  if (where) parts.push(`*${where}*`);
  const sigs = d.signatures.slice(0, 4);
  if (sigs.length) parts.push('```java\n' + sigs.map((s) => s.text).join('\n') + (d.signatures.length > 4 ? `\n// +${d.signatures.length - 4} more overloads` : '') + '\n```');
  const s0 = d.signatures[0];
  const doc = s0?.doc || d.doc;
  if (doc) parts.push(doc);
  if (s0?.params.length) parts.push('**Parameters**\n\n' + s0.params.map((p) => `- \`${p.name}\` — ${p.type}`).join('\n'));
  if (s0?.returnType && s0.returnType !== 'void') parts.push(`**Returns** \`${s0.returnType}\`${s0.returnsDoc ? ' — ' + s0.returnsDoc : ''}`);
  if (!d.userDefined || d.kind === 'class') parts.push('_Ctrl + Click for full documentation_');
  return parts.join('\n\n');
}

/** Documentation for one member of a type, used when clicking a member in the docs panel. */
export function docForMember(code: string, typeName: string, memberName: string): DocEntry | null {
  const model = analyzeCode(code);
  if (memberName.startsWith('new ')) {
    const cls = classInfo(model, typeName);
    const ctors = cls?.members.filter((m) => m.kind === 'constructor') ?? [];
    return cls && ctors.length ? { kind: 'constructor', name: cls.name, owner: cls.name, pkg: cls.pkg || undefined, doc: cls.doc, signatures: ctors.map(memberSig) } : null;
  }
  const list = membersOf(model, typeName).filter((m) => m.name === memberName && m.kind !== 'constructor');
  if (!list.length) return null;
  const f = list[0];
  return { kind: f.kind, name: f.name, owner: f.owner, pkg: LIBRARY.get(f.owner)?.pkg, doc: f.doc, signatures: list.map(memberSig), userDefined: model.classes.has(f.owner) };
}
