import type { KeypadKey } from '../domain/money.ts';
import { hapticTap } from './haptics.ts';
import { Icon } from './Icon.tsx';
import styles from './Keypad.module.css';

const KEYS: readonly KeypadKey[] = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'delete'];

export interface KeypadProps {
  onPress: (key: KeypadKey) => void;
}

/** The on-screen number pad for typing amounts. */
export function Keypad({ onPress }: KeypadProps) {
  return (
    <div className={styles.keypad}>
      {KEYS.map((key) => (
        <button
          key={key}
          type="button"
          className={styles.key}
          aria-label={key === 'delete' ? 'Delete' : key === '.' ? 'Decimal point' : key}
          onClick={() => {
            hapticTap();
            onPress(key);
          }}
        >
          {key === 'delete' ? <Icon name="delete" size={24} /> : key}
        </button>
      ))}
    </div>
  );
}
