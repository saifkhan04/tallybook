import { useEffect } from 'react';
import { HapticButton } from './HapticButton.tsx';
import { Icon } from './Icon.tsx';
import styles from './Toast.module.css';

export interface ToastProps {
  message: string;
  actionLabel: string;
  onAction: () => void;
  /** Called when the message has been shown long enough. */
  onDone: () => void;
  /** How long it stays, in milliseconds. */
  duration?: number;
  /** Leaves room for a floating action above the tab bar. */
  aboveFloatingAction?: boolean;
}

/**
 * A short message above the tab bar with one action, such as "£24.90 added
 * to Groceries · Undo". It goes away by itself. Give it a new `key` for each
 * message so the timer starts again.
 */
export function Toast({ message, actionLabel, onAction, onDone, duration = 5000, aboveFloatingAction = false }: ToastProps) {
  useEffect(() => {
    const timer = setTimeout(onDone, duration);
    return () => clearTimeout(timer);
  }, [onDone, duration]);

  return (
    <div className={`${styles.toast} ${aboveFloatingAction ? styles.aboveFloatingAction : ''}`} role="status">
      <span className={styles.tick}>
        <Icon name="check" size={14} strokeWidth={3} />
      </span>
      <span className={styles.message}>{message}</span>
      <HapticButton className={styles.action} onClick={onAction}>
        {actionLabel}
      </HapticButton>
    </div>
  );
}
