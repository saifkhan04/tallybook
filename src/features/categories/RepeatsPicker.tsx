import type { RecurringKind } from '../../domain/model.ts';
import { HapticButton } from '../../ui/HapticButton.tsx';
import styles from './Categories.module.css';

const OPTIONS: readonly { value: RecurringKind | null; label: string }[] = [
  { value: null, label: 'Never' },
  { value: 'bill', label: 'Bill' },
  { value: 'subscription', label: 'Subscription' },
];

export interface RepeatsPickerProps {
  labelledBy: string;
  value: RecurringKind | null;
  onChange: (value: RecurringKind | null) => void;
}

/** Whether a category's expenses repeat: never, as a bill (if chosen) or as a subscription (always). */
export function RepeatsPicker({ labelledBy, value, onChange }: RepeatsPickerProps) {
  return (
    <div role="radiogroup" aria-labelledby={labelledBy} className={styles.segmented}>
      {OPTIONS.map((option) => {
        const on = option.value === value;
        return (
          <HapticButton
            key={option.label}
            role="radio"
            aria-checked={on}
            className={`${styles.segment} ${on ? styles.segmentOn : ''}`}
            onClick={() => onChange(option.value)}
          >
            {option.label}
          </HapticButton>
        );
      })}
    </div>
  );
}

export const REPEATS_HINT = 'Subscriptions always repeat. A bill can be one-off or repeat. Other categories never repeat.';
