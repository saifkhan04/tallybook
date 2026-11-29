import { useLiveQuery } from 'dexie-react-hooks';
import { useRef, useState } from 'react';
import { getDatabase } from '../../data/db.ts';
import { getMoveCategoryView, moveCategory, MoveCategoryError, undoMoveCategory, type MoveCategoryView } from '../../data/moveCategory.ts';
import type { IsoDate } from '../../domain/dates.ts';
import type { Id } from '../../domain/model.ts';
import { formatPence } from '../../domain/money.ts';
import { CategoryIcon } from '../../ui/CategoryIcon.tsx';
import { HapticButton } from '../../ui/HapticButton.tsx';
import { Icon } from '../../ui/Icon.tsx';
import { SHEET_GRAB_ATTRIBUTE } from '../../ui/Sheet.tsx';
import styles from './MoveCategory.module.css';

export const MOVE_CATEGORY_TITLE_ID = 'move-category-title';

export interface MoveCategorySheetProps {
  ledgerCategoryId: Id;
  today: IsoDate;
  onClose: () => void;
  onMoved: (message: string, undo: () => Promise<void>) => void;
}

/** A category's next ledger, with an explicit choice about its past spending. */
export function MoveCategorySheet({ ledgerCategoryId, today, onClose, onMoved }: MoveCategorySheetProps) {
  const db = getDatabase();
  const data = useLiveQuery(async () => ({ view: await getMoveCategoryView(db, ledgerCategoryId, today) }), [db, ledgerCategoryId, today]);
  const [chosenId, setChosenId] = useState<Id | null>(null);
  const [movePast, setMovePast] = useState(false);
  const [saving, setSaving] = useState(false);
  // Keep the content while a successful move removes its source and the sheet slides away.
  const [frozen, setFrozen] = useState<MoveCategoryView | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const writing = useRef(false);
  const view = frozen ?? data?.view;
  const destination = chosenId === null ? view?.destinations[0] : view?.destinations.find((d) => d.ledger.id === chosenId);
  const target = destination?.ledger;

  const save = async () => {
    if (!view || !target || writing.current) return;
    writing.current = true;
    setFrozen(view);
    setSaving(true);
    setProblem(null);
    try {
      const result = await moveCategory(db, ledgerCategoryId, target.id, movePast, today, new Date());
      onMoved(`${result.categoryName} moved to ${result.destinationName}`, () => undoMoveCategory(db, result.snapshot, new Date()));
    } catch (error) {
      setProblem(error instanceof MoveCategoryError
        ? 'This category or ledger is no longer available. Close this sheet and try again.'
        : 'Couldn’t move this category. Please try again.');
      setFrozen(null);
      setSaving(false);
      writing.current = false;
    }
  };

  return (
    <div className={styles.sheet}>
      <header className={styles.header} {...{ [SHEET_GRAB_ATTRIBUTE]: '' }}>
        <HapticButton className={styles.cancel} onClick={onClose} disabled={saving}>Cancel</HapticButton>
        <h1 id={MOVE_CATEGORY_TITLE_ID} className={styles.title}>Move {view?.category.name ?? 'category'}</h1>
        <span />
      </header>
      {!view ? (
        <p className={styles.hint}>{data ? 'This category is no longer available to move.' : 'Loading category…'}</p>
      ) : (
        <>
          <h2 className={styles.label}>Move to</h2>
          {view.destinations.length === 0 ? (
            <p className={styles.hint}>There’s no other active ledger. Add a ledger or bring an archived one back first.</p>
          ) : (
            <div role="radiogroup" aria-label="Destination ledger" className={styles.destinations}>
              {view.destinations.map(({ ledger }) => (
                <HapticButton
                  key={ledger.id}
                  role="radio"
                  aria-checked={target?.id === ledger.id}
                  wrapClassName={styles.destinationWrap}
                  className={styles.destination}
                  disabled={saving}
                  onClick={() => setChosenId(ledger.id)}
                >
                  <CategoryIcon icon={ledger.icon} colour={ledger.colour} size="small" />
                  <span className={styles.destinationText}>
                    <span className={styles.destinationName}>{ledger.name}</span>
                    <span className={styles.period}>{ledger.period === 'month' ? 'Monthly' : 'Yearly'}</span>
                  </span>
                  <span aria-hidden="true" className={`${styles.check} ${target?.id === ledger.id ? styles.checkOn : ''}`}>
                    <Icon name="check" size={20} strokeWidth={3} />
                  </span>
                </HapticButton>
              ))}
            </div>
          )}
          {target && (
            <>
              {destination.hasCategory && (
                <p className={styles.hint}>
                  {target.name} already has {view.category.name}. Its spending will be combined there.
                </p>
              )}
              {view.pastExpenses.count > 0 ? (
                <>
                  <h2 id="move-expenses-label" className={styles.label}>
                    Its {view.pastExpenses.count.toLocaleString('en-GB')} past {view.pastExpenses.count === 1 ? 'expense' : 'expenses'} ({formatPence(view.pastExpenses.total)})
                  </h2>
                  <div role="radiogroup" aria-labelledby="move-expenses-label" className={styles.choices}>
                    {[false, true].map((move) => {
                      const on = movePast === move;
                      return (
                        <HapticButton
                          key={String(move)}
                          role="radio"
                          aria-checked={on}
                          wrapClassName={styles.choiceWrap}
                          className={`${styles.choice} ${on ? styles.choiceOn : ''}`}
                          disabled={saving}
                          onClick={() => setMovePast(move)}
                        >
                          <span aria-hidden="true" className={`${styles.radio} ${on ? styles.radioOn : ''}`}>
                            {on && <Icon name="check" size={14} strokeWidth={3} />}
                          </span>
                          <span className={styles.choiceText}>
                            <span className={styles.choiceTitle}>{move ? `Move them to ${target.name} too` : `Leave them in ${view.ledger.name}`}</span>
                            <span className={styles.choiceDetail}>
                              {move
                                ? `${target.name}’s past reports will include these expenses. They’ll no longer count in ${view.ledger.name}.`
                                : `Only new ${view.category.name} expenses go to ${target.name}. Past expenses stay in ${view.ledger.name}.`}
                            </span>
                          </span>
                        </HapticButton>
                      );
                    })}
                  </div>
                </>
              ) : (
                <p className={styles.hint}>No past expenses to move. New {view.category.name} expenses will go to {target.name}.</p>
              )}
              <p className={styles.note}>
                <Icon name="alert" size={16} />
                <span>
                  {view.budget > 0
                    ? `Its ${formatPence(view.budget)} ${view.ledger.period === 'month' ? 'monthly' : 'yearly'} budget stays with earlier ${view.ledger.period === 'month' ? 'months' : 'years'} in ${view.ledger.name} and stops from this ${view.ledger.period === 'month' ? 'month' : 'year'}. `
                    : `Past budgets stay in ${view.ledger.name}. `}
                  {destination.hasCategory
                    ? `Any budget already in ${target.name} stays as it is.`
                    : `Set a ${target.period === 'month' ? 'monthly' : 'yearly'} budget for it in ${target.name} afterwards.`}
                </span>
              </p>
              {view.recurringCount > 0 && <p className={styles.hint}>
                {view.recurringCount} recurring {view.recurringCount === 1 ? 'payment follows' : 'payments follow'} this category. Their schedules stay the same.
              </p>}
              {view.futureExpenseCount > 0 && <p className={styles.hint}>Future-dated expenses move to {target.name} too.</p>}
              {target.period === 'month' && view.notMonthly.length > 0 && (
                <p className={`${styles.note} ${styles.lumpNote}`}>
                  <Icon name="alert" size={16} />
                  <span>
                    {view.notMonthly.map((p) => p.name).join(', ')} {view.notMonthly.length === 1 ? 'isn’t' : 'aren’t'}{' '}
                    monthly. {target.name} is a monthly ledger, so each payment counts in full in the month it’s paid.
                  </span>
                </p>
              )}
            </>
          )}
          <div className={styles.footer}>
            {problem && <p className={styles.problem} role="alert">{problem}</p>}
            <HapticButton className={styles.primary} disabled={saving || !target} onClick={() => void save()}>
              {saving ? 'Moving…' : target ? `Move to ${target.name}` : 'Move category'}
            </HapticButton>
          </div>
        </>
      )}
    </div>
  );
}
