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
 * Tapping a choice only selects it; nothing happens until Get started.
 */
export function WelcomeScreen({ onStartEmpty, onRestore }: WelcomeScreenProps) {
  const db = getDatabase();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(false);

  const [choice, setChoice] = useState<Choice>('starters');

  const start = async () => {
    if (choice === 'empty') return onStartEmpty();
    if (choice === 'restore') return onRestore();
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
      <p className={styles.lead} id="welcome-lead">
        See what you’ve spent and what’s left, for every month and every year. How do you want to start?
      </p>

      <div className={styles.choices} role="radiogroup" aria-labelledby="welcome-lead">
        {CHOICES.map((c) => {
          const on = choice === c.value;
          return (
            <HapticButton
              key={c.value}
              role="radio"
              aria-checked={on}
              wrapClassName={styles.choiceWrap}
              className={`${styles.choice} ${on ? styles.on : ''}`}
              disabled={busy}
              onClick={() => setChoice(c.value)}
            >
              <span className={`${styles.choiceIcon} ${styles[c.iconClass]}`}>
                <Icon name={c.icon} size={22} />
              </span>
              <span className={styles.choiceText}>
                <span className={styles.choiceName}>{c.name}</span>
                <span className={styles.choiceDetail}>{c.detail}</span>
              </span>
              <span className={styles.tick} aria-hidden="true">
                {on && <Icon name="check" size={14} strokeWidth={3.5} />}
              </span>
            </HapticButton>
          );
        })}
      </div>

      {problem && (
        <p className={styles.problem} role="alert">
          Couldn’t set up the starter ledgers. Please try again.
        </p>
      )}

      <HapticButton wrapClassName={styles.startWrap} className={styles.start} disabled={busy} onClick={() => void start()}>
        {busy ? 'Setting up…' : 'Get started'}
      </HapticButton>
    </main>
  );
}

type Choice = 'starters' | 'empty' | 'restore';

const CHOICES = [
  {
    value: 'starters',
    name: 'Use starter ledgers',
    detail: 'Everyday, Giving, Shopping and Travel with their usual categories, ready to change.',
    icon: 'layers',
    iconClass: 'startersIcon',
  },
  {
    value: 'empty',
    name: 'Start empty',
    detail: 'No ledgers yet. Make your first one from a template or from scratch.',
    icon: 'plus',
    iconClass: 'emptyIcon',
  },
  {
    value: 'restore',
    name: 'Restore a backup',
    detail: 'Choose a Tally backup file you saved earlier.',
    icon: 'download',
    iconClass: 'restoreIcon',
  },
] as const satisfies readonly { value: Choice; name: string; detail: string; icon: string; iconClass: string }[];
