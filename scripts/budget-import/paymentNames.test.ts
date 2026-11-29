import { describe, expect, it } from 'vitest';
import { parsePaymentNames, renamed } from './paymentNames.ts';

describe('parsePaymentNames', () => {
  it('reads a table of payment, amount and new name', () => {
    const markdown = ['# Payment names', '', '| Payment | Amount | Name |', '|---|---|---|', '| Phone | £13.00 | Phone bill |', '| Phone | 45 | Phone instalment |', '| Gym | | Gym membership |'].join('\n');
    expect(parsePaymentNames(markdown)).toEqual([
      { from: 'Phone', amount: 1300, to: 'Phone bill' },
      { from: 'Phone', amount: 4500, to: 'Phone instalment' },
      { from: 'Gym', amount: null, to: 'Gym membership' },
    ]);
  });

  it('stops at rows it cannot read', () => {
    expect(() => parsePaymentNames('| Payment | Amount | Name |\n|---|---|---|\n| Phone | lots | Phone bill |')).toThrow(/isn't an amount/);
    expect(() => parsePaymentNames('| Payment | Amount | Name |\n|---|---|---|\n| Phone | 13 | |')).toThrow(/new name/);
  });
});

describe('renamed', () => {
  const names = [
    { from: 'Phone', amount: 1300, to: 'Phone bill' },
    { from: 'Phone', amount: 4500, to: 'Phone instalment' },
    { from: 'Gym', amount: null, to: 'Gym membership' },
  ];
  it('matches the name, ignoring case and spacing, and the amount when one is given', () => {
    expect(renamed(names, ' phone ', 1300)).toBe('Phone bill');
    expect(renamed(names, 'Phone', 4500)).toBe('Phone instalment');
    expect(renamed(names, 'Phone', 2000)).toBe('Phone');
    expect(renamed(names, 'Gym', 3200)).toBe('Gym membership');
    expect(renamed(names, 'Rent', 1300)).toBe('Rent');
  });
});
