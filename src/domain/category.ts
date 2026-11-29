/** The longest name a category or subcategory can have. */
export const MAX_NAME_LENGTH = 40;

export type NameProblem = 'name-missing' | 'name-too-long' | 'name-taken';

/** A name as typed, without spaces at the ends or runs of spaces inside. */
export const cleanName = (text: string) => text.trim().replace(/\s+/g, ' ');

/**
 * What's wrong with a category or subcategory name, or null if it's fine.
 * `others` are the names it must differ from (ignoring case), such as the
 * other categories, or the other subcategories of the same category.
 */
export function checkName(name: string, others: readonly string[]): NameProblem | null {
  const clean = cleanName(name);
  if (clean === '') return 'name-missing';
  if (clean.length > MAX_NAME_LENGTH) return 'name-too-long';
  const lower = clean.toLocaleLowerCase('en-GB');
  if (others.some((other) => cleanName(other).toLocaleLowerCase('en-GB') === lower)) return 'name-taken';
  return null;
}

export function describeNameProblem(problem: NameProblem, what: 'category' | 'subcategory' | 'ledger'): string {
  if (problem === 'name-missing') return 'Enter a name.';
  if (problem === 'name-too-long') return `Keep it to ${MAX_NAME_LENGTH} characters or fewer.`;
  return `There's already a ${what} with this name.`;
}
