/** The longest name a category or subcategory can have. */
export const MAX_NAME_LENGTH = 40;

export type NameProblem = 'name-missing' | 'name-too-long' | 'name-taken' | 'name-reserved';

/** Reserved payment labels; the category Subscriptions is allowed explicitly. */
const RESERVED_NAMES = new Set(['bill', 'bills', 'subscription', 'subscriptions']);

/** A name as typed, without spaces at the ends or runs of spaces inside. */
export const cleanName = (text: string) => text.trim().replace(/\s+/g, ' ');

/**
 * What's wrong with a category or subcategory name, or null if it's fine.
 * `others` are the names it must differ from (ignoring case), such as the
 * other categories, or the other subcategories of the same category.
 * `what` says what is being named; every kind refuses the payment labels, Subscriptions included.
 */
export function checkName(name: string, others: readonly string[], _what: 'category' | 'subcategory' | 'ledger' = 'subcategory'): NameProblem | null {
  const clean = cleanName(name);
  if (clean === '') return 'name-missing';
  if (clean.length > MAX_NAME_LENGTH) return 'name-too-long';
  const lower = clean.toLocaleLowerCase('en-GB');
  // Subscriptions is also the built-in category's name, so no category can take it either.
  if (RESERVED_NAMES.has(lower)) return 'name-reserved';
  if (others.some((other) => cleanName(other).toLocaleLowerCase('en-GB') === lower)) return 'name-taken';
  return null;
}

export function describeNameProblem(problem: NameProblem, what: 'category' | 'subcategory' | 'ledger'): string {
  if (problem === 'name-missing') return 'Enter a name.';
  if (problem === 'name-too-long') return `Keep it to ${MAX_NAME_LENGTH} characters or fewer.`;
  if (problem === 'name-reserved') return 'Bill and Subscription are payment types. Try a name like Utilities.';
  return `There's already a ${what} with this name.`;
}
