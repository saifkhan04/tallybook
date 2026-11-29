import { useId } from 'react';
import type { CategoryColour } from '../domain/model.ts';
import { CategoryIcon } from './CategoryIcon.tsx';
import styles from './ExpenseList.module.css';
import { HapticButton, HapticSwitch } from './HapticButton.tsx';
import { SwipeRow } from './SwipeRow.tsx';

/** One expense as a list shows it. */
export interface ExpenseListRow {
  id: string;
  title: string;
  detail: string;
  /** Already formatted, such as "£6.45". */
  amount: string;
  icon: string;
  colour: CategoryColour;
  /** Added by a recurring payment: shows a small repeat badge. */
  repeats: boolean;
}

/** A day's expenses under a heading such as "Today" with the day's total. */
export interface ExpenseListSection {
  key: string;
  title: string;
  total: string;
  rows: ExpenseListRow[];
}

export interface ExpenseListProps {
  sections: readonly ExpenseListSection[];
  /** Tap, or Edit after swiping. */
  onOpen: (id: string) => void;
  /** Delete after swiping. */
  onDelete: (id: string) => void;
}

/**
 * Expenses grouped by day, in cards. Tapping a row opens it; swiping it left
 * shows Edit and Delete.
 */
export function ExpenseList({ sections, onOpen, onDelete }: ExpenseListProps) {
  // Every row plays its haptic through this one switch: a switch per row slows Safari down on long lists.
  const switchId = useId();
  return (
    <>
      <HapticSwitch id={switchId} />
      {sections.map((section) => (
        <section key={section.key} className={styles.day} aria-labelledby={`day-${section.key}`}>
          <h2 id={`day-${section.key}`} className={styles.dayHeader}>
            <span>{section.title}</span>
            <span>{section.total}</span>
          </h2>
          <ul className={styles.list}>
            {section.rows.map((row) => (
              <li key={row.id}>
                <SwipeRow
                  actions={[
                    { label: 'Edit', icon: 'pencil', tone: 'accent', onAction: () => onOpen(row.id) },
                    { label: 'Delete', icon: 'trash', tone: 'danger', onAction: () => onDelete(row.id) },
                  ]}
                >
                  <HapticButton
                    wrapClassName={styles.rowWrap}
                    className={styles.row}
                    switchId={switchId}
                    onClick={() => onOpen(row.id)}
                  >
                    <CategoryIcon icon={row.icon} colour={row.colour} repeats={row.repeats} />
                    <span className={styles.rowText}>
                      <span className={styles.rowTitle}>{row.title}</span>
                      {row.detail && <span className={styles.rowDetail}>{row.detail}</span>}
                    </span>
                    <span className={styles.rowAmount}>{row.amount}</span>
                  </HapticButton>
                </SwipeRow>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}
