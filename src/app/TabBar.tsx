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

const HOME: Tab = { label: 'Home', icon: 'home', path: paths.home, screens: ['home'] };
const TRANSACTIONS: Tab = { label: 'Transactions', icon: 'list', path: paths.transactions, screens: ['transactions'] };
const REPORTS: Tab = { label: 'Reports', icon: 'chart', path: paths.reports, screens: ['reports'] };
const SETTINGS: Tab = {
  label: 'Settings',
  icon: 'settings',
  path: paths.settings,
  screens: ['settings', 'backup', 'recurring', 'budgets', 'ledgers', 'ledgerEdit', 'categories', 'categoryEdit'],
};

/** Four tabs fixed at the bottom, with quick add above the right edge on Home. */
export function TabBar({ screen, onAdd }: TabBarProps) {
  const tab = (t: Tab) => {
    // A category belongs to the tab it was opened from.
    const current =
      t.screens.includes(screen.name) || (screen.name === 'category' && (screen.from === 'reports' ? t === REPORTS : t === HOME));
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
      {tab(REPORTS)}
      {tab(SETTINGS)}
      {screen.name === 'home' && <AddButton wrapClassName={styles.add} onClick={onAdd} />}
    </nav>
  );
}
