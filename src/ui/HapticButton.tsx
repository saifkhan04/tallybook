import { useId, useState, type ButtonHTMLAttributes } from 'react';
import { IS_IOS, vibrateTap } from './haptics.ts';
import styles from './HapticButton.module.css';

export interface HapticButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onClick' | 'type'> {
  onClick: () => void;
  /** Class for the wrapper, for layout or positioning around the button. */
  wrapClassName?: string | undefined;
  /** Set to false for a plain button with no haptic. */
  haptic?: boolean;
  /**
   * The id of a `HapticSwitch` to toggle instead of the button's own. Long
   * lists share one, because hundreds of hidden native switches make Safari
   * slow (opening a menu on the same page could freeze it for seconds).
   */
  switchId?: string | undefined;
}

const markAsSwitch = (input: HTMLInputElement | null) => input?.setAttribute('switch', '');

/**
 * A hidden native switch that several `HapticButton`s share through
 * `switchId`. Put it in the same part of the page as the buttons: a modal
 * sheet makes everything outside it inert, so a sheet needs its own.
 */
export function HapticSwitch({ id }: { id: string }) {
  if (!IS_IOS) return null;
  return <input ref={markAsSwitch} id={id} type="checkbox" tabIndex={-1} aria-hidden="true" className={styles.switch} />;
}

/**
 * A button that gives a light haptic tap when pressed.
 *
 * On iPhone, an invisible label sits over the button and is linked to a hidden
 * native switch right next to it. A finger tap on the label toggles the switch,
 * which plays the system haptic (the only way that works from iOS 26.5), and
 * runs `onClick`. Each button has its own switch because a modal sheet makes
 * everything outside it inert. Keyboard and screen reader users get the real
 * button underneath, which works as normal.
 *
 * Pressed styles should target `:active` and `[data-pressed]` on the button,
 * because on iPhone the finger is on the overlay, not the button.
 */
export function HapticButton({
  onClick,
  wrapClassName,
  haptic = true,
  switchId,
  disabled,
  children,
  ...buttonProps
}: HapticButtonProps) {
  const id = useId();
  const [pressed, setPressed] = useState(false);
  const overlay = IS_IOS && haptic && !disabled;

  return (
    <span className={`${styles.wrap} ${wrapClassName ?? ''}`}>
      <button
        type="button"
        {...buttonProps}
        disabled={disabled}
        data-pressed={pressed ? '' : undefined}
        onClick={() => {
          if (haptic) vibrateTap();
          onClick();
        }}
      >
        {children}
      </button>
      {overlay && (
        <>
          {switchId === undefined && <HapticSwitch id={id} />}
          <label
            htmlFor={switchId ?? id}
            aria-hidden="true"
            className={styles.overlay}
            onClick={(event) => {
              // The label's own click; the switch toggles itself after this.
              if (event.target !== event.currentTarget) return;
              onClick();
            }}
            onPointerDown={() => setPressed(true)}
            onPointerUp={() => setPressed(false)}
            onPointerCancel={() => setPressed(false)}
            onPointerLeave={() => setPressed(false)}
          />
        </>
      )}
    </span>
  );
}
