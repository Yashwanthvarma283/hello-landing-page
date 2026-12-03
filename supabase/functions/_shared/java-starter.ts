/**
 * Starter-code normaliser shared by edge functions and the browser.
 * Every DSA starter opens with the standard imports so users can write
 * List, Map, Arrays, Collectors, BigInteger… without adding imports, and
 * fully-qualified names (java.util.List) are shortened to their simple names.
 */
export const STARTER_IMPORTS = [
  'java.util.*',
  'java.util.function.*',
  'java.util.stream.*',
  'java.io.*',
  'java.math.*',
];

// Only packages covered by STARTER_IMPORTS may lose their qualifier.
const QUALIFIED = /\bjava\.(?:util\.function\.|util\.stream\.|util\.|io\.|math\.)([A-Z]\w*)/g;
const IMPORT_LINE = /^\s*import\s+(static\s+)?([\w.]+(?:\.\*)?)\s*;\s*$/;

function isPlaceholder(code: string): boolean {
  return code.includes('AI is generating') || code.includes('AI is preparing');
}

export function withStarterImports(code: string): string {
  if (typeof code !== 'string' || !code.trim() || isPlaceholder(code)) return code;
  const existing: string[] = [];
  const body: string[] = [];
  for (const line of code.replace(/\r\n/g, '\n').split('\n')) {
    const m = line.match(IMPORT_LINE);
    if (m) existing.push(`${m[1] ? 'static ' : ''}${m[2]}`);
    else body.push(line);
  }
  const imports = [...STARTER_IMPORTS];
  for (const imp of existing) if (!imports.includes(imp)) imports.push(imp);
  const cleanBody = body.join('\n').replace(QUALIFIED, '$1').replace(/^\s*\n+/, '').replace(/\s+$/, '');
  return `${imports.map((i) => `import ${i};`).join('\n')}\n\n${cleanBody}\n`;
}

/** Code with imports removed and qualifiers shortened, for "is this still the untouched starter?" checks. */
export function starterFingerprint(code: string): string {
  return String(code || '')
    .split('\n').filter((l) => !IMPORT_LINE.test(l)).join('\n')
    .replace(QUALIFIED, '$1')
    .replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '')
    .replace(/\bpublic\s+class\b/g, 'class')
    .replace(/\s+/g, '');
}
