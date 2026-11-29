import { HapticButton } from './HapticButton.tsx';
import { Icon } from './Icon.tsx';
import styles from './AddRow.module.css';

/**
 * A labelled "+ Add …" row in its own card, used on list pages in Settings, so
 * the round + in the tab bar only ever means "add an expense".
 */
export function AddRow({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <HapticButton wrapClassName={styles.wrap} className={styles.row} onClick={onClick}>
      <span className={styles.dot} aria-hidden="true">
        <Icon name="plus" size={14} strokeWidth={3.5} />
      </span>
      {label}
    </HapticButton>
  );
}
