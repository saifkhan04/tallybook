import type { CategoryColour } from '../domain/model.ts';
import styles from './CategoryIcon.module.css';
import { categoryStyle } from './categoryStyle.ts';
import { Icon } from './Icon.tsx';

export interface CategoryIconProps {
  icon: string;
  colour: CategoryColour;
  size?: 'tiny' | 'small' | 'medium';
  /** Shows a small repeat badge, for expenses added by a recurring payment. */
  repeats?: boolean;
}

/** A category's icon in a rounded square of its tint colour. */
export function CategoryIcon({ icon, colour, size = 'medium', repeats = false }: CategoryIconProps) {
  return (
    <span className={`${styles.badge} ${styles[size]}`} style={categoryStyle(colour)}>
      <Icon name={icon} size={size === 'tiny' ? 14 : size === 'small' ? 16 : 20} />
      {repeats && (
        <span className={styles.repeat}>
          <Icon name="repeat" size={10} strokeWidth={3} />
        </span>
      )}
    </span>
  );
}
