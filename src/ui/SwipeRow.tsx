import {
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import { Icon } from './Icon.tsx';
import styles from './SwipeRow.module.css';

export interface SwipeRowProps {
  children: ReactNode;
  /** The red action revealed behind the row, such as "Delete". */
  actionLabel: string;
  /** An icon name for the action, shown above its label. */
  actionIcon: string;
  onAction: () => void;
  className?: string | undefined;
}

/** How far the row stays open to show the action button. */
const OPEN_WIDTH = 88;
/** Movement before a drag counts as a swipe (or a scroll). */
const SLOP = 8;
/** A swipe past this share of the row's width runs the action straight away. */
const FULL_SWIPE = 0.6;

/** Swipe rows close when another one opens, like iOS lists. */
const OPENED = 'tally:swipe-row-opened';

/** A drag in progress: where the finger started, and where the row was then. */
type Drag = { id: number; x: number; y: number; start: number; mode: 'undecided' | 'swipe' | 'scroll' };

/**
 * A list row that can be swiped left to reveal one red action, as in Mail.
 * A short swipe leaves the action showing; a long one runs it straight away.
 * Vertical drags still scroll the page. Tapping the row while it's open closes
 * it instead of tapping what's inside. The action is a shortcut: anything it
 * does must also be reachable without swiping.
 */
export function SwipeRow({ children, actionLabel, actionIcon, onAction, className }: SwipeRowProps) {
  const id = useId();
  const rowRef = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const suppressClick = useRef(false);
  const [offset, setOffset] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [leaving, setLeaving] = useState(false);

  const width = () => rowRef.current?.offsetWidth || 320;
  const isOpen = offset !== 0 && !dragging;
  const pastFull = -offset > width() * FULL_SWIPE;

  // Close when another row opens.
  useEffect(() => {
    const onOpened = (event: Event) => {
      if ((event as CustomEvent<string>).detail !== id) setOffset(0);
    };
    window.addEventListener(OPENED, onOpened);
    return () => window.removeEventListener(OPENED, onOpened);
  }, [id]);

  const run = () => {
    setLeaving(true);
    setOffset(-width());
    // Let the row slide away before the list changes.
    window.setTimeout(onAction, 220);
  };

  const onPointerDown = (event: ReactPointerEvent) => {
    if (leaving || (event.pointerType === 'mouse' && event.button !== 0)) return;
    drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, start: offset, mode: 'undecided' };
  };

  const onPointerMove = (event: ReactPointerEvent) => {
    const current = drag.current;
    if (!current || current.id !== event.pointerId) return;
    const dx = event.clientX - current.x;
    const dy = event.clientY - current.y;
    if (current.mode === 'undecided') {
      if (Math.abs(dy) > SLOP && Math.abs(dy) >= Math.abs(dx)) current.mode = 'scroll';
      else if (Math.abs(dx) > SLOP) {
        current.mode = 'swipe';
        setDragging(true);
        window.dispatchEvent(new CustomEvent(OPENED, { detail: id }));
      }
    }
    if (current.mode !== 'swipe') return;
    // Only to the left of where the row rests.
    setOffset(Math.min(current.start + dx, 0));
  };

  const onPointerEnd = (event: ReactPointerEvent) => {
    const current = drag.current;
    if (!current || current.id !== event.pointerId) return;
    drag.current = null;
    if (current.mode !== 'swipe') return;
    // Ignore the click a swipe may end with, but only right after it.
    suppressClick.current = true;
    window.setTimeout(() => {
      suppressClick.current = false;
    }, 400);
    setDragging(false);
    // Decide from where the finger ended, not the last drawn frame, which may lag behind a quick flick.
    const end = Math.min(current.start + (event.clientX - current.x), 0);
    if (event.type === 'pointercancel') setOffset(0);
    else if (-end > width() * FULL_SWIPE) run();
    else setOffset(-end > OPEN_WIDTH / 2 ? -OPEN_WIDTH : 0);
  };

  return (
    <div className={`${styles.swipe} ${className ?? ''}`}>
      {/* The button grows in as the row moves, and stretches across on a long swipe. */}
      <div
        className={`${styles.action} ${pastFull || leaving ? styles.actionFull : ''} ${dragging ? styles.dragging : ''}`}
        style={{ width: Math.max(-offset, 0), '--reveal': Math.min(-offset / OPEN_WIDTH, 1) } as CSSProperties}
        aria-hidden={!isOpen}
      >
        <button type="button" className={styles.actionButton} tabIndex={isOpen ? 0 : -1} onClick={run}>
          <span className={styles.actionContent}>
            <Icon name={actionIcon} size={20} />
            {actionLabel}
          </span>
        </button>
      </div>
      <div
        ref={rowRef}
        className={`${styles.row} ${dragging ? styles.dragging : ''}`}
        style={{ transform: offset === 0 ? undefined : `translateX(${offset}px)` }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        onClickCapture={(event) => {
          // The click a swipe can end with is ignored: it isn't a tap.
          if (suppressClick.current) {
            event.preventDefault();
            event.stopPropagation();
            suppressClick.current = false;
            return;
          }
          // Tapping an open row just closes it.
          if (isOpen) {
            event.preventDefault();
            event.stopPropagation();
            setOffset(0);
          }
        }}
      >
        {children}
      </div>
    </div>
  );
}
