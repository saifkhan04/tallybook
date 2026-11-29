import type { CategoryColour } from '../domain/model.ts';
import { categoryStyle } from './categoryStyle.ts';
import { HapticButton } from './HapticButton.tsx';
import { Icon } from './Icon.tsx';
import styles from './Pickers.module.css';

/** The icons a category or ledger can have: 48, six even rows of eight. */
const CATEGORY_ICONS = [
  'receipt',
  'repeat',
  'wine',
  'bag',
  'cart',
  'bus',
  'ticket',
  'gift',
  'shirt',
  'sparkles',
  'sofa',
  'laptop',
  'plug',
  'dumbbell',
  'heart',
  'plane',
  'bed',
  'id-card',
  'utensils',
  'wallet',
  'home',
  'target',
  'calendar',
  'phone',
  'coffee',
  'car',
  'train',
  'fuel',
  'bike',
  'book',
  'graduation',
  'music',
  'film',
  'gamepad',
  'paw',
  'pill',
  'scissors',
  'wrench',
  'zap',
  'droplet',
  'wifi',
  'umbrella',
  'piggy-bank',
  'briefcase',
  'globe',
  'cake',
  'tag',
  'bank',
] as const;

const words = (name: string) => name.replaceAll('-', ' ');

export interface IconPickerProps {
  /** Names the group for screen readers. */
  label: string;
  value: string;
  /** The chosen icon is drawn in this colour. */
  colour: CategoryColour;
  onChange: (icon: string) => void;
}

/** A grid of icons to choose from; an icon in use that isn't in the set is shown first. */
export function IconPicker({ label, value, colour, onChange }: IconPickerProps) {
  const icons: readonly string[] = CATEGORY_ICONS.includes(value as (typeof CATEGORY_ICONS)[number])
    ? CATEGORY_ICONS
    : [value, ...CATEGORY_ICONS];
  return (
    <div role="radiogroup" aria-label={label} className={styles.icons} style={categoryStyle(colour)}>
      {icons.map((icon) => {
        const on = icon === value;
        return (
          <HapticButton
            key={icon}
            role="radio"
            aria-checked={on}
            aria-label={words(icon)}
            className={`${styles.icon} ${on ? styles.iconOn : ''}`}
            onClick={() => onChange(icon)}
          >
            <Icon name={icon} size={20} />
          </HapticButton>
        );
      })}
    </div>
  );
}

export interface ColourPickerProps {
  label: string;
  /** The colours to offer, in order. */
  colours: readonly CategoryColour[];
  value: CategoryColour;
  onChange: (colour: CategoryColour) => void;
}

/** The category colours as round swatches. */
export function ColourPicker({ label, colours, value, onChange }: ColourPickerProps) {
  return (
    <div role="radiogroup" aria-label={label} className={styles.colours}>
      {colours.map((colour) => {
        const on = colour === value;
        return (
          <HapticButton
            key={colour}
            role="radio"
            aria-checked={on}
            aria-label={colour}
            className={styles.colour}
            style={categoryStyle(colour)}
            onClick={() => onChange(colour)}
          >
            <span className={`${styles.swatch} ${on ? styles.swatchOn : ''}`} />
          </HapticButton>
        );
      })}
    </div>
  );
}
