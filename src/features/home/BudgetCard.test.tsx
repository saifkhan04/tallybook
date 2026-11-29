import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { progress } from '../../domain/budget.ts';
import { BudgetCard } from './BudgetCard.tsx';

afterEach(cleanup);

it.each([
  ['2026-11', 2500, 'On track', '25% spent', '£75.00 left'],
  ['2026-11', 9900, 'Above pace', '99% spent', '£1.00 left'],
  ['2026-11', 12000, 'Over budget', '120% spent', '£20.00 over budget'],
  ['2026-10', 2500, 'Under budget', '25% spent', '£75.00 left'],
  ['2026-10', 10000, 'On budget', '100% spent', '£0.00 left'],
])('shows the ring percentage and status for %s spending %i', (key, spent, status, percentage, balance) => {
  const onSetBudget = key === '2026-11' ? vi.fn() : null;
  render(<BudgetCard progress={progress('month', key, 10000, spent, '2026-11-29')} unit="month" periodName={key} onSetBudget={onSetBudget} />);
  expect(screen.getByText(percentage)).toBeTruthy();
  expect(screen.getByText(status)).toBeTruthy();
  expect(screen.getByRole('img').getAttribute('aria-label')).toContain(balance);
  if (onSetBudget) {
    expect(screen.getByText('2 days left')).toBeTruthy();
    expect(screen.getByText('Average today')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Set monthly budget' }));
    expect(onSetBudget).toHaveBeenCalledOnce();
  } else {
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByText('Average today')).toBeNull();
  }
});

it('uses yearly progress for the ring and its average marker', () => {
  render(<BudgetCard progress={progress('year', '2026', 300000, 134000, '2026-11-29')} unit="year" periodName="2026" onSetBudget={vi.fn()} />);
  expect(screen.getByText('45% spent')).toBeTruthy();
  expect(screen.getByText('33 days left')).toBeTruthy();
  expect(screen.getByRole('img').getAttribute('aria-label')).toContain('91% of the year budget');
});
