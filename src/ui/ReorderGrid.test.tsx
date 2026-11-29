import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ReorderGrid } from './ReorderGrid.tsx';

afterEach(cleanup);

function setup(onReorder = vi.fn<(_: string[]) => Promise<void>>().mockResolvedValue()) {
  render(<ReorderGrid items={['A', 'B', 'C', 'D']} getKey={(key) => key} label="Tiles" editing renderItem={(key) => <span>{key}</span>} handleLabel={(key) => `Move ${key}`} onReorder={onReorder} />);
  const list = screen.getByRole('list', { name: 'Tiles' });
  within(list).getAllByRole('listitem').forEach((item, i) => {
    vi.spyOn(item, 'getBoundingClientRect').mockReturnValue({ x: i % 2 * 110, y: Math.floor(i / 2) * 110, left: i % 2 * 110, top: Math.floor(i / 2) * 110, width: 100, height: 100, right: 0, bottom: 0, toJSON: () => ({}) });
  });
  const handle = screen.getByRole('button', { name: 'Move A' });
  handle.setPointerCapture = vi.fn();
  return { onReorder, list, handle };
}

it('drops across both columns using the release coordinates, even without a preceding move', async () => {
  const { handle, onReorder } = setup();
  fireEvent.pointerDown(handle, { button: 0, pointerId: 1, clientX: 50, clientY: 50 });
  await act(async () => { fireEvent.pointerUp(handle, { pointerId: 1, clientX: 160, clientY: 160 }); });
  expect(onReorder).toHaveBeenCalledWith(['B', 'C', 'D', 'A']);
});

it('cancels a touch without saving', () => {
  const { handle, onReorder } = setup();
  fireEvent.pointerDown(handle, { button: 0, pointerId: 1, clientX: 50, clientY: 50 });
  fireEvent.pointerMove(handle, { pointerId: 1, clientX: 160, clientY: 160 });
  fireEvent.pointerCancel(handle, { pointerId: 1 });
  expect(onReorder).not.toHaveBeenCalled();
});

it('moves by a row with the keyboard and restores order when saving fails', async () => {
  const { handle, onReorder, list } = setup(vi.fn().mockRejectedValue(new Error('Unavailable')));
  await act(async () => { fireEvent.keyDown(handle, { key: 'ArrowDown' }); });
  expect(onReorder).toHaveBeenCalledWith(['B', 'C', 'A', 'D']);
  expect(document.activeElement).toBe(handle);
  expect(within(list).getAllByRole('listitem').map((item) => item.textContent)).toEqual(['A', 'B', 'C', 'D']);
});
