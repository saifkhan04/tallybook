import type { CategoryColour } from '../domain/model.ts';
import styles from './CategoryIcon.module.css';
import { categoryStyle } from './categoryStyle.ts';
import { Icon } from './Icon.tsx';

export interface CategoryIconProps {
  icon: string;
  colour: CategoryColour;
  size?: 'small' | 'medium';
}

/** A category's icon in a rounded square of its tint colour. */
export function CategoryIcon({ icon, colour, size = 'medium' }: CategoryIconProps) {
  return (
    <span className={`${styles.badge} ${styles[size]}`} style={categoryStyle(colour)}>
      <Icon name={icon} size={size === 'small' ? 16 : 20} />
    </span>
  );
}
