import type { CSSProperties, ReactNode } from 'react';
import styles from './BarChart.module.css';

/** One bar of a bar chart, such as a month. */
export interface ChartBar {
  key: string;
  /** Shown under the bar: "Jun", or "J" when there are many bars. */
  label: string;
  /** The bar's height, in the chart's own unit (pence). */
  value: number;
  /** Stacked parts, bottom first, each with a CSS colour. Without them the bar is one colour. */
  segments?: readonly { value: number; colour: string }[];
  /** A dashed mark at this height, such as that month's budget. Marks of neighbouring bars join up. */
  budget?: number | null;
  /** Shown above the bar. */
  valueLabel?: string;
  /** Drawn in full colour with a strong label, such as the current month. */
  highlight?: boolean;
  /** Over its budget: drawn red (the chart's description says so in words). */
  over?: boolean;
  /** Not started yet: a dashed outline. */
  future?: boolean;
}

export interface BarChartProps {
  bars: readonly ChartBar[];
  /** What the chart shows, in words, for screen readers. */
  description: string;
  /** Height of the bars' area, in px. */
  height?: number;
  legend?: ReactNode;
}

/**
 * Bars side by side, coloured with the `--ink` of the element around it:
 * lighter for most bars, full for highlighted ones, red when over budget.
 */
export function BarChart({ bars, description, height = 112, legend }: BarChartProps) {
  const top = Math.max(1, ...bars.map((b) => Math.max(b.value, b.budget ?? 0)));
  const showValues = bars.some((b) => b.valueLabel !== undefined);
  const share = (value: number) => `${(value / top) * 100}%`;

  return (
    <div className={styles.chart}>
      <div className={styles.columns} role="img" aria-label={description}>
        {bars.map((bar) => (
          <div key={bar.key} className={styles.column}>
            {showValues && (
              <span className={`${styles.value} ${bar.highlight ? styles.strong : ''}`}>{bar.valueLabel ?? ''}</span>
            )}
            <div className={styles.plot} style={{ height } as CSSProperties}>
              {bar.budget != null && bar.budget > 0 && (
                <div className={styles.budgetMark} style={{ bottom: share(bar.budget) }} />
              )}
              {bar.future ? (
                <div className={styles.future} />
              ) : bar.segments ? (
                <div className={styles.stack} style={{ height: share(bar.value) }}>
                  {bar.segments
                    .filter((s) => s.value > 0)
                    .map((segment, index) => (
                      <span
                        key={index}
                        style={{ flexGrow: segment.value, background: segment.colour } as CSSProperties}
                      />
                    ))}
                </div>
              ) : (
                <div
                  className={`${styles.bar} ${bar.highlight ? styles.highlight : ''} ${bar.over ? styles.over : ''}`}
                  style={{ height: share(bar.value) }}
                />
              )}
            </div>
            <span className={`${styles.label} ${bar.highlight ? styles.strong : ''} ${bar.future ? styles.faint : ''}`}>
              {bar.label}
            </span>
          </div>
        ))}
      </div>
      {legend}
    </div>
  );
}

export interface ChartLegendItem {
  label: string;
  /** 'budget' is the dashed budget mark, 'line' a solid line, 'dots' a dotted one; otherwise a swatch. */
  mark: 'budget' | 'line' | 'dots' | 'swatch';
  /** The swatch's or line's CSS colour. */
  colour?: string;
}

/** The key under a chart. */
export function ChartLegend({ items }: { items: readonly ChartLegendItem[] }) {
  return (
    <ul className={styles.legend}>
      {items.map((item) => (
        <li key={item.label} className={styles.legendItem}>
          <span
            aria-hidden="true"
            className={styles[`legend-${item.mark}`]}
            style={item.colour ? ({ '--mark': item.colour } as CSSProperties) : undefined}
          />
          {item.label}
        </li>
      ))}
    </ul>
  );
}
