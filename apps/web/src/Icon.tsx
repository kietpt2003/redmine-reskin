import type { CSSProperties } from 'react';

const paths = {
  calendar: ['M4 5h16v16H4z', 'M4 10h16', 'M8 3v4', 'M16 3v4', 'M8 14h2', 'M14 14h2', 'M8 18h2'],
  overview: ['M3 3h7v7H3z', 'M14 3h7v7h-7z', 'M3 14h7v7H3z', 'M14 14h7v7h-7z'],
  folder: ['M3 7V5a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z'],
  bolt: ['M13 3 5 14h6l-1 7 8-11h-6l1-7Z'],
  tasks: ['M9 6h12', 'M9 12h12', 'M9 18h12', 'm3 6 1 1 2-2', 'm3 12 1 1 2-2', 'm3 18 1 1 2-2'],
  gantt: ['M3 5h9', 'M8 10h9', 'M5 15h7', 'M13 20h8'],
  clock: ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Z', 'M12 7v5l3 2'],
  server: ['M4 3h16v7H4z', 'M4 14h16v7H4z', 'M8 6.5h.01', 'M8 17.5h.01', 'M12 6.5h5', 'M12 17.5h5'],
  arrowUpRight: ['M7 17 17 7', 'M7 7h10v10'],
  arrowRight: ['M4 12h16', 'm14 6 6 6-6 6'],
  eye: ['M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z', 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z'],
  eyeOff: [
    'm3 3 18 18',
    'M10.5 5.1A13 13 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3 3.8',
    'M6.1 6.1C3.4 8.1 2 12 2 12s3.5 7 10 7a11 11 0 0 0 5-1.2',
    'M9.9 9.9a3 3 0 0 0 4.2 4.2',
  ],
  shield: ['M12 3 4 6v6c0 4 4 7 8 9 4-2 8-5 8-9V6l-8-3Z', 'm8 12 3 3 5-6'],
  check: ['m5 12 4 4L19 6'],
  logout: ['M9 4H5v16h4', 'M9 12h12', 'm17 8 4 4-4 4'],
  refresh: [
    'M20 7v5h-5',
    'M4 17v-5h5',
    'M6.1 7a7 7 0 0 1 11.6-1L20 9',
    'M4 15l2.3 3A7 7 0 0 0 18 17',
  ],
  lock: ['M6 10h12v11H6z', 'M8 10V7a4 4 0 0 1 8 0v3', 'M12 14v3'],
} satisfies Record<string, string[]>;

export function Icon({
  name,
  className,
  style,
}: {
  name: keyof typeof paths;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <svg
      className={`icon${className ? ` ${className}` : ''}`}
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      style={style}
    >
      {paths[name].map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}
