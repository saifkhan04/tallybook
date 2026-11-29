import { parseAmount } from '../../src/domain/money.ts';

/** A name to give a bill or subscription as it's imported, instead of the one Budget gives it. */
export interface PaymentName {
  /** The name it would otherwise get, such as Phone. */
  from: string;
  /** In pence: only the payment with this amount (its latest) is renamed; null for any amount. */
  amount: number | null;
  to: string;
}

const cells = (line: string) =>
  line
    .trim()
    .replace(/^\||\|$/g, '')
    .split('|')
    .map((cell) => cell.trim());

/**
 * Reads payment names from a Markdown table headed `| Payment | Amount | Name |`,
 * for example to tell two bills Budget calls Phone apart. A blank amount
 * renames every payment with that name.
 */
export function parsePaymentNames(markdown: string): PaymentName[] {
  const names: PaymentName[] = [];
  let inTable = false;
  for (const [index, line] of markdown.split('\n').entries()) {
    if (!line.trim().startsWith('|')) {
      inTable = false;
      continue;
    }
    const row = cells(line);
    if (row.every((cell) => /^:?-+:?$/.test(cell))) continue; // the |---| line
    if (!inTable) {
      inTable = true; // the heading row
      continue;
    }
    const [from = '', amountText = '', to = ''] = row;
    if (from === '' || to === '') throw new Error(`Line ${index + 1}: needs a payment and a new name`);
    const cleaned = amountText.replace(/[£,\s]/g, '');
    const amount = cleaned === '' ? null : parseAmount(cleaned);
    if (amount === null && cleaned !== '') throw new Error(`Line ${index + 1}: "${amountText}" isn't an amount`);
    names.push({ from, amount, to });
  }
  return names;
}

const comparable = (name: string) => name.trim().replace(/\s+/g, ' ').toLocaleLowerCase('en-GB');

/** Whether two names are the same, ignoring case and spacing. */
export const sameName = (a: string, b: string) => comparable(a) === comparable(b);

/** The name a payment gets: its rename from the names file if one matches, else its own. */
export function renamed(names: readonly PaymentName[], name: string, amount: number): string {
  return names.find((n) => sameName(n.from, name) && (n.amount === null || n.amount === amount))?.to ?? name;
}
