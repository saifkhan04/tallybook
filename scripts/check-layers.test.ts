// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { checkFile, findImports } from './check-layers.ts';

const check = (path: string, source: string) =>
  checkFile({ path, source }).map((v) => v.specifier);

describe('findImports', () => {
  it('finds static, type-only, side-effect, re-export and dynamic imports', () => {
    const source = `
      import React from 'react';
      import type { Expense } from '../domain/expense.ts';
      import {
        a,
        b,
      } from './multi-line.ts';
      import './styles.css';
      export { thing } from './thing.ts';
      const lazy = () => import('./lazy.ts');
      // import ignored from './commented-out.ts';
    `;
    expect(findImports(source)).toEqual([
      { specifier: 'react', typeOnly: false },
      { specifier: '../domain/expense.ts', typeOnly: true },
      { specifier: './multi-line.ts', typeOnly: false },
      { specifier: './thing.ts', typeOnly: false },
      { specifier: './styles.css', typeOnly: false },
      { specifier: './lazy.ts', typeOnly: false },
    ]);
  });
});

describe('checkFile', () => {
  it('allows imports that follow the layer direction', () => {
    expect(check('app/App.tsx', "import { Home } from '../features/home/Home.tsx';")).toEqual([]);
    expect(check('features/home/Home.tsx', "import { db } from '../../data/db.ts';")).toEqual([]);
    expect(check('data/db.ts', "import { toPence } from '../domain/money.ts';")).toEqual([]);
    expect(check('ui/Tile.tsx', "import type { Category } from '../domain/category.ts';")).toEqual([]);
  });

  it('rejects imports against the layer direction', () => {
    expect(check('domain/money.ts', "import { db } from '../data/db.ts';")).toEqual(['../data/db.ts']);
    expect(check('data/db.ts', "import { Home } from '../features/home/Home.tsx';")).toEqual([
      '../features/home/Home.tsx',
    ]);
    expect(check('features/home/Home.tsx', "import { App } from '../../app/App.tsx';")).toEqual([
      '../../app/App.tsx',
    ]);
    expect(check('ui/Tile.tsx', "import { db } from '../data/db.ts';")).toEqual(['../data/db.ts']);
  });

  it('allows imports inside one feature but not between features', () => {
    expect(check('features/home/parts/Tile.tsx', "import { useMonth } from '../hooks/useMonth.ts';")).toEqual([]);
    expect(check('features/home/Home.tsx', "import { QuickAdd } from '../quick-add/QuickAdd.tsx';")).toEqual([
      '../quick-add/QuickAdd.tsx',
    ]);
  });

  it('only lets ui import types from domain', () => {
    expect(check('ui/Amount.tsx', "import { formatPence } from '../domain/money.ts';")).toEqual([
      '../domain/money.ts',
    ]);
  });

  it('bans packages per layer', () => {
    expect(check('domain/money.ts', "import { x } from 'some-lib';")).toEqual(['some-lib']);
    expect(check('data/db.ts', "import { useState } from 'react';")).toEqual(['react']);
    expect(check('ui/Tile.tsx', "import { createClient } from '@supabase/supabase-js';")).toEqual([
      '@supabase/supabase-js',
    ]);
    expect(check('features/home/Home.tsx', "import { useState } from 'react';")).toEqual([]);
  });

  it('lets tests use packages but still checks their layer imports', () => {
    expect(check('domain/money.test.ts', "import { it } from 'vitest';")).toEqual([]);
    expect(check('domain/money.test.ts', "import { db } from '../data/db.ts';")).toEqual(['../data/db.ts']);
  });

  it('rejects imports from outside src and from the top of src', () => {
    expect(check('data/db.ts', "import pkg from '../../package.json';")).toEqual(['../../package.json']);
    expect(check('app/App.tsx', "import '../index.css';")).toEqual(['../index.css']);
  });

  it('lets the entry point import anything', () => {
    expect(check('main.tsx', "import './index.css';\nimport App from './app/App.tsx';")).toEqual([]);
  });
});
