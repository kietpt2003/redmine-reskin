import type { CSSProperties } from 'react';

/**
 * The issue's progress as a fill of its positioned parent, empty at 0% and full at 100%: water
 * rising in the cards, or a battery charging sideways when the weekdays run down the side.
 */
export function Water({ level }: { level: number }) {
  return (
    <span className="entry-water" aria-hidden="true">
      <span
        data-level={level}
        className={level < 100 ? 'wave' : ''}
        style={{ '--level': `${level}%` } as CSSProperties}
      />
    </span>
  );
}
