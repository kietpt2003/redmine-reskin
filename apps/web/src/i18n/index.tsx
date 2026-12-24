import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { en } from './en';
import { serverMessages } from './serverMessages';
import { vi, type Messages } from './vi';

export type { Messages };
export type Locale = 'vi' | 'en';
/** Kept as a function so a message already on screen follows a language change. */
export type Notice = { text(m: Messages): string };

const STORAGE_KEY = 'estuary.locale';
const messages: Record<Locale, Messages> = { vi, en };
const names: Record<Locale, string> = { vi: 'Tiếng Việt', en: 'English' };

function storedLocale(): Locale {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'vi' ? 'vi' : 'en';
  } catch {
    return 'en';
  }
}

type I18n = {
  locale: Locale;
  m: Messages;
  /** Translates a fixed server text; text written by Redmine itself is returned unchanged. */
  serverText(message: string): string;
  setLocale(locale: Locale): void;
};
const I18nContext = createContext<I18n | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, change] = useState(storedLocale);
  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);
  const setLocale = useCallback((next: Locale) => {
    change(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      /* The choice still applies until the app is closed. */
    }
  }, []);
  const value = useMemo<I18n>(
    () => ({
      locale,
      m: messages[locale],
      serverText: (message) => (locale === 'en' ? (serverMessages[message] ?? message) : message),
      setLocale,
    }),
    [locale, setLocale],
  );
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18n {
  const value = useContext(I18nContext);
  if (!value) throw new Error('I18nProvider is missing');
  return value;
}

export function LanguageSwitch() {
  const { locale, m, setLocale } = useI18n();
  return (
    <div className="language-switch" role="group" aria-label={m.language}>
      {(['vi', 'en'] as const).map((value) => (
        <button
          key={value}
          type="button"
          lang={value}
          aria-label={names[value]}
          aria-pressed={locale === value}
          title={names[value]}
          onClick={() => setLocale(value)}
        >
          {value.toUpperCase()}
        </button>
      ))}
    </div>
  );
}
