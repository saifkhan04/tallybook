import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SwipeRow } from './SwipeRow.tsx';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function setup() {
  const onAction = vi.fn();
  const onTap = vi.fn();
  render(
    <SwipeRow actionLabel="Delete" actionIcon="trash" onAction={onAction}>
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
  const moved = () => row.parentElement!.style.transform;
  return { onAction, onTap, row, swipe, moved };
}

describe('SwipeRow', () => {
  it('opens on a short swipe left and runs the action from its button', () => {
    vi.useFakeTimers();
    const { onAction, swipe, moved } = setup();
    swipe(300, 230);
    expect(moved()).toBe('translateX(-88px)');
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    act(() => vi.advanceTimersByTime(300));
    expect(onAction).toHaveBeenCalledOnce();
  });

  it('stays open when the swipe ends with a click, as a mouse or a short touch can', () => {
    const { onTap, row, swipe, moved } = setup();
    swipe(300, 230);
    fireEvent.click(row);
    expect(moved()).toBe('translateX(-88px)');
    expect(onTap).not.toHaveBeenCalled();
  });

  it('runs the action on a long swipe', () => {
    vi.useFakeTimers();
    const { onAction, swipe } = setup();
    swipe(310, 50); // more than 60% of the default 320px width
    expect(onAction).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(300));
    expect(onAction).toHaveBeenCalledOnce();
  });

  it('closes when an open row is tapped, without tapping what is inside', () => {
    vi.useFakeTimers();
    const { onTap, row, swipe, moved } = setup();
    swipe(300, 230);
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
