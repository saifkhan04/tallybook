import { useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { Icon } from './Icon.tsx';
import styles from './ReorderList.module.css';

export interface ReorderListProps<T> {
  items: readonly T[];
  getKey: (item: T) => string;
  /** The handle's label for screen readers, such as "Move Cafés". */
  handleLabel: (item: T) => string;
  /** One row's content; the drag handle is added after it. */
  renderItem: (item: T) => ReactNode;
  /** Called with the new order of keys after a row is dropped in a new place. */
  onReorder: (keys: string[]) => void;
  className?: string | undefined;
}

interface Drag {
  key: string;
  startY: number;
  /** Each row's top and height when the drag started, in list order. */
  rows: { key: string; top: number; height: number }[];
}

/** Where a row dragged by `dy` lands, as an index in the list. */
function targetIndex(drag: Drag, dy: number): number {
  const from = drag.rows.findIndex((r) => r.key === drag.key);
  const dragged = drag.rows[from]!;
  const centre = dragged.top + dragged.height / 2 + dy;
  let index = from;
  for (let i = 0; i < drag.rows.length; i++) {
    const row = drag.rows[i]!;
    const middle = row.top + row.height / 2;
    if (i < from && centre < middle) return i;
    if (i > from && centre > middle) index = i;
  }
  return index;
}

const moveTo = (keys: readonly string[], key: string, to: number) => {
  const rest = keys.filter((k) => k !== key);
  return [...rest.slice(0, to), key, ...rest.slice(to)];
};

/**
 * A list whose rows can be dragged into a new order by the handle on their
 * right, or moved with the arrow keys when the handle has focus. Other rows
 * slide aside while dragging; the new order is reported on drop.
 */
export function ReorderList<T>({ items, getKey, handleLabel, renderItem, onReorder, className }: ReorderListProps<T>) {
  const listRef = useRef<HTMLUListElement>(null);
  // Kept in a ref: pointer moves arrive faster than React re-renders.
  const dragRef = useRef<Drag | null>(null);
  // The same drag, for drawing: where it started and how far the finger has moved.
  const [drag, setDrag] = useState<(Drag & { dy: number }) | null>(null);
  // The order just dropped, shown until the saved order arrives, so rows don't jump back.
  const [pending, setPending] = useState<string[] | null>(null);

  const keys = items.map(getKey);
  const sameSet = pending !== null && pending.length === keys.length && pending.every((k) => keys.includes(k));
  const shownKeys = sameSet && pending.join() !== keys.join() ? pending : keys;
  if (pending !== null && shownKeys === keys) setPending(null);
  const byKey = new Map(items.map((item) => [getKey(item), item]));

  const commit = (order: string[]) => {
    if (order.join() === shownKeys.join()) return;
    setPending(order);
    onReorder(order);
  };

  const start = (key: string, event: PointerEvent<HTMLButtonElement>) => {
    const list = listRef.current;
    if (!list) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const rows = [...list.children].map((li, i) => {
      const box = li.getBoundingClientRect();
      return { key: shownKeys[i]!, top: box.top, height: box.height };
    });
    dragRef.current = { key, startY: event.clientY, rows };
    setDrag({ ...dragRef.current, dy: 0 });
  };

  const move = (event: PointerEvent<HTMLButtonElement>) => {
    const current = dragRef.current;
    if (current) setDrag({ ...current, dy: event.clientY - current.startY });
  };

  const end = (event: PointerEvent<HTMLButtonElement>) => {
    const current = dragRef.current;
    dragRef.current = null;
    setDrag(null);
    if (current) commit(moveTo(shownKeys, current.key, targetIndex(current, event.clientY - current.startY)));
  };

  const onKeyDown = (key: string, event: KeyboardEvent<HTMLButtonElement>) => {
    const index = shownKeys.indexOf(key);
    if (event.key === 'ArrowUp' && index > 0) commit(moveTo(shownKeys, key, index - 1));
    else if (event.key === 'ArrowDown' && index < shownKeys.length - 1) commit(moveTo(shownKeys, key, index + 1));
    else return;
    event.preventDefault();
  };

  // While dragging, the dragged row follows the finger and the rows it passes shift by its height.
  const offset = (key: string): number => {
    if (!drag) return 0;
    if (key === drag.key) return drag.dy;
    const from = drag.rows.findIndex((r) => r.key === drag.key);
    const to = targetIndex(drag, drag.dy);
    const index = drag.rows.findIndex((r) => r.key === key);
    const height = drag.rows[from]!.height;
    if (from < to && index > from && index <= to) return -height;
    if (from > to && index < from && index >= to) return height;
    return 0;
  };

  return (
    <ul ref={listRef} className={`${styles.list} ${className ?? ''}`}>
      {shownKeys.map((key) => {
        const item = byKey.get(key)!;
        const dragging = drag?.key === key;
        return (
          <li
            key={key}
            className={`${styles.row} ${dragging ? styles.dragging : ''} ${drag && !dragging ? styles.shifting : ''}`}
            style={{ transform: `translateY(${offset(key)}px)` }}
          >
            <div className={styles.content}>{renderItem(item)}</div>
            <button
              type="button"
              className={styles.handle}
              aria-label={handleLabel(item)}
              aria-description="Drag, or use the up and down arrow keys, to reorder"
              onPointerDown={(event) => start(key, event)}
              onPointerMove={move}
              onPointerUp={end}
              onPointerCancel={end}
              onKeyDown={(event) => onKeyDown(key, event)}
            >
              <Icon name="grip" size={20} strokeWidth={3} />
            </button>
          </li>
        );
      })}
    </ul>
  );
}
