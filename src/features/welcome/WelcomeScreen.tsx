import { useState } from 'react';
import { getDatabase } from '../../data/db.ts';
import { seedIfEmpty } from '../../data/seed.ts';
import { HapticButton } from '../../ui/HapticButton.tsx';
import { Icon } from '../../ui/Icon.tsx';
import styles from './WelcomeScreen.module.css';

export interface WelcomeScreenProps {
  /** Start empty: make the first ledger, from a template or from scratch. */
  onStartEmpty: () => void;
  /** Restore a backup file instead. */
  onRestore: () => void;
}

/**
 * Shown when there are no ledgers: on a new device, or after Erase all data.
 * Nothing is saved until one of the choices is made.
 */
export function WelcomeScreen({ onStartEmpty, onRestore }: WelcomeScreenProps) {
  const db = getDatabase();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(false);

  const chooseStarters = async () => {
    setBusy(true);
    setProblem(false);
    try {
      // Home appears by itself once the ledgers are saved.
      await seedIfEmpty(db, new Date());
    } catch {
      setProblem(true);
      setBusy(false);
    }
  };

  return (
    <main className={styles.screen}>
      <span className={styles.mark} aria-hidden="true">
        <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M5 6h14 M12 6v13" />
        </svg>
      </span>
      <h1 className={styles.title}>Welcome to Tally</h1>
      <p className={styles.lead}>
        See what you’ve spent and what’s left, for every month and every year. How do you want to start?
      </p>

      <div className={styles.choices}>
        <HapticButton
          wrapClassName={styles.choiceWrap}
          className={`${styles.choice} ${styles.main}`}
          disabled={busy}
          onClick={() => void chooseStarters()}
        >
          <span className={`${styles.choiceIcon} ${styles.startersIcon}`}>
            <Icon name="layers" size={22} />
          </span>
          <span className={styles.choiceText}>
            <span className={styles.choiceName}>{busy ? 'Setting up…' : 'Use starter ledgers'}</span>
            <span className={styles.choiceDetail}>
              Everyday, Life, Shopping and Travel with their usual categories, ready to change.
            </span>
          </span>
        </HapticButton>
        <HapticButton wrapClassName={styles.choiceWrap} className={styles.choice} disabled={busy} onClick={onStartEmpty}>
          <span className={`${styles.choiceIcon} ${styles.emptyIcon}`}>
            <Icon name="plus" size={22} />
          </span>
          <span className={styles.choiceText}>
            <span className={styles.choiceName}>Start empty</span>
            <span className={styles.choiceDetail}>No ledgers yet. Make your first one from a template or from scratch.</span>
          </span>
        </HapticButton>
        <HapticButton wrapClassName={styles.choiceWrap} className={styles.choice} disabled={busy} onClick={onRestore}>
          <span className={`${styles.choiceIcon} ${styles.restoreIcon}`}>
            <Icon name="download" size={22} />
          </span>
          <span className={styles.choiceText}>
            <span className={styles.choiceName}>Restore a backup</span>
            <span className={styles.choiceDetail}>Choose a Tally backup file you saved earlier.</span>
          </span>
        </HapticButton>
      </div>

      {problem && (
        <p className={styles.problem} role="alert">
          Couldn’t set up the starter ledgers. Please try again.
        </p>
      )}
    </main>
  );
}
