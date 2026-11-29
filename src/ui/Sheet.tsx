import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import styles from './Sheet.module.css';

export interface SheetProps {
  open: boolean;
  onClose: () => void;
  /** The id of the heading inside the sheet, for screen readers. */
  labelledBy: string;
  children: ReactNode;
}

/** How long the closing slide takes; matches `.closing` in Sheet.module.css. */
const CLOSE_MS = 480;
/** Elements with this attribute (and the handle) can be dragged down to close the sheet. */
export const SHEET_GRAB_ATTRIBUTE = 'data-sheet-grab';

interface Drag {
  pointerId: number;
  startY: number;
  lastY: number;
  lastTime: number;
  velocity: number;
  dragging: boolean;
}

/**
 * A bottom sheet built on the native <dialog>, which traps focus and closes on
 * Escape. It slides up when opened and back down when closed. It can be
 * dragged down by its handle or header to close, and tapping the dimmed area
 * above it closes it too. The page behind keeps its own scrolling, as the iOS
 * layout rule requires.
 */
export function Sheet({ open, onClose, labelledBy, children }: SheetProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const drag = useRef<Drag | null>(null);
  const backdropPointer = useRef<number | null>(null);
  // While closing, the content stays on screen until the slide-down ends.
  const [closing, setClosing] = useState(false);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    setClosing(!open);
  }
  const mounted = open || closing;

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;

    if (open) {
      if (!dialog.open) {
        dialog.style.transform = '';
        if (typeof dialog.showModal === 'function') dialog.showModal();
        else dialog.setAttribute('open', '');
        // Focus the sheet itself rather than its first button, so no focus ring
        // shows on Cancel. Keyboard users can still Tab to every control.
        dialog.focus({ preventScroll: true });
      }
      return;
    }

    if (!dialog.open) return;
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      if (typeof dialog.close === 'function') dialog.close();
      else dialog.removeAttribute('open');
      dialog.style.transform = '';
      dialog.style.transition = '';
      setClosing(false);
    };
    const onAnimationEnd = (event: AnimationEvent) => {
      if (event.target === dialog) finish();
    };
    dialog.addEventListener('animationend', onAnimationEnd);
    // Fallback for when no animation runs (Reduce Motion, or browsers without it).
    const timer = window.setTimeout(finish, CLOSE_MS + 80);
    return () => {
      dialog.removeEventListener('animationend', onAnimationEnd);
      window.clearTimeout(timer);
    };
  }, [open]);

  const onPointerDown = (event: ReactPointerEvent<HTMLDialogElement>) => {
    backdropPointer.current = event.button === 0 && event.target === event.currentTarget ? event.pointerId : null;
    if (!(event.target instanceof Element) || !event.target.closest(`[${SHEET_GRAB_ATTRIBUTE}]`)) return;
    drag.current = {
      pointerId: event.pointerId,
      startY: event.clientY,
      lastY: event.clientY,
      lastTime: event.timeStamp,
      velocity: 0,
      dragging: false,
    };
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDialogElement>) => {
    const current = drag.current;
    const dialog = ref.current;
    if (!current || !dialog || event.pointerId !== current.pointerId) return;
    const distance = event.clientY - current.startY;
    if (!current.dragging) {
      // A small wobble is still a tap; only a clear pull down starts a drag.
      if (distance < 8) return;
      current.dragging = true;
      dialog.setPointerCapture?.(event.pointerId);
      dialog.style.transition = 'none';
    }
    const elapsed = event.timeStamp - current.lastTime;
    if (elapsed > 0) current.velocity = (event.clientY - current.lastY) / elapsed;
    current.lastY = event.clientY;
    current.lastTime = event.timeStamp;
    // Follows the finger down; resists being pulled above its resting place.
    const offset = distance > 0 ? distance : distance / 5;
    dialog.style.transform = `translateY(${offset}px)`;
  };

  const endDrag = (event: ReactPointerEvent<HTMLDialogElement>, cancelled: boolean) => {
    if (cancelled || event.target !== event.currentTarget || backdropPointer.current !== event.pointerId) {
      backdropPointer.current = null;
    }
    const current = drag.current;
    const dialog = ref.current;
    drag.current = null;
    if (!current || !dialog || !current.dragging) return;

    // The tap that ends a drag shouldn't also press the button under the finger.
    const swallow = (click: Event) => {
      click.stopPropagation();
      click.preventDefault();
    };
    dialog.addEventListener('click', swallow, { capture: true, once: true });
    window.setTimeout(() => dialog.removeEventListener('click', swallow, { capture: true }), 0);

    const distance = event.clientY - current.startY;
    const farEnough = distance > dialog.offsetHeight * 0.25;
    const flicked = current.velocity > 0.45 && distance > 0;
    if (!cancelled && (farEnough || flicked)) {
      // `.closing` slides on from wherever the finger left the sheet.
      dialog.style.transition = '';
      onClose();
    } else {
      dialog.style.transition = 'transform 300ms cubic-bezier(0.32, 0.72, 0, 1)';
      dialog.style.transform = '';
    }
  };

  return (
    <dialog
      ref={ref}
      tabIndex={-1}
      className={`${styles.sheet} ${closing ? styles.closing : ''}`}
      aria-labelledby={labelledBy}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        // Focusing a field can move the sheet before the tap finishes. Only a
        // tap that started and ended on the backdrop should dismiss it.
        const dismiss = backdropPointer.current !== null && event.target === event.currentTarget;
        backdropPointer.current = null;
        if (dismiss) onClose();
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={(event) => endDrag(event, false)}
      onPointerCancel={(event) => endDrag(event, true)}
    >
      {mounted && (
        <div className={styles.body}>
          <div className={styles.handle} aria-hidden="true" {...{ [SHEET_GRAB_ATTRIBUTE]: '' }}>
            <span />
          </div>
          {children}
        </div>
      )}
    </dialog>
  );
}
