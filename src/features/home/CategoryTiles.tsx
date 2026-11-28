import type { LedgerCategoryView } from '../../data/ledgers.ts';
import type { Id } from '../../domain/model.ts';
import { formatPence, type Pence } from '../../domain/money.ts';
import { CategoryIcon } from '../../ui/CategoryIcon.tsx';
import { categoryStyle } from '../../ui/categoryStyle.ts';
import { Icon } from '../../ui/Icon.tsx';
import styles from './CategoryTiles.module.css';

export interface CategoryTilesProps {
  categories: readonly LedgerCategoryView[];
  budgets: ReadonlyMap<Id, Pence>;
  spent: ReadonlyMap<Id, Pence>;
}

/** Whole pounds without pence when there are none: "£220" or "£64.99". */
const shortPounds = (amount: Pence) =>
  amount % 100 === 0 ? `£${(amount / 100).toLocaleString('en-GB')}` : formatPence(amount);

/** Each category's spending against its budget, two to a row. */
export function CategoryTiles({ categories, budgets, spent }: CategoryTilesProps) {
  return (
    <ul className={styles.tiles} aria-label="Categories">
      {categories.map(({ ledgerCategory, category }) => {
        const budget = budgets.get(ledgerCategory.id) ?? 0;
        const used = spent.get(ledgerCategory.id) ?? 0;
        const over = budget > 0 && used > budget;
        const share = budget > 0 ? Math.min(used / budget, 1) : 0;
        let left: string;
        if (budget === 0) left = 'No budget';
        else if (over) left = `${formatPence(used - budget)} over`;
        else if (used === budget) left = 'Fully spent';
        else left = `${formatPence(budget - used)} left`;

        return (
          <li key={ledgerCategory.id} className={styles.tile} style={categoryStyle(category.colour)}>
            <div className={styles.head}>
              <CategoryIcon icon={category.icon} colour={category.colour} size="small" />
              <span className={styles.name}>{category.name}</span>
            </div>
            <p className={styles.amounts}>
              {formatPence(used)}
              {budget > 0 && <span className={styles.of}> / {shortPounds(budget)}</span>}
            </p>
            {budget > 0 && (
              <div
                className={styles.track}
                role="img"
                aria-label={`${Math.round((used / budget) * 100)}% of the ${category.name} budget spent`}
              >
                <div className={`${styles.fill} ${over ? styles.fillOver : ''}`} style={{ width: `${share * 100}%` }} />
              </div>
            )}
            <p className={`${styles.left} ${over ? styles.leftOver : ''}`}>
              {over && <Icon name="alert" size={14} strokeWidth={2.5} />}
              {left}
            </p>
          </li>
        );
      })}
    </ul>
  );
}
