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

/** A button revealed behind a swiped row. */
export interface SwipeAction {
  label: string;
  /** An icon name, shown above the label. */
  icon: string;
  /** Red for destructive actions such as Delete, indigo otherwise. */
  tone: 'danger' | 'accent';
  onAction: () => void;
}

export interface SwipeRowProps {
  children: ReactNode;
  /**
   * The buttons revealed by swiping left, from left to right. The last one is
   * at the outer edge (put Delete there); tapping it slides the row away first.
   */
  actions: readonly SwipeAction[];
  className?: string | undefined;
}

/** The width each button adds to how far the row stays open. */
const ACTION_WIDTH = 72;
/** The gap around the buttons. */
const ACTION_PADDING = 8;
/** Movement before a drag counts as a swipe (or a scroll). */
const SLOP = 8;
/** How much a drag past the open position still moves the row: it gives a little, then settles back. */
const RESISTANCE = 0.25;

/** Swipe rows close when another one opens, like iOS lists. */
const OPENED = 'tally:swipe-row-opened';

/**
 * Where the row sits for a drag: only to the left of its resting place, and
 * past the open position it moves more slowly, like an iOS list.
 */
function resist(offset: number, openWidth: number): number {
  if (offset > 0) return 0;
  if (-offset <= openWidth) return offset;
  return -(openWidth + (-offset - openWidth) * RESISTANCE);
}

/** A drag in progress: where the finger started, and where the row was then. */
type Drag = { id: number; x: number; y: number; start: number; mode: 'undecided' | 'swipe' | 'scroll' };

/**
 * A list row that can be swiped left to reveal action buttons, as in Mail.
 * Swiping only reveals them; an action runs when its button is tapped.
 * Vertical drags still scroll the page. Tapping the row while it's open closes
 * it instead of tapping what's inside. Actions are shortcuts: anything they do
 * must also be reachable without swiping.
 */
export function SwipeRow({ children, actions, className }: SwipeRowProps) {
  const openWidth = actions.length * ACTION_WIDTH + ACTION_PADDING;
  const fullAction = actions.at(-1);
  const id = useId();
  const rowRef = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const suppressClick = useRef(false);
  const [offset, setOffset] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [leaving, setLeaving] = useState(false);
  // The buttons are only created once the row is first swiped, so a long list
  // isn't full of hidden buttons (which makes Safari slow). They stay after that,
  // so the row can animate closed.
  const [revealed, setRevealed] = useState(false);

  const width = () => rowRef.current?.offsetWidth || 320;
  const isOpen = offset !== 0 && !dragging;

  // Close when another row opens.
  useEffect(() => {
    const onOpened = (event: Event) => {
      if ((event as CustomEvent<string>).detail !== id) setOffset(0);
    };
    window.addEventListener(OPENED, onOpened);
    return () => window.removeEventListener(OPENED, onOpened);
  }, [id]);

  /** The outer action (Delete): the row slides away first, then it runs. */
  const runOuter = () => {
    if (!fullAction) return;
    setLeaving(true);
    setOffset(-width());
    window.setTimeout(fullAction.onAction, 220);
  };
  /** Any other action: the row closes as it runs. */
  const runOther = (action: SwipeAction) => {
    setOffset(0);
    action.onAction();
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
        setRevealed(true);
        setDragging(true);
        window.dispatchEvent(new CustomEvent(OPENED, { detail: id }));
      }
    }
    if (current.mode !== 'swipe') return;
    setOffset(resist(current.start + dx, openWidth));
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
    const end = resist(current.start + (event.clientX - current.x), openWidth);
    if (event.type === 'pointercancel') setOffset(0);
    else setOffset(-end > openWidth / 2 ? -openWidth : 0);
  };

  return (
    <div className={`${styles.swipe} ${className ?? ''}`}>
      {/* The buttons grow in as the row moves; when Delete runs it stretches across as the row leaves. */}
      {revealed && (
        <div
          className={`${styles.actions} ${leaving ? styles.full : ''} ${dragging ? styles.dragging : ''}`}
          style={{ width: Math.max(-offset, 0), '--reveal': Math.min(-offset / openWidth, 1) } as CSSProperties}
          aria-hidden={!isOpen}
        >
          {actions.map((action, index) => {
            const outer = index === actions.length - 1;
            return (
              <button
                key={action.label}
                type="button"
                className={`${styles.action} ${styles[action.tone]} ${outer ? styles.outer : styles.inner}`}
                tabIndex={isOpen ? 0 : -1}
                onClick={(event) => {
                  // Let go of focus, so a sheet the action opens doesn't hand it back to this
                  // hidden button when it closes (which shows its focus ring on the next swipe).
                  event.currentTarget.blur();
                  if (outer) runOuter();
                  else runOther(action);
                }}
              >
                <span className={styles.content}>
                  <Icon name={action.icon} size={20} />
                  {action.label}
                </span>
              </button>
            );
          })}
        </div>
      )}
      <div
        ref={rowRef}
        className={`${styles.row} ${dragging ? styles.dragging : ''}`}
        // The row narrows instead of sliding away, so its start (icon and name) stays in view.
        style={{ width: offset === 0 ? undefined : `calc(100% - ${-offset}px)` }}
        // Lets the row's content make room while it's swiped (for example by hiding an icon).
        data-swiped={offset === 0 ? undefined : ''}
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
