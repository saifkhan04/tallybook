import type { KeypadKey } from '../domain/money.ts';
import { HapticButton } from './HapticButton.tsx';
import { Icon } from './Icon.tsx';
import styles from './Keypad.module.css';

const KEYS: readonly KeypadKey[] = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'delete'];

export interface KeypadProps {
  onPress: (key: KeypadKey) => void;
  /** Sets the keypad's size; the four rows of keys share its height. */
  className?: string | undefined;
}

/** The on-screen number pad for typing amounts. Every key gives a light haptic tap. */
export function Keypad({ onPress, className }: KeypadProps) {
  return (
    <div className={`${styles.keypad} ${className ?? ''}`}>
      {KEYS.map((key) => (
        <HapticButton
          key={key}
          className={styles.key}
          aria-label={key === 'delete' ? 'Delete' : key === '.' ? 'Decimal point' : key}
          onClick={() => onPress(key)}
        >
          {key === 'delete' ? <Icon name="delete" size={24} /> : key}
        </HapticButton>
      ))}
    </div>
  );
}
