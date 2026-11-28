/** An amount of money in whole pence. £12.50 is 1250. Never a fraction. */
export type Pence = number;

/** The largest amount that can be entered: £999,999.99. */
export const MAX_PENCE: Pence = 99_999_999;

const AMOUNT_PATTERN = /^(\d{1,6})(?:\.(\d{0,2}))?$/;

/**
 * Parses typed text such as "12", "12.5" or "0.99" into pence without going
 * through a floating-point number. Returns null for anything that isn't a
 * plain amount with at most two decimal places.
 */
export function parseAmount(text: string): Pence | null {
  const match = AMOUNT_PATTERN.exec(text.trim());
  if (!match) return null;
  const pounds = Number(match[1]);
  const fraction = (match[2] ?? '').padEnd(2, '0');
  return pounds * 100 + Number(fraction);
}

const gbp = new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' });

/** Formats pence as pounds, for example 162239 → "£1,622.39". */
export function formatPence(amount: Pence): string {
  return gbp.format(amount / 100);
}

/** Whole pounds without pence when there are none: "£1,600" or "£64.99". */
export function formatPounds(amount: Pence): string {
  return amount % 100 === 0 ? `£${(amount / 100).toLocaleString('en-GB')}` : formatPence(amount);
}

export type KeypadKey = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '.' | 'delete';

/**
 * Applies one keypad press to the amount being typed and returns the new text.
 * Keeps the text a valid amount: no leading zeros, one decimal point, at most
 * two decimal places and at most six digits before the point.
 */
export function pressKey(text: string, key: KeypadKey): string {
  if (key === 'delete') return text.slice(0, -1);
  if (key === '.') {
    if (text.includes('.')) return text;
    return text === '' ? '0.' : `${text}.`;
  }
  const [whole = '', decimals] = text.split('.');
  if (decimals !== undefined) {
    return decimals.length >= 2 ? text : text + key;
  }
  if (whole === '0') return key;
  if (whole.length >= 6) return text;
  return text + key;
}

/** Shows the amount being typed, for example "12.5" → "£12.5" and "" → "£0". */
export function displayTypedAmount(text: string): string {
  if (text === '') return '£0';
  const [whole = '0', decimals] = text.split('.');
  const grouped = Number(whole).toLocaleString('en-GB');
  return decimals === undefined ? `£${grouped}` : `£${grouped}.${decimals}`;
}

export function sumPence(amounts: Iterable<Pence>): Pence {
  let total = 0;
  for (const amount of amounts) total += amount;
  return total;
}

/** Pence as text the keypad can keep editing: 1250 → "12.50", 1200 → "12", 1205 → "12.05". */
export function typedFromPence(amount: Pence): string {
  const whole = Math.floor(amount / 100);
  const pence = amount % 100;
  return pence === 0 ? String(whole) : `${whole}.${String(pence).padStart(2, '0')}`;
}
