import { AddButton } from '../ui/AddButton.tsx';
import { HapticButton } from '../ui/HapticButton.tsx';
import { Icon } from '../ui/Icon.tsx';
import { navigate, type Route } from './router.ts';
import styles from './TabBar.module.css';

export interface TabBarProps {
  route: Route;
  onAdd: () => void;
}

interface Tab {
  label: string;
  icon: string;
  route: Route;
}

const HOME: Tab = { label: 'Home', icon: 'home', route: '/' };
const SETTINGS: Tab = { label: 'Settings', icon: 'settings', route: '/settings' };

/**
 * The tab bar fixed at the bottom, with the + button in the middle. History
 * and Reports join it when those screens are built.
 */
export function TabBar({ route, onAdd }: TabBarProps) {
  const tab = (t: Tab) => {
    const current = t.route === '/' ? route === '/' : route.startsWith(t.route);
    return (
      <HapticButton
        className={`${styles.tab} ${current ? styles.current : ''}`}
        aria-current={current ? 'page' : undefined}
        onClick={() => navigate(t.route)}
      >
        <Icon name={t.icon} size={22} />
        <span className={styles.label}>{t.label}</span>
      </HapticButton>
    );
  };

  return (
    <nav className={styles.bar} aria-label="Tabs">
      {tab(HOME)}
      <AddButton wrapClassName={styles.add} onClick={onAdd} />
      {tab(SETTINGS)}
    </nav>
  );
}
