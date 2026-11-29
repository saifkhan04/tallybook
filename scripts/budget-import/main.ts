// Turns Budget's portable .xlsx export into a Tally backup file, which is then
// restored on the phone (Settings > Backup and restore).
//
//   npm run budget-to-tally -- [export.xlsx] [backup.json] [--budgets budgets.md] [--names names.md]
//
// Defaults: ~/Desktop/Budget.xlsx in, ~/Desktop/tally-backup-from-budget.json out,
// no starting budgets (set them in the app, or pass --budgets), and payment
// names from notes/payment-names.md when that file exists.
// The output must be outside the repo, so real data is never committed.

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseBudgetsFile } from './budgetsFile.ts';
import { convertBudget, type ConversionReport } from './convert.ts';
import { parsePaymentNames } from './paymentNames.ts';
import { readXlsx } from './xlsx.ts';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const pounds = (pence: number) =>
  (pence / 100).toLocaleString('en-GB', { style: 'currency', currency: 'GBP' });

function printReport(report: ConversionReport): void {
  console.log(`Budget export from ${report.exportedAt}`);
  console.log(`Expenses from ${report.firstDate ?? '-'} to ${report.lastDate ?? '-'}:`);
  for (const { ledger, expenses, total } of report.ledgers) {
    console.log(`  ${ledger.padEnd(9)} ${String(expenses).padStart(4)} expenses  ${pounds(total).padStart(11)}`);
  }
  console.log(`Recurring payments (${report.series.length}):`);
  for (const s of report.series) {
    const ends = s.endDate ? `ends ${s.endDate}` : 'no end';
    const missed = s.missedMonths.length > 0 ? `, no payment in ${s.missedMonths.join(', ')}` : '';
    console.log(
      `  ${s.kind.padEnd(12)} ${s.name.padEnd(28)} ${pounds(s.amount).padStart(9)} every ${s.every}, from ${s.startDate}, ${ends}, ${s.payments} past payments${missed}`,
    );
  }
  console.log(`Budgets (${report.budgets.length}):`);
  for (const b of report.budgets) {
    const total = b.own === undefined ? 'adds up' : `total ${pounds(b.own)}`;
    console.log(`  ${b.ledger.padEnd(9)} from ${b.startsFrom.padEnd(7)} categories ${pounds(b.total).padStart(11)}, ${total}`);
  }
  console.log(`Skipped: ${report.skippedIncome} income, ${report.skippedIgnored} marked as ignored.`);
}

async function main(): Promise<number> {
  const args = process.argv.slice(2);
  const option = (flag: string) => {
    const at = args.indexOf(flag);
    if (at === -1) return undefined;
    const [, value] = args.splice(at, 2);
    if (!value) throw new Error(`${flag} needs a file`);
    return resolve(value);
  };
  const budgetsPath = option('--budgets');
  const namesPath = option('--names') ?? resolve(repoRoot, 'notes/payment-names.md');
  const [input = resolve(homedir(), 'Desktop/Budget.xlsx'), output = resolve(homedir(), 'Desktop/tally-backup-from-budget.json')] = args;
  const outputPath = resolve(output);
  if (!relative(repoRoot, outputPath).startsWith('..')) {
    console.error(`Write the backup outside the repo (real data must never be committed): ${outputPath}`);
    return 1;
  }

  const { budgets, totals } = budgetsPath ? parseBudgetsFile(readFileSync(budgetsPath, 'utf8')) : { budgets: [], totals: [] };
  if (budgets.length === 0) console.log('No starting budgets: set them in the app (or pass --budgets).');
  const names = existsSync(namesPath) ? parsePaymentNames(readFileSync(namesPath, 'utf8')) : [];
  if (names.length > 0) console.log(`Payment names from ${relative(repoRoot, namesPath)} (${names.length}).`);
  const { backup, report } = await convertBudget(readXlsx(readFileSync(resolve(input))), new Date(), budgets, names, totals);
  printReport(report);
  if (report.problems.length > 0) {
    console.error(`\n${report.problems.length} problem(s), so no backup was written:`);
    for (const problem of report.problems) console.error(`  - ${problem}`);
    return 1;
  }
  writeFileSync(outputPath, JSON.stringify(backup));
  console.log(`\nBackup written to ${outputPath}`);
  console.log('AirDrop it to the iPhone, then in Tally: Settings > Backup and restore > Restore from a backup.');
  return 0;
}

process.exitCode = await main();
