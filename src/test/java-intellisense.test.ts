import { describe, it, expect } from 'vitest';
import { memberCompletionsAt, docAt, signatureHelpAt, importFor, declarationAt } from '@/lib/java-intellisense';

const labelsAfter = (code: string) => memberCompletionsAt(code, code.length)!.items.map((i) => i.label);
const wrap = (body: string) => `import java.util.*;\npublic class Main {\n  public static void main(String[] args) {\n    ${body}`;

describe('Java member completion', () => {
  it('System. lists out, err and in', () => {
    expect(labelsAfter(wrap('System.'))).toEqual(expect.arrayContaining(['out', 'err', 'in', 'currentTimeMillis']));
  });
  it('System.out. lists println, print and printf', () => {
    const labels = labelsAfter(wrap('System.out.'));
    expect(labels).toEqual(expect.arrayContaining(['println', 'print', 'printf']));
    expect(labels).not.toContain('out');
  });
  it('resolves declared variables and chained calls', () => {
    expect(labelsAfter(wrap('String s = "hi";\n    s.'))).toEqual(expect.arrayContaining(['length', 'charAt', 'substring']));
    expect(labelsAfter(wrap('StringBuilder sb = new StringBuilder();\n    sb.append("a").'))).toEqual(expect.arrayContaining(['reverse', 'toString']));
    expect(labelsAfter(wrap('List<Integer> list = new ArrayList<>();\n    list.get(0).'))).toEqual(expect.arrayContaining(['intValue', 'compareTo']));
    expect(labelsAfter(wrap('int[] arr = new int[5];\n    arr.'))).toContain('length');
    expect(labelsAfter(wrap('Map<String, Integer> map = new HashMap<>();\n    for (Map.Entry<String, Integer> e : map.entrySet()) {\n      e.'))).toEqual(expect.arrayContaining(['getKey', 'getValue']));
  });
  it('knows packages in import statements', () => {
    const code = 'import java.util.';
    expect(labelsAfter(code)).toEqual(expect.arrayContaining(['ArrayList', 'HashMap', 'Scanner', 'stream', '*']));
  });
  it('knows members of classes written in the code', () => {
    const code = 'class Node { int val; Node next; int size() { return 1; } }\nclass Main { void f(Node n) { n.';
    expect(labelsAfter(code)).toEqual(expect.arrayContaining(['val', 'next', 'size']));
  });
  it('offers nothing inside strings or comments', () => {
    expect(memberCompletionsAt(wrap('// System.'), wrap('// System.').length)!.items).toHaveLength(0);
  });
});

describe('Java documentation', () => {
  it('Math.max shows its parameters and return type', () => {
    const code = wrap('int x = Math.max(1, 2);');
    const d = docAt(code, code.indexOf('max') + 1)!;
    expect(d.signatures[0].params.map((p) => p.name)).toEqual(['a', 'b']);
    expect(d.signatures[0].returnType).toBe('int');
  });
  it('System.out.println is documented as a PrintStream method returning void', () => {
    const code = wrap('System.out.println("x");');
    const d = docAt(code, code.indexOf('println') + 2)!;
    expect(d.owner).toBe('PrintStream');
    expect(d.signatures[0].returnType).toBe('void');
  });
  it('parameter hints track the active argument', () => {
    const code = wrap('Math.max(1, ');
    const h = signatureHelpAt(code, code.length)!;
    expect(h.name).toBe('max');
    expect(h.activeParameter).toBe(1);
  });
  it('Ctrl+Click on your own variable finds its declaration', () => {
    const code = wrap('int total = 0;\n    total++;');
    const decl = declarationAt(code, code.lastIndexOf('total') + 1)!;
    expect(decl.offset).toBe(code.indexOf('total'));
  });
  it('adds an import only when the class needs one', () => {
    expect(importFor('class A {}', 'HashMap')).toBe('import java.util.HashMap;');
    expect(importFor('import java.util.*;\nclass A {}', 'HashMap')).toBeNull();
    expect(importFor('class A {}', 'String')).toBeNull();
  });
});
