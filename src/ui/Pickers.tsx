import { useState } from 'react';
import type { CategoryColour } from '../domain/model.ts';
import { AutoHeight } from './AutoHeight.tsx';
import { categoryStyle } from './categoryStyle.ts';
import { HapticButton } from './HapticButton.tsx';
import { Icon } from './Icon.tsx';
import styles from './Pickers.module.css';

/** The icons a category or ledger can have: 47, so with the Fewer button they fill six rows of eight. */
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
  'users',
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
  'bank',
] as const;

const words = (name: string) => name.replaceAll('-', ' ');

/**
 * The options shown while a picker is closed: the first `count`, with the
 * chosen one swapped in at the end if it isn't among them.
 */
function firstRow<T>(options: readonly T[], value: T, count: number): T[] {
  const row = options.slice(0, count);
  return row.includes(value) ? row : [...row.slice(0, count - 1), value];
}

interface MoreButtonProps {
  open: boolean;
  what: string;
  className: string | undefined;
  onToggle: () => void;
}

/** The last tile of a picker: shows all options, or fewer again. */
function MoreButton({ open, what, className, onToggle }: MoreButtonProps) {
  return (
    <HapticButton
      className={className}
      aria-expanded={open}
      aria-label={open ? `Fewer ${what}` : `More ${what}`}
      onClick={onToggle}
    >
      <Icon name={open ? 'chevron-up' : 'more'} size={20} strokeWidth={open ? 2.5 : 3} />
    </HapticButton>
  );
}

export interface IconPickerProps {
  /** Names the group for screen readers. */
  label: string;
  value: string;
  /** The chosen icon is drawn in this colour. */
  colour: CategoryColour;
  onChange: (icon: string) => void;
}

/**
 * Icons to choose from: one row with More, which opens all of them. An icon
 * in use that isn't in the set is offered too.
 */
export function IconPicker({ label, value, colour, onChange }: IconPickerProps) {
  const [open, setOpen] = useState(false);
  const all: readonly string[] = CATEGORY_ICONS.includes(value as (typeof CATEGORY_ICONS)[number])
    ? CATEGORY_ICONS
    : [value, ...CATEGORY_ICONS];
  const icons = open ? all : firstRow(all, value, 7);
  return (
    <AutoHeight>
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
        <MoreButton open={open} what="icons" className={`${styles.icon} ${styles.more}`} onToggle={() => setOpen(!open)} />
      </div>
    </AutoHeight>
  );
}

export interface ColourPickerProps {
  label: string;
  /** The colours to offer, in order. */
  colours: readonly CategoryColour[];
  value: CategoryColour;
  onChange: (colour: CategoryColour) => void;
}

/** Colours as round swatches: one row with More, which opens all of them. */
export function ColourPicker({ label, colours, value, onChange }: ColourPickerProps) {
  const [open, setOpen] = useState(false);
  const shown = open ? colours : firstRow(colours, value, 5);
  return (
    <AutoHeight>
      <div role="radiogroup" aria-label={label} className={styles.colours}>
        {shown.map((colour) => {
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
        <MoreButton open={open} what="colours" className={`${styles.colour} ${styles.moreColours}`} onToggle={() => setOpen(!open)} />
      </div>
    </AutoHeight>
  );
}
