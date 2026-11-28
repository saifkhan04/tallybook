import { AddButton } from '../ui/AddButton.tsx';
import { HapticButton } from '../ui/HapticButton.tsx';
import { Icon } from '../ui/Icon.tsx';
import { navigate, paths, type Screen } from './router.ts';
import styles from './TabBar.module.css';

export interface TabBarProps {
  screen: Screen;
  onAdd: () => void;
}

interface Tab {
  label: string;
  icon: string;
  path: string;
  /** The screens that belong to this tab. */
  screens: readonly Screen['name'][];
}

const HOME: Tab = { label: 'Home', icon: 'home', path: paths.home, screens: ['home', 'category'] };
const TRANSACTIONS: Tab = { label: 'Transactions', icon: 'list', path: paths.transactions, screens: ['transactions'] };
const SETTINGS: Tab = { label: 'Settings', icon: 'settings', path: paths.settings, screens: ['settings', 'backup', 'recurring'] };

/**
 * The tab bar fixed at the bottom, with the + button in the middle. The slot
 * after it is kept for Reports, so the tabs don't move when it arrives.
 */
export function TabBar({ screen, onAdd }: TabBarProps) {
  const tab = (t: Tab) => {
    const current = t.screens.includes(screen.name);
    return (
      <HapticButton
        className={`${styles.tab} ${current ? styles.current : ''}`}
        aria-current={current ? 'page' : undefined}
        onClick={() => navigate(t.path)}
      >
        <Icon name={t.icon} size={22} />
        <span className={styles.label}>{t.label}</span>
      </HapticButton>
    );
  };

  return (
    <nav className={styles.bar} aria-label="Tabs">
      {tab(HOME)}
      {tab(TRANSACTIONS)}
      <AddButton wrapClassName={styles.add} onClick={onAdd} />
      <span aria-hidden="true" />
      {tab(SETTINGS)}
    </nav>
  );
}
