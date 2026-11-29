import { useState } from 'react';
import type { Period } from '../../domain/model.ts';
import type { PeriodKey } from '../../domain/budget.ts';
import { HapticButton } from '../../ui/HapticButton.tsx';
import { Icon } from '../../ui/Icon.tsx';
import { SHEET_GRAB_ATTRIBUTE } from '../../ui/Sheet.tsx';
import styles from './PeriodPicker.module.css';

export const PERIOD_PICKER_TITLE_ID = 'period-picker-title';

export interface PeriodPickerProps {
  period: Period;
  /** The month (or year) Home shows now. */
  selectedKey: PeriodKey;
  /** This month (or year): nothing later can be picked. */
  currentKey: PeriodKey;
  /** The first month (or year) with spending or a budget: nothing earlier can be picked. */
  earliestKey: PeriodKey;
  onPick: (key: PeriodKey) => void;
  onClose: () => void;
}

const MONTHS = Array.from({ length: 12 }, (_, i) => {
  const long = new Date(2026, i, 1).toLocaleString('en-GB', { month: 'long' });
  // Three letters for every month (en-GB's short form is "Sept").
  return { number: String(i + 1).padStart(2, '0'), short: long.slice(0, 3), long };
});

/**
 * Jump straight to a month: the year's twelve months in a grid, with arrows
 * for the year. A yearly ledger shows its years instead.
 */
export function PeriodPicker({ period, selectedKey, currentKey, earliestKey, onPick, onClose }: PeriodPickerProps) {
  const firstYear = Number(earliestKey.slice(0, 4));
  const lastYear = Number(currentKey.slice(0, 4));
  const [year, setYear] = useState(() => Number(selectedKey.slice(0, 4)));
  const unit = period === 'month' ? 'month' : 'year';

  const cell = (key: PeriodKey, text: string, label: string) => {
    const selected = key === selectedKey;
    const current = key === currentKey;
    return (
      <HapticButton
        key={key}
        wrapClassName={styles.cellWrap}
        className={`${styles.cell} ${selected ? styles.selected : ''} ${current ? styles.current : ''}`}
        aria-label={label}
        aria-pressed={selected}
        aria-current={current ? 'date' : undefined}
        disabled={key < earliestKey || key > currentKey}
        onClick={() => onPick(key)}
      >
        {text}
      </HapticButton>
    );
  };

  const years = Array.from({ length: lastYear - firstYear + 1 }, (_, i) => String(firstYear + i));

  return (
    <div className={styles.picker}>
      <header className={styles.header} {...{ [SHEET_GRAB_ATTRIBUTE]: '' }}>
        <h1 id={PERIOD_PICKER_TITLE_ID} className={styles.title}>Choose {unit}</h1>
        <HapticButton aria-label="Close" className={styles.close} onClick={onClose}>
          <span className={styles.closeCircle}>
            <Icon name="x" size={16} strokeWidth={2.5} />
          </span>
        </HapticButton>
      </header>

      {period === 'month' ? (
        <>
          <div className={styles.yearRow}>
            <HapticButton
              className={styles.arrow}
              aria-label="Previous year"
              disabled={year <= firstYear}
              onClick={() => setYear(year - 1)}
            >
              <Icon name="chevron-left" size={18} strokeWidth={2.25} />
            </HapticButton>
            <p className={styles.year} aria-live="polite">{year}</p>
            <HapticButton
              className={styles.arrow}
              aria-label="Next year"
              disabled={year >= lastYear}
              onClick={() => setYear(year + 1)}
            >
              <Icon name="chevron-right" size={18} strokeWidth={2.25} />
            </HapticButton>
          </div>
          <div className={styles.grid} role="group" aria-label={`Months of ${year}`}>
            {MONTHS.map((m) => cell(`${year}-${m.number}`, m.short, `${m.long} ${year}`))}
          </div>
        </>
      ) : (
        <div className={styles.grid} role="group" aria-label="Years">
          {years.map((y) => cell(y, y, y))}
        </div>
      )}
    </div>
  );
}
