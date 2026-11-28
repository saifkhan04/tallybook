import { useEffect, useRef, useState, type ReactNode } from 'react';
import styles from './Sheet.module.css';

export interface SheetProps {
  open: boolean;
  onClose: () => void;
  /** The id of the heading inside the sheet, for screen readers. */
  labelledBy: string;
  children: ReactNode;
}

/** How long the closing slide takes; matches `slide-down` in Sheet.module.css. */
const CLOSE_MS = 280;

/**
 * A bottom sheet built on the native <dialog>, which traps focus and closes on
 * Escape. It slides up when opened and back down when closed, and tapping the
 * dimmed area above it closes it. The page behind keeps its own scrolling, as
 * the iOS layout rule requires.
 */
export function Sheet({ open, onClose, labelledBy, children }: SheetProps) {
  const ref = useRef<HTMLDialogElement>(null);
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
      setClosing(false);
    };
    const onAnimationEnd = (event: AnimationEvent) => {
      if (event.target === dialog) finish();
    };
    dialog.addEventListener('animationend', onAnimationEnd);
    // Fallback for when no animation runs (Reduce Motion, or browsers without it).
    const timer = window.setTimeout(finish, CLOSE_MS + 60);
    return () => {
      dialog.removeEventListener('animationend', onAnimationEnd);
      window.clearTimeout(timer);
    };
  }, [open]);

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
        if (event.target === event.currentTarget) onClose();
      }}
    >
      {mounted && (
        <div className={styles.body}>
          <div className={styles.handle} aria-hidden="true" />
          {children}
        </div>
      )}
    </dialog>
  );
}
