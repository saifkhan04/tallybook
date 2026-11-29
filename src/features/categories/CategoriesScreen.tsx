import { useLiveQuery } from 'dexie-react-hooks';
import { listCategoryGroups, type CategoryListItem } from '../../data/categories.ts';
import { getDatabase } from '../../data/db.ts';
import type { Id, Ledger } from '../../domain/model.ts';
import { CategoryIcon } from '../../ui/CategoryIcon.tsx';
import { HapticButton } from '../../ui/HapticButton.tsx';
import { Icon } from '../../ui/Icon.tsx';
import styles from './Categories.module.css';

export interface CategoriesScreenProps {
  onBack: () => void;
  onNew: () => void;
  onOpen: (categoryId: Id) => void;
}

const TYPE = { bill: 'Bill', subscription: 'Subscription' } as const;

const subcategories = (count: number) =>
  count === 0 ? 'No subcategories' : count === 1 ? '1 subcategory' : `${count} subcategories`;

/**
 * The shared list of categories that ledgers pick from, grouped by ledger so
 * one is quick to find. A category in two ledgers shows under both.
 */
export function CategoriesScreen({ onBack, onNew, onOpen }: CategoriesScreenProps) {
  const db = getDatabase();
  const data = useLiveQuery(() => listCategoryGroups(db), [db]);
  if (!data) return null;

  const list = (items: CategoryListItem[], ledger: Ledger | null, muted = false) => (
    <div className={styles.card}>
      <ul className={`${styles.list} ${muted ? styles.muted : ''}`}>
        {items.map(({ category, ledgers, subcategoryCount }) => {
          const elsewhere = ledgers.filter((l) => l.id !== ledger?.id).map((l) => l.name);
          const detail = [
            subcategories(subcategoryCount),
            ...(elsewhere.length > 0 ? [`${ledger ? 'also in' : 'in'} ${elsewhere.join(', ')}`] : []),
          ].join(' · ');
          return (
            <li key={category.id}>
              <HapticButton wrapClassName={styles.rowWrap} className={styles.row} onClick={() => onOpen(category.id)}>
                <CategoryIcon icon={category.icon} colour={category.colour} />
                <span className={styles.rowText}>
                  <span className={styles.rowName}>{category.name}</span>
                  <span className={styles.rowDetail}>{detail}</span>
                </span>
                {category.recurring && <span className={styles.type}>{TYPE[category.recurring]}</span>}
                <span className={styles.chevron}>
                  <Icon name="chevron-right" size={16} strokeWidth={2.5} />
                </span>
              </HapticButton>
            </li>
          );
        })}
      </ul>
    </div>
  );

  return (
    <main className={styles.screen}>
      <div className={styles.topBar}>
        <HapticButton className={styles.back} onClick={onBack}>
          <Icon name="chevron-left" size={20} strokeWidth={2.5} />
          Settings
        </HapticButton>
        <HapticButton className={styles.add} aria-label="New category" onClick={onNew}>
          <Icon name="plus" size={24} strokeWidth={2.5} />
        </HapticButton>
      </div>
      <h1 className={styles.title}>Categories</h1>
      <p className={styles.caption}>One shared list. Ledgers pick from it, and each ledger keeps its own spending.</p>
      {data.groups.map((group) => (
        <section key={group.ledger?.id ?? 'none'} aria-label={group.ledger?.name ?? 'In no ledger'}>
          <h2 className={`${styles.sectionTitle} ${styles.groupTitle}`}>
            {group.ledger && <CategoryIcon icon={group.ledger.icon} colour={group.ledger.colour} size="tiny" />}
            {group.ledger?.name ?? 'In no ledger'}
          </h2>
          {list(group.items, group.ledger)}
        </section>
      ))}
      {data.archived.length > 0 && (
        <section aria-label="Archived">
          <h2 className={`${styles.sectionTitle} ${styles.groupTitle}`}>Archived</h2>
          {list(data.archived, null, true)}
          <p className={`${styles.hint} ${styles.after}`}>
            Archived categories are hidden from quick add and the home tiles. Their past spending stays in Reports and
            Transactions.
          </p>
        </section>
      )}
    </main>
  );
}
