import type { CSSProperties } from 'react';
import { useI18n } from '../i18n';

const MIN = 1;
const MAX = 12;

/** Picks 1–12 months; the chosen number stays above the thumb while it moves. */
export function MonthSlider({
  months,
  disabled,
  onChange,
}: {
  months: number;
  disabled: boolean;
  onChange(months: number): void;
}) {
  const { m } = useI18n();
  return (
    <div className={`month-slider ${disabled ? 'off' : ''}`}>
      <span aria-hidden="true">{MIN}</span>
      <div
        className="month-track"
        style={{ '--at': (months - MIN) / (MAX - MIN) } as CSSProperties}
      >
        {/* The slider itself reads the value out. */}
        <output aria-hidden="true">{m.monthCount(months)}</output>
        <input
          type="range"
          min={MIN}
          max={MAX}
          step={1}
          value={months}
          disabled={disabled}
          aria-label={m.createdMonths}
          aria-valuetext={m.recentHint(months)}
          onChange={(event) => onChange(Number(event.target.value))}
        />
      </div>
      <span aria-hidden="true">{MAX}</span>
    </div>
  );
}
