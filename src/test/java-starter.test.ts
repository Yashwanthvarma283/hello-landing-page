import { describe, expect, it } from 'vitest';
import { withStarterImports } from '../../supabase/functions/_shared/java-starter';
import { getApproachStarterCode, isPlaceholderOrEmpty } from '@/pages/ProblemWorkspace';
import { REWARD_PRESETS } from '@/lib/reward-presets';

const pascal = `public class Solution {
    public java.util.List<java.util.List<Integer>> generate(int numRows) {
        // TODO: implement
        return null;
    }
}`;

describe('starter code imports', () => {
  it('starts every starter with the standard imports', () => {
    const out = withStarterImports(pascal);
    expect(out.startsWith('import java.util.*;\nimport java.util.function.*;\nimport java.util.stream.*;\nimport java.io.*;\nimport java.math.*;\n\n')).toBe(true);
  });

  it('shortens fully-qualified java.util names', () => {
    const out = withStarterImports(pascal);
    expect(out).toContain('public List<List<Integer>> generate(int numRows)');
    expect(out).not.toContain('java.util.List');
  });

  it('keeps extra imports the problem needs and does not repeat them', () => {
    const out = withStarterImports(`import java.util.concurrent.*;\nimport java.util.*;\nclass Solution {}`);
    expect(out.match(/import java\.util\.\*;/g)).toHaveLength(1);
    expect(out).toContain('import java.util.concurrent.*;');
  });

  it('is stable when applied twice', () => {
    expect(withStarterImports(withStarterImports(pascal))).toBe(withStarterImports(pascal));
  });

  it('adds imports to every approach tab', () => {
    for (const a of ['brute', 'better', 'optimal'] as const) {
      expect(getApproachStarterCode(pascal, a)).toMatch(/^import java\.util\.\*;/);
    }
  });

  it('treats an old untouched starter (without imports) as replaceable', () => {
    const old = `public class Solution {\n    // 1. Brute Force Approach\n    // Time Complexity: O(...) | Space Complexity: O(...)\n    public java.util.List<java.util.List<Integer>> generate(int numRows) {\n        // TODO: implement\n        return null;\n    }\n}`;
    expect(isPlaceholderOrEmpty(old, getApproachStarterCode(pascal, 'brute'))).toBe(true);
  });

  it('keeps code the user has written', () => {
    const edited = getApproachStarterCode(pascal, 'brute').replace('return null;', 'return new ArrayList<>();');
    expect(isPlaceholderOrEmpty(edited, getApproachStarterCode(pascal, 'brute'))).toBe(false);
  });
});

describe('reward presets', () => {
  it('offers at least 50 distinct ways to earn', () => {
    expect(new Set(REWARD_PRESETS.map((r) => r.key)).size).toBeGreaterThanOrEqual(50);
  });
});
