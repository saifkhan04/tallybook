import { Icon } from './Icon.tsx';
import styles from './MenuChip.module.css';

export interface MenuChipProps {
  /** What the chip chooses, for screen readers. */
  label: string;
  value: string;
  /** The chosen option's name, shown on the chip. */
  shown: string;
  /** Options with a `group` are listed under that heading, after the ones without. */
  options: readonly { value: string; label: string; group?: string }[];
  onChange: (value: string) => void;
}

/** A chip that opens a menu of options. A transparent native <select> covers it, so the iPhone shows its own menu. */
export function MenuChip({ label, value, shown, options, onChange }: MenuChipProps) {
  return (
    <label className={styles.chip}>
      <span className={styles.face} aria-hidden="true">
        {shown}
        <Icon name="chevron-down" size={14} strokeWidth={2.5} />
      </span>
      <select
        aria-label={label}
        className={styles.select}
        value={value}
        onChange={(event) => {
          // Let go of focus once a choice is made, so the chip doesn't stay highlighted.
          event.target.blur();
          onChange(event.target.value);
        }}
      >
        {options
          .filter((option) => option.group === undefined)
          .map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        {[...new Set(options.flatMap((option) => (option.group === undefined ? [] : [option.group])))].map((group) => (
          <optgroup key={group} label={group}>
            {options
              .filter((option) => option.group === group)
              .map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
          </optgroup>
        ))}
      </select>
    </label>
  );
}
