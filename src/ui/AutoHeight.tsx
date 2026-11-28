import { useLayoutEffect, useRef, type ReactNode } from 'react';
import styles from './AutoHeight.module.css';

export interface AutoHeightProps {
  className?: string | undefined;
  children: ReactNode;
}

/**
 * Takes the height of its content and animates to the new height when the
 * content changes, instead of jumping. CSS can't yet transition to an
 * automatic height in Safari, so this measures the content with a
 * ResizeObserver and sets the height itself. Without ResizeObserver it just
 * sizes to its content.
 */
export function AutoHeight({ className, children }: AutoHeightProps) {
  const outer = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const outerEl = outer.current;
    const innerEl = inner.current;
    if (!outerEl || !innerEl || typeof ResizeObserver === 'undefined') return;

    // The first height is set without animating, so the sheet opens at its size.
    outerEl.style.height = `${innerEl.offsetHeight}px`;
    let animate = false;
    const frame = requestAnimationFrame(() => {
      animate = true;
    });
    const observer = new ResizeObserver(() => {
      outerEl.classList.toggle(styles.animate!, animate);
      outerEl.style.height = `${innerEl.offsetHeight}px`;
    });
    observer.observe(innerEl);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, []);

  return (
    <div ref={outer} className={`${styles.outer} ${className ?? ''}`}>
      <div ref={inner}>{children}</div>
    </div>
  );
}
