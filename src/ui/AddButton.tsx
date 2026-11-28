import styles from './AddButton.module.css';
import { hapticTap } from './haptics.ts';
import { Icon } from './Icon.tsx';

export interface AddButtonProps {
  onClick: () => void;
}

/** The + button fixed at the bottom of the screen. */
export function AddButton({ onClick }: AddButtonProps) {
  return (
    <button
      type="button"
      className={styles.add}
      aria-label="Add expense"
      onClick={() => {
        hapticTap();
        onClick();
      }}
    >
      <Icon name="plus" size={26} strokeWidth={2.5} />
    </button>
  );
}
