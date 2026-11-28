import styles from './RunningTotalChart.module.css';

export interface RunningTotalChartProps {
  /** The running total at the end of each month so far, January first. */
  totals: readonly number[];
  /** The year's budget, drawn as a dashed line with an even-pace line up to it; 0 for none. */
  budget: number;
  /** A label for each month of the year, January first. */
  labels: readonly string[];
  /** The month whose label is strong, such as the current one. */
  highlight: number | null;
  /** What the chart shows, in words, for screen readers. */
  description: string;
}

const WIDTH = 320;
const HEIGHT = 150;
const BOTTOM = 140;
const TOP = 10;

/** Spending through a year as a rising line, in the `--ink` of the element around it. */
export function RunningTotalChart({ totals, budget, labels, highlight, description }: RunningTotalChartProps) {
  const top = Math.max(1, budget, ...totals) * 1.04;
  const x = (months: number) => (months / labels.length) * WIDTH;
  const y = (value: number) => BOTTOM - (value / top) * (BOTTOM - TOP);
  const points = [`0,${BOTTOM}`, ...totals.map((total, i) => `${x(i + 1).toFixed(1)},${y(total).toFixed(1)}`)];
  const end = points.at(-1)!.split(',');

  return (
    <div className={styles.chart}>
      <svg className={styles.svg} viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label={description}>
        {totals.length > 0 && <polygon className={styles.area} points={`${points.join(' ')} ${end[0]},${BOTTOM}`} />}
        <line className={styles.axis} x1="0" y1={BOTTOM} x2={WIDTH} y2={BOTTOM} />
        {budget > 0 && (
          <>
            <line className={styles.budget} x1="0" y1={y(budget)} x2={WIDTH} y2={y(budget)} />
            <line className={styles.pace} x1="0" y1={BOTTOM} x2={WIDTH} y2={y(budget)} />
          </>
        )}
        {totals.length > 0 && (
          <>
            <polyline className={styles.line} points={points.join(' ')} />
            <circle className={styles.end} cx={end[0]} cy={end[1]} r="5" />
          </>
        )}
      </svg>
      <div className={styles.labels} aria-hidden="true">
        {labels.map((label, i) => (
          <span key={i} className={`${styles.label} ${i === highlight ? styles.strong : ''} ${i >= totals.length ? styles.faint : ''}`}>
            {label}
          </span>
        ))}
      </div>
    </div>
  );
}
