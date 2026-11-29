import { Icon } from '../../ui/Icon.tsx';
import styles from './LedgerVisibilityMark.module.css';

export function LedgerVisibilityMark({ shown }: { shown: boolean }) {
  return (
    <span aria-hidden="true" className={`${styles.tick} ${shown ? styles.on : ''}`}>
      <Icon name="check" size={16} strokeWidth={3} />
    </span>
  );
}
