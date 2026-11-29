import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { Icon } from './Icon.tsx';
import styles from './ReorderGrid.module.css';

interface ReorderGridProps<T> {
  items: readonly T[];
  getKey: (item: T) => string;
  renderItem: (item: T) => ReactNode;
  handleLabel: (item: T) => string;
  label: string;
  editing: boolean;
  className?: string | undefined;
  onReorder: (keys: string[]) => Promise<void>;
}
interface Position { key: string; x: number; y: number }
interface Drag {
  key: string;
  startX: number;
  startY: number;
  positions: Position[];
  dx: number;
  dy: number;
}

const moveTo = (keys: readonly string[], key: string, to: number) => {
  const rest = keys.filter((k) => k !== key);
  return [...rest.slice(0, to), key, ...rest.slice(to)];
};

function target(drag: Drag): number {
  const start = drag.positions.find((p) => p.key === drag.key)!;
  const x = start.x + drag.dx;
  const y = start.y + drag.dy;
  let nearest = 0;
  let distance = Infinity;
  drag.positions.forEach((p, index) => {
    const next = (p.x - x) ** 2 + (p.y - y) ** 2;
    if (next < distance) { nearest = index; distance = next; }
  });
  return nearest;
}

/** A responsive grid with touch handles and keyboard reordering; ordinary tiles remain scrollable. */
export function ReorderGrid<T>({ items, getKey, renderItem, handleLabel, label, editing, className, onReorder }: ReorderGridProps<T>) {
  const list = useRef<HTMLUListElement>(null);
  const current = useRef<Drag | null>(null);
  const pointer = useRef({ x: 0, y: 0 });
  const focusKey = useRef<string | null>(null);
  const handles = useRef(new Map<string, HTMLButtonElement>());
  const [drag, setDrag] = useState<Drag | null>(null);
  const [pending, setPending] = useState<string[] | null>(null);
  const [saving, setSaving] = useState(false);
  const keys = items.map(getKey);
  const sameSet = pending?.length === keys.length && pending.every((key) => keys.includes(key));
  const shown = sameSet ? pending : keys;
  const byKey = new Map(items.map((item) => [getKey(item), item]));
  if (pending && (!sameSet || pending.join() === keys.join())) setPending(null);

  useLayoutEffect(() => {
    if (!saving && focusKey.current) {
      handles.current.get(focusKey.current)?.focus();
      focusKey.current = null;
    }
  });

  const draggingNow = drag !== null;
  useEffect(() => {
    if (!draggingNow || !window.requestAnimationFrame) return;
    let frame: number;
    const scroll = () => {
      const value = current.current;
      if (!value) return;
      const y = pointer.current.y;
      // Leave room above the fixed tab bar when dragging toward the bottom.
      const delta = y < 72 ? -8 : y > window.innerHeight - 120 ? 8 : 0;
      if (delta) {
        const before = window.scrollY;
        window.scrollBy(0, delta);
        if (window.scrollY !== before) {
          current.current = { ...value, dy: y + window.scrollY - value.startY };
          setDrag(current.current);
        }
      }
      frame = window.requestAnimationFrame(scroll);
    };
    frame = window.requestAnimationFrame(scroll);
    return () => window.cancelAnimationFrame(frame);
  }, [draggingNow]);

  const commit = async (order: string[]) => {
    if (order.join() === shown.join()) return;
    setPending(order);
    setSaving(true);
    try { await onReorder(order); }
    catch { setPending(null); }
    finally { setSaving(false); }
  };
  const start = (key: string, event: PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0 || !list.current) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const positions = [...list.current.children].map((li, i) => {
      const box = li.getBoundingClientRect();
      return { key: shown[i]!, x: box.left + box.width / 2, y: box.top + box.height / 2 + window.scrollY };
    });
    pointer.current = { x: event.clientX, y: event.clientY };
    current.current = { key, startX: event.clientX, startY: event.clientY + window.scrollY, positions, dx: 0, dy: 0 };
    setDrag(current.current);
  };
  const update = (event: PointerEvent<HTMLButtonElement>) => {
    const value = current.current;
    if (!value) return;
    pointer.current = { x: event.clientX, y: event.clientY };
    current.current = { ...value, dx: event.clientX - value.startX, dy: event.clientY + window.scrollY - value.startY };
    setDrag(current.current);
  };
  const cancel = () => { current.current = null; setDrag(null); };
  const end = (event: PointerEvent<HTMLButtonElement>) => {
    // Drop uses this event's coordinates, even if the last render hasn't caught up.
    update(event);
    const value = current.current;
    cancel();
    if (value) void commit(moveTo(shown, value.key, target(value)));
  };
  const keyboard = (key: string, event: KeyboardEvent<HTMLButtonElement>) => {
    const rows = [...(list.current?.children ?? [])].map((li) => li.getBoundingClientRect());
    const columns = rows.filter((row) => row.top === rows[0]?.top).length || 1;
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns }[event.key];
    if (step === undefined) return;
    event.preventDefault();
    const to = shown.indexOf(key) + step;
    if (to >= 0 && to < shown.length) { focusKey.current = key; void commit(moveTo(shown, key, to)); }
  };
  const reordered = drag ? moveTo(shown, drag.key, target(drag)) : shown;
  return (
    <ul ref={list} className={`${styles.grid} ${className ?? ''}`} aria-label={label}>
      {shown.map((key, index) => {
        const item = byKey.get(key)!;
        const position = drag?.positions[index];
        const destination = drag?.positions[reordered.indexOf(key)];
        const dragging = drag?.key === key;
        const dx = dragging ? drag.dx : position && destination ? destination.x - position.x : 0;
        const dy = dragging ? drag.dy : position && destination ? destination.y - position.y : 0;
        return (
          <li key={key} className={`${styles.item} ${dragging ? styles.dragging : ''}`} style={{ transform: drag ? `translate(${dx}px, ${dy}px)` : undefined }}>
            {renderItem(item)}
            {editing && <button ref={(element) => { if (element) handles.current.set(key, element); else handles.current.delete(key); }} type="button" className={styles.handle} aria-label={handleLabel(item)} aria-description="Drag, or use the arrow keys, to reorder" disabled={saving}
              onPointerDown={(event) => start(key, event)} onPointerMove={update} onPointerUp={end} onPointerCancel={cancel} onLostPointerCapture={cancel}
              onKeyDown={(event) => keyboard(key, event)}>
              <Icon name="grip" size={18} />
            </button>}
          </li>
        );
      })}
    </ul>
  );
}
