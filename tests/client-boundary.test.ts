// Guards the server/client line: a file without 'use client' (a server component or server code) may take only
// components (and types) from a 'use client' file. A plain function or constant from there arrives on the server as a
// client reference, so calling it throws while the page renders (the Portfolio page broke this way on monthLabel()).
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { BAR_AREA_PX, monthLabel, RECEIVED_COLOR } from '@/components/dividendBarsShared';

const ROOT = path.resolve(__dirname, '..');

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...sourceFiles(full));
    else if (/\.(ts|tsx)$/.test(entry.name)) out.push(full);
  }
  return out;
}

function isClient(file: string): boolean {
  const text = fs.readFileSync(file, 'utf8').replace(/^(\s*\/\/[^\n]*\n)*\s*/, '');
  return /^['"]use client['"]/.test(text);
}

function resolveImport(spec: string, from: string): string | null {
  let base: string;
  if (spec.startsWith('@/')) base = path.join(ROOT, spec.slice(2));
  else if (spec.startsWith('.')) base = path.resolve(path.dirname(from), spec);
  else return null;
  for (const ext of ['.tsx', '.ts', '/index.tsx', '/index.ts']) if (fs.existsSync(base + ext)) return base + ext;
  return null;
}

// Value imports only: `import type { … }` and `type X` inside the braces are erased, so they are fine.
function valueNames(clause: string): string[] {
  const inner = clause.match(/\{([^}]*)\}/)?.[1] ?? '';
  return inner
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part && !part.startsWith('type '))
    .map((part) => part.split(/\s+as\s+/).pop()!.trim());
}

function looksLikeComponent(name: string): boolean {
  return /^[A-Z]/.test(name) && !/^[A-Z0-9_]+$/.test(name);
}

describe('server code takes only components from client files', () => {
  const files = ['app', 'components', 'lib'].flatMap((dir) => sourceFiles(path.join(ROOT, dir)));
  const clientFiles = new Set(files.filter(isClient));

  it('finds some client files to check', () => {
    expect(clientFiles.size).toBeGreaterThan(5);
  });

  it('no server file imports a plain function or constant from a client file', () => {
    const problems: string[] = [];
    for (const file of files) {
      if (clientFiles.has(file)) continue;
      const text = fs.readFileSync(file, 'utf8');
      for (const match of text.matchAll(/import\s+(?!type\s)([^;]*?)\s+from\s+['"]([^'"]+)['"]/gs)) {
        const target = resolveImport(match[2], file);
        if (!target || !clientFiles.has(target)) continue;
        for (const name of valueNames(match[1])) {
          if (!looksLikeComponent(name)) {
            problems.push(`${path.relative(ROOT, file)} imports ${name} from ${path.relative(ROOT, target)}`);
          }
        }
      }
    }
    expect(problems).toEqual([]);
  });
});

describe('dividend bars shared values', () => {
  it('labels months as short name and two-digit year', () => {
    expect(monthLabel('2026-03')).toBe('Mar 26');
    expect(monthLabel('2027-12')).toBe('Dec 27');
    expect(monthLabel('2026-01-15')).toBe('Jan 26');
  });

  it('keeps the card values as plain values', () => {
    expect(BAR_AREA_PX).toBe(88);
    expect(RECEIVED_COLOR).toBe('#00a888');
  });
});
