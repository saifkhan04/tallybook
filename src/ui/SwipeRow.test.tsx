import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SwipeRow } from './SwipeRow.tsx';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function setup() {
  const onDelete = vi.fn();
  const onEdit = vi.fn();
  const onTap = vi.fn();
  render(
    <SwipeRow
      actions={[
        { label: 'Edit', icon: 'pencil', tone: 'accent', onAction: onEdit },
        { label: 'Delete', icon: 'trash', tone: 'danger', onAction: onDelete },
      ]}
    >
      <button type="button" onClick={onTap}>
        Coffee
      </button>
    </SwipeRow>,
  );
  const row = screen.getByRole('button', { name: 'Coffee' });
  const swipe = (from: number, to: number, dy = 0) => {
    fireEvent.pointerDown(row, { pointerId: 1, clientX: from, clientY: 100 });
    fireEvent.pointerMove(row, { pointerId: 1, clientX: (from + to) / 2, clientY: 100 + dy / 2 });
    fireEvent.pointerMove(row, { pointerId: 1, clientX: to, clientY: 100 + dy });
    fireEvent.pointerUp(row, { pointerId: 1, clientX: to, clientY: 100 + dy });
  };
  const moved = () => row.parentElement!.style.width;
  return { onDelete, onEdit, onTap, row, swipe, moved };
}

// Two buttons: the row narrows by 2 × 72 + 8 = 152px.
const OPEN = 'calc(100% - 152px)';

describe('SwipeRow', () => {
  it('opens on a short swipe left and runs Delete from its button', () => {
    vi.useFakeTimers();
    const { onDelete, swipe, moved } = setup();
    swipe(300, 210);
    expect(moved()).toBe(OPEN);
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    act(() => vi.advanceTimersByTime(300));
    expect(onDelete).toHaveBeenCalledOnce();
  });

  it('runs Edit at once and closes the row', () => {
    const { onEdit, onDelete, swipe, moved } = setup();
    swipe(300, 210);
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(onEdit).toHaveBeenCalledOnce();
    expect(onDelete).not.toHaveBeenCalled();
    expect(moved()).toBe('');
  });

  it("doesn't keep focus on a button after it's tapped", () => {
    const { swipe } = setup();
    swipe(300, 210);
    const edit = screen.getByRole('button', { name: 'Edit' });
    edit.focus();
    fireEvent.click(edit);
    expect(document.activeElement).not.toBe(edit);
  });

  it('creates its buttons only once the row is swiped, then keeps them', () => {
    const { swipe } = setup();
    expect(screen.queryByRole('button', { name: 'Delete', hidden: true })).toBeNull();
    swipe(300, 210);
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(screen.getByRole('button', { name: 'Delete', hidden: true })).toBeDefined();
  });

  it('stays closed after a swipe too short to open', () => {
    const { swipe, moved } = setup();
    swipe(300, 260);
    expect(moved()).toBe('');
  });

  it('stays open when the swipe ends with a click, as a mouse or a short touch can', () => {
    const { onTap, row, swipe, moved } = setup();
    swipe(300, 210);
    fireEvent.click(row);
    expect(moved()).toBe(OPEN);
    expect(onTap).not.toHaveBeenCalled();
  });

  it('only opens on a long swipe; nothing runs until a button is tapped', () => {
    vi.useFakeTimers();
    const { onDelete, onEdit, swipe, moved } = setup();
    swipe(310, 20);
    act(() => vi.advanceTimersByTime(500));
    expect(moved()).toBe(OPEN);
    expect(onDelete).not.toHaveBeenCalled();
    expect(onEdit).not.toHaveBeenCalled();
  });

  it('closes when an open row is tapped, without tapping what is inside', () => {
    vi.useFakeTimers();
    const { onTap, row, swipe, moved } = setup();
    swipe(300, 210);
    act(() => vi.advanceTimersByTime(500)); // well after the swipe itself
    fireEvent.click(row);
    expect(onTap).not.toHaveBeenCalled();
    expect(moved()).toBe('');
  });

  it('leaves vertical drags to scrolling and taps to the row', () => {
    const { onTap, row, swipe, moved } = setup();
    swipe(300, 290, 60);
    expect(moved()).toBe('');
    fireEvent.click(row);
    expect(onTap).toHaveBeenCalledOnce();
  });
});
