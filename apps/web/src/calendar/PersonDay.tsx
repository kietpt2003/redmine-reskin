import { useState, type ReactNode } from 'react';
import { useI18n } from '../i18n';

/** One person's part of a day. Its logs are only built once opened: a team has many. */
export function PersonDay({
  name,
  hours,
  complete,
  startOpen,
  children,
}: {
  name: string;
  hours: number;
  /** Whether all of this person's logs are shown, so the hours can be judged. */
  complete: boolean;
  startOpen: boolean;
  children(): ReactNode;
}) {
  const { m } = useI18n();
  const [open, setOpen] = useState(startOpen);
  return (
    <div className="person-day">
      <button
        type="button"
        className={`person-name ${complete ? (hours >= 8 ? 'full' : 'short') : ''}`}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <span>{name}</span>
        <strong>{m.number(hours)}h</strong>
      </button>
      {open && children()}
    </div>
  );
}
