import { useCallback, useEffect, useRef, useState } from 'react';
import { BrandText, Mark, WaterBackdrop } from '../Brand';
import { LanguageSwitch, useI18n } from '../i18n';
import { Icon } from '../Icon';
import contributors from './contributors.json';
import './intro.css';

const SEEN_KEY = 'estuary.introSeen';
const DURATION_MS = 7000;

/** Once for each browser tab or desktop launch: reloading the page does not replay it. */
export function shouldShowIntro(): boolean {
  if (!contributors.length) return false;
  try {
    return !sessionStorage.getItem(SEEN_KEY);
  } catch {
    return true;
  }
}

function Avatar({ person }: { person: (typeof contributors)[number] }) {
  const [failed, setFailed] = useState(false);
  return failed ? (
    <span className="intro-avatar" aria-hidden="true">
      {person.name.slice(0, 1).toUpperCase()}
    </span>
  ) : (
    <img
      className="intro-avatar"
      src={person.avatar}
      alt=""
      width="128"
      height="128"
      onError={() => setFailed(true)}
    />
  );
}

export function Intro({ onDone }: { onDone(): void }) {
  const { m } = useI18n();
  const skip = useRef<HTMLButtonElement>(null);

  const finish = useCallback(() => {
    try {
      sessionStorage.setItem(SEEN_KEY, '1');
    } catch {
      /* It is shown again on the next load. */
    }
    onDone();
  }, [onDone]);

  useEffect(() => {
    skip.current?.focus({ preventScroll: true });
    const timer = setTimeout(finish, DURATION_MS);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') finish();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('keydown', onKey);
    };
  }, [finish]);

  return (
    <main className="intro" aria-label={m.introLabel}>
      <WaterBackdrop />
      <header className="intro-top">
        <div className="brand">
          <Mark />
          <BrandText />
        </div>
        <LanguageSwitch />
      </header>
      <div className="intro-content">
        <span className="intro-eyebrow">{m.introEyebrow}</span>
        <h1>{m.introTitle}</h1>
        <p>{m.introText}</p>
        <ul className="intro-people">
          {contributors.map((person, index) => (
            <li key={person.login} style={{ animationDelay: `${Math.min(index, 12) * 120}ms` }}>
              <Avatar person={person} />
              <strong>{person.name}</strong>
              <span>@{person.login}</span>
            </li>
          ))}
        </ul>
      </div>
      <div className="intro-bottom">
        <span className="intro-progress" style={{ animationDuration: `${DURATION_MS}ms` }} />
        <button ref={skip} type="button" className="intro-skip" onClick={finish}>
          {m.introSkip}
          <Icon name="arrowRight" />
        </button>
      </div>
    </main>
  );
}
