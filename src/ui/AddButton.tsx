import styles from './AddButton.module.css';
import { HapticButton } from './HapticButton.tsx';
import { Icon } from './Icon.tsx';

export interface AddButtonProps {
  onClick: () => void;
  /** Places the button, for example above the right edge of the tab bar. */
  wrapClassName?: string | undefined;
}

/** The + button that opens quick add. */
export function AddButton({ onClick, wrapClassName }: AddButtonProps) {
  return (
    <HapticButton
      wrapClassName={`${styles.wrap} ${wrapClassName ?? ''}`}
      className={styles.add}
      aria-label="Add expense"
      onClick={onClick}
    >
      <Icon name="plus" size={26} strokeWidth={2.5} />
    </HapticButton>
  );
}
