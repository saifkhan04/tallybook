// Checks that imports in src/ follow the layer rules in docs/architecture.md.
// Run with `node scripts/check-layers.ts` (part of `npm run lint`).

import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, posix, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export type Layer = 'app' | 'features' | 'data' | 'domain' | 'ui';

const LAYERS: readonly Layer[] = ['app', 'features', 'data', 'domain', 'ui'];

/** Which layers each layer may import from (besides itself). */
const ALLOWED: Record<Layer, readonly Layer[]> = {
  app: ['features', 'ui', 'data', 'domain'],
  features: ['data', 'domain', 'ui'],
  data: ['domain'],
  ui: ['domain'],
  domain: [],
};

/** Packages a layer must not import. `*` bans every package. */
const BANNED_PACKAGES: Partial<Record<Layer, readonly string[]>> = {
  domain: ['*'],
  data: ['react', 'react-dom', 'react-router'],
  ui: ['dexie', '@supabase/supabase-js'],
};

const TEST_FILE = /\.test\.tsx?$/;

export interface SourceFile {
  /** Path relative to src/, with forward slashes, e.g. `features/home/Home.tsx`. */
  path: string;
  source: string;
}

export interface Violation {
  file: string;
  specifier: string;
  reason: string;
}

interface ImportRef {
  specifier: string;
  typeOnly: boolean;
}

const IMPORT_PATTERNS = [
  // import x from 'a', import { x } from 'a', import type { x } from 'a', export { x } from 'a'
  /\b(import|export)\s+(type\s+)?[^'";]*?\bfrom\s*['"]([^'"]+)['"]/g,
  // import 'a' (side effect)
  /\bimport\s*['"]([^'"]+)['"]/g,
  // import('a') (dynamic)
  /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
];

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

export function findImports(source: string): ImportRef[] {
  const code = stripComments(source);
  const refs: ImportRef[] = [];
  for (const match of code.matchAll(IMPORT_PATTERNS[0]!)) {
    refs.push({ specifier: match[3]!, typeOnly: match[2] !== undefined });
  }
  for (const pattern of IMPORT_PATTERNS.slice(1)) {
    for (const match of code.matchAll(pattern)) {
      refs.push({ specifier: match[1]!, typeOnly: false });
    }
  }
  return refs;
}

interface Location {
  layer: Layer | 'root';
  /** The feature folder, for files under features/. */
  feature?: string;
}

function locate(path: string): Location {
  const [first, second] = path.split('/');
  const layer = LAYERS.find((l) => l === first);
  if (!layer) return { layer: 'root' };
  if (layer === 'features' && second !== undefined && path.split('/').length > 2) {
    return { layer, feature: second };
  }
  return { layer };
}

function packageName(specifier: string): string {
  const parts = specifier.split('/');
  return specifier.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0]!;
}

export function checkFile(file: SourceFile): Violation[] {
  const from = locate(file.path);
  // Files directly in src/ (main.tsx) are the entry point and may import anything.
  if (from.layer === 'root') return [];
  const layer = from.layer;
  const violations: Violation[] = [];
  const report = (specifier: string, reason: string) =>
    violations.push({ file: file.path, specifier, reason });

  for (const { specifier, typeOnly } of findImports(file.source)) {
    if (!specifier.startsWith('.')) {
      // Tests may use test tools (vitest, fake-indexeddb) in any layer.
      if (TEST_FILE.test(file.path)) continue;
      const banned = BANNED_PACKAGES[layer] ?? [];
      const name = packageName(specifier);
      if (banned.includes('*') || banned.includes(name)) {
        report(specifier, `${layer} must not import the package "${name}"`);
      }
      continue;
    }

    const target = posix.normalize(posix.join(posix.dirname(file.path), specifier));
    if (target.startsWith('..')) {
      report(specifier, 'imports from outside src/');
      continue;
    }
    const to = locate(target);

    if (to.layer === 'root') {
      report(specifier, `${layer} must not import files at the top of src/`);
    } else if (to.layer === layer) {
      if (layer === 'features' && to.feature !== from.feature) {
        report(
          specifier,
          `feature "${from.feature ?? '(none)'}" must not import feature "${to.feature ?? '(none)'}"; move shared code to ui, data or domain`,
        );
      }
    } else if (!ALLOWED[layer].includes(to.layer)) {
      report(specifier, `${layer} must not import from ${to.layer}`);
    } else if (layer === 'ui' && to.layer === 'domain' && !typeOnly) {
      report(specifier, 'ui may only import types from domain; use `import type`');
    }
  }
  return violations;
}

export function checkFiles(files: readonly SourceFile[]): Violation[] {
  return files.flatMap(checkFile);
}

function listSourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && /\.(ts|tsx)$/.test(entry.name) && !entry.name.endsWith('.d.ts'))
    .map((entry) => join(entry.parentPath, entry.name));
}

function main(): void {
  const srcDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
  const files = listSourceFiles(srcDir).map((absolute) => ({
    path: relative(srcDir, absolute).split(sep).join('/'),
    source: readFileSync(absolute, 'utf8'),
  }));
  const violations = checkFiles(files);
  if (violations.length === 0) {
    console.log(`Layer check passed (${files.length} files).`);
    return;
  }
  for (const v of violations) {
    console.error(`src/${v.file}: "${v.specifier}" — ${v.reason}`);
  }
  console.error(`\nLayer check failed: ${violations.length} problem(s). See docs/architecture.md#layers.`);
  process.exitCode = 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main();
}
