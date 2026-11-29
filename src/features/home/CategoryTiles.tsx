import type { LedgerCategoryView } from '../../data/ledgers.ts';
import type { Id } from '../../domain/model.ts';
import { formatPence, type Pence } from '../../domain/money.ts';
import { CategoryIcon } from '../../ui/CategoryIcon.tsx';
import { categoryStyle } from '../../ui/categoryStyle.ts';
import { HapticButton } from '../../ui/HapticButton.tsx';
import { Icon } from '../../ui/Icon.tsx';
import { ReorderGrid } from '../../ui/ReorderGrid.tsx';
import styles from './CategoryTiles.module.css';

export interface CategoryTilesProps {
  categories: readonly LedgerCategoryView[];
  budgets: ReadonlyMap<Id, Pence>;
  spent: ReadonlyMap<Id, Pence>;
  /** Opens a category's detail. */
  onOpen: (ledgerCategoryId: Id) => void;
  editing: boolean;
  onReorder: (ids: Id[]) => Promise<void>;
}

/** Whole pounds without pence when there are none: "£220" or "£64.99". */
const shortPounds = (amount: Pence) =>
  amount % 100 === 0 ? `£${(amount / 100).toLocaleString('en-GB')}` : formatPence(amount);

/** Each category's spending against its budget, two to a row. Tapping one opens its detail. */
export function CategoryTiles({ categories, budgets, spent, onOpen, editing, onReorder }: CategoryTilesProps) {
  return (
    <ReorderGrid
      items={categories}
      getKey={(item) => item.ledgerCategory.id}
      label="Categories"
      className={styles.tiles}
      editing={editing}
      onReorder={onReorder}
      handleLabel={(item) => `Move ${item.category.name}`}
      renderItem={({ ledgerCategory, category }) => {
        const budget = budgets.get(ledgerCategory.id) ?? 0;
        const used = spent.get(ledgerCategory.id) ?? 0;
        const over = budget > 0 && used > budget;
        const share = budget > 0 ? Math.min(used / budget, 1) : 0;
        let left: string;
        if (budget === 0) left = 'No budget';
        else if (over) left = `${formatPence(used - budget)} over`;
        else if (used === budget) left = 'Fully spent';
        else left = `${formatPence(budget - used)} left`;

        const content = (
          <>
            <span className={styles.head}>
              <CategoryIcon icon={category.icon} colour={category.colour} size="tiny" />
              <span className={styles.name}>{category.name}</span>
            </span>
            <span className={styles.amounts}>
              {formatPence(used)}
              {budget > 0 && <span className={styles.of}> of {shortPounds(budget)}</span>}
            </span>
            {budget > 0 && (
              <span
                className={styles.track}
                role="img"
                aria-label={`${Math.round((used / budget) * 100)}% of the ${category.name} budget spent`}
              >
                <span className={`${styles.fill} ${over ? styles.fillOver : ''}`} style={{ width: `${share * 100}%` }} />
              </span>
            )}
            <span className={styles.foot}>
              <span className={`${styles.left} ${over ? styles.leftOver : ''}`}>
                {over && <Icon name="alert" size={14} strokeWidth={2.5} />}
                {left}
              </span>
              <span className={styles.chevron} hidden={editing}>
                <Icon name="chevron-right" size={16} strokeWidth={2.5} />
              </span>
            </span>
          </>
        );
        return (
          <div className={styles.cell} style={categoryStyle(category.colour)}>
            {editing ? <div className={styles.tile}>{content}</div> : (
              <HapticButton wrapClassName={styles.tileWrap} className={styles.tile} onClick={() => onOpen(ledgerCategory.id)}>
                {content}
              </HapticButton>
            )}
          </div>
        );
      }}
    />
  );
}
