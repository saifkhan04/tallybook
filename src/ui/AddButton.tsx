import styles from './AddButton.module.css';
import { HapticButton } from './HapticButton.tsx';
import { Icon } from './Icon.tsx';

export interface AddButtonProps {
  onClick: () => void;
}

/** The + button fixed at the bottom of the screen. */
export function AddButton({ onClick }: AddButtonProps) {
  return (
    <HapticButton wrapClassName={styles.position} className={styles.add} aria-label="Add expense" onClick={onClick}>
      <Icon name="plus" size={26} strokeWidth={2.5} />
    </HapticButton>
  );
}
