import { describe, expect, it } from 'vitest';
import { parseBudgetsFile } from './budgetsFile.ts';

describe('parseBudgetsFile', () => {
  it('reads each ledger table, one budget per category and column, and its totals', () => {
    const markdown = [
      '# Budgets',
      'Some notes.',
      '## Everyday',
      'Monthly.',
      '| Category | From 2026-01 | From 2026-08 |',
      '|---|---|---|',
      '| Dining | 340 | £260.50 |',
      '| Bills | 1,060 | |',
      '| **Total** | **1,400** | |',
      '| **Note** | **9** | |',
      '',
      '## Life',
      '| Category | From 2026 |',
      '|---|---|',
      '| Gifts | 1,230 |',
    ].join('\n');
    const { budgets, totals } = parseBudgetsFile(markdown);
    expect(budgets).toEqual([
      { ledger: 'Everyday', category: 'Dining', startsFrom: '2026-01', amount: 34000 },
      { ledger: 'Everyday', category: 'Dining', startsFrom: '2026-08', amount: 26050 },
      { ledger: 'Everyday', category: 'Bills', startsFrom: '2026-01', amount: 106000 },
      { ledger: 'Everyday', category: 'Bills', startsFrom: '2026-08', amount: 0 },
      { ledger: 'Life', category: 'Gifts', startsFrom: '2026', amount: 123000 },
    ]);
    // Only the Total row counts, and a blank total is left out.
    expect(totals).toEqual([{ ledger: 'Everyday', startsFrom: '2026-01', amount: 140000 }]);
  });

  it('stops at amounts it cannot read', () => {
    expect(() => parseBudgetsFile('## Life\n| Category | From 2026 |\n|---|---|\n| Gifts | lots |')).toThrow(/isn't an amount/);
  });
});
