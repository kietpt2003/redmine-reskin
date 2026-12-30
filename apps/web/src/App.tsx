import { useCallback, useEffect, useRef, useState, type FormEvent, type MouseEvent } from 'react';
import type { ApiError, AuthStatus } from '../../../packages/contracts/src';
import { asApiError, auth, isDesktop, openRedmine } from './transport';
import { BrandText, Mark, WaterBackdrop } from './Brand';
import { LanguageSwitch, useI18n } from './i18n';
import { Icon } from './Icon';
import { Intro, shouldShowIntro } from './intro/Intro';
import { appVersion } from './version';
import { Calendar } from './calendar/Calendar';
import { forgetProjects } from './projects/board';
import { ProjectBoard } from './projects/ProjectBoard';
import { ProjectExplorer } from './projects/ProjectExplorer';
import { Gantt } from './gantt/Gantt';
import { TaskList } from './tasks/TaskList';
import { TimeReport } from './report/TimeReport';

/** Company accounts all end with this; people only type the part before it. */
const DOMAIN = '@estuary.solutions';
/** A pasted or autofilled address must not get the domain twice. */
const localPart = (value: string) =>
  value.trimEnd().toLowerCase().endsWith(DOMAIN) ? value.trimEnd().slice(0, -DOMAIN.length) : value;

const REDMINE_URL = 'https://redmine.estuary.solutions/';

function ExternalLink({ children, className }: { children: React.ReactNode; className?: string }) {
  const { m } = useI18n();
  const [failed, setFailed] = useState(false);
  async function handleClick(event: MouseEvent<HTMLAnchorElement>) {
    if (!isDesktop) return;
    event.preventDefault();
    try {
      await openRedmine();
    } catch {
      setFailed(true);
    }
  }
  return (
    <>
      <a
        className={className}
        href={REDMINE_URL}
        target="_blank"
        rel="noopener noreferrer"
        onClick={handleClick}
      >
        {children}
      </a>
      {failed && <small role="alert">{m.browserFailedVisit}</small>}
    </>
  );
}

export function App() {
  const { m, serverText } = useI18n();
  const [intro, setIntro] = useState(shouldShowIntro);
  const endIntro = useCallback(() => setIntro(false), []);
  const [session, setSession] = useState<AuthStatus | null>(null);
  const [initializing, setInitializing] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const operation = useRef(false);
  const usernameRef = useRef<HTMLInputElement>(null);
  const [tab, setTab] = useState<
    'overview' | 'calendar' | 'projects' | 'board' | 'tasks' | 'gantt' | 'time'
  >('overview');
  const [calendarBusy, setCalendarBusy] = useState(false);
  const calendarExpired = useCallback((problem: ApiError) => {
    setError(problem);
    setSession(null);
    setCalendarBusy(false);
  }, []);
  const profile = session?.profile;
  useEffect(() => {
    if (!profile) forgetProjects();
  }, [profile]);

  useEffect(() => {
    let active = true;
    auth
      .status()
      .then((status) => {
        if (active) setSession(status);
      })
      .catch((failure: unknown) => {
        if (active) setError(asApiError(failure));
      })
      .finally(() => {
        if (active) setInitializing(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function perform(task: () => Promise<AuthStatus>) {
    if (operation.current) return;
    operation.current = true;
    setBusy(true);
    setError(null);
    try {
      setSession(await task());
    } catch (failure: unknown) {
      const problem = asApiError(failure);
      setError(problem);
      if (problem.code === 'SESSION_EXPIRED') setSession(null);
    } finally {
      operation.current = false;
      setBusy(false);
    }
  }

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (operation.current) return;
    if (!username.trim() || !password) {
      usernameRef.current?.focus();
      return;
    }
    const name = username.trim();
    // Another address is sent as typed.
    const credentials = { username: name.includes('@') ? name : name + DOMAIN, password };
    try {
      await perform(() => auth.login(credentials));
    } finally {
      credentials.password = '';
      setPassword('');
      setShowPassword(false);
    }
  }

  // The session is checked behind the intro.
  if (intro) return <Intro onDone={endIntro} />;

  if (initializing)
    return (
      <main className="boot" aria-live="polite">
        <Mark />
        <span className="spinner" />
        {m.checkingSession}
      </main>
    );

  if (profile)
    return (
      <div className="workspace">
        <aside className="sidebar">
          <WaterBackdrop />
          <a href="/" className="brand">
            <Mark />
            <BrandText />
          </a>
          <p className="nav-caption">{m.workspaceCaps}</p>
          <nav aria-label={m.navigation}>
            <button
              type="button"
              disabled={calendarBusy}
              onClick={() => setTab('overview')}
              className={`nav-item ${tab === 'overview' ? 'selected' : ''}`}
            >
              <Icon name="overview" />
              {m.overview}
            </button>
            <button
              type="button"
              disabled={calendarBusy}
              onClick={() => setTab('calendar')}
              className={`nav-item ${tab === 'calendar' ? 'selected' : ''}`}
            >
              <Icon name="calendar" />
              {m.calendar}
            </button>
            <button
              type="button"
              disabled={calendarBusy}
              onClick={() => setTab('projects')}
              className={`nav-item ${tab === 'projects' ? 'selected' : ''}`}
            >
              <Icon name="folder" />
              {m.projects}
            </button>
            <button
              type="button"
              disabled={calendarBusy}
              onClick={() => setTab('board')}
              className={`nav-item ${tab === 'board' ? 'selected' : ''}`}
            >
              <Icon name="bolt" />
              {m.board}
            </button>
            <button
              type="button"
              disabled={calendarBusy}
              onClick={() => setTab('tasks')}
              className={`nav-item ${tab === 'tasks' ? 'selected' : ''}`}
            >
              <Icon name="tasks" />
              {m.tasks}
            </button>
            <button
              type="button"
              disabled={calendarBusy}
              onClick={() => setTab('gantt')}
              className={`nav-item ${tab === 'gantt' ? 'selected' : ''}`}
            >
              <Icon name="gantt" />
              {m.gantt}
            </button>
            <button
              type="button"
              disabled={calendarBusy}
              onClick={() => setTab('time')}
              className={`nav-item ${tab === 'time' ? 'selected' : ''}`}
            >
              <Icon name="clock" />
              {m.time}
            </button>
          </nav>
          <div className="sidebar-bottom">
            <span className="connection-dot" />
            {m.companyRedmine}
            <ExternalLink className="sidebar-link">
              {m.openOriginal} <Icon name="arrowUpRight" />
            </ExternalLink>
          </div>
        </aside>
        <div className="workspace-content">
          <header className="workspace-header">
            <span>{m[tab]}</span>
            <div className="header-tools">
              <LanguageSwitch />
              <div className="user-chip">
                <span className="avatar">{profile.displayName.slice(0, 1).toUpperCase()}</span>
                <span>
                  {profile.displayName}
                  <small>@{profile.login}</small>
                </span>
              </div>
            </div>
          </header>
          {tab === 'calendar' ? (
            <Calendar
              key={profile.id}
              userId={profile.id}
              onExpired={calendarExpired}
              onBusy={setCalendarBusy}
            />
          ) : tab === 'projects' ? (
            <ProjectExplorer key={profile.id} userId={profile.id} onExpired={calendarExpired} />
          ) : tab === 'board' ? (
            <ProjectBoard key={profile.id} userId={profile.id} onExpired={calendarExpired} />
          ) : tab === 'tasks' ? (
            <TaskList key={profile.id} onExpired={calendarExpired} />
          ) : tab === 'gantt' ? (
            <Gantt key={profile.id} onExpired={calendarExpired} />
          ) : tab === 'time' ? (
            <TimeReport key={profile.id} onExpired={calendarExpired} />
          ) : (
            <main className="dashboard">
              <span className="eyebrow">{m.overviewEyebrow}</span>
              <h1>{m.hello(profile.displayName)}</h1>
              <p className="muted">{m.connected}</p>
              {error && (
                <div className="alert" role="alert">
                  {serverText(error.message)}
                </div>
              )}
              <section className="account-card" aria-labelledby="account-title">
                <div className="account-card-top">
                  <div>
                    <span className="status-badge">
                      <span className="connection-dot" />
                      {m.signedIn}
                    </span>
                    <h2 id="account-title">{m.account}</h2>
                  </div>
                  <span className="account-icon" aria-hidden="true">
                    <Icon name="shield" />
                  </span>
                </div>
                <dl>
                  <div>
                    <dt>{m.username}</dt>
                    <dd>{profile.login}</dd>
                  </div>
                  <div>
                    <dt>{m.accountId}</dt>
                    <dd>#{profile.id}</dd>
                  </div>
                  <div>
                    <dt>{m.server}</dt>
                    <dd>redmine.estuary.solutions</dd>
                  </div>
                  <div>
                    <dt>{m.application}</dt>
                    <dd>
                      {isDesktop ? 'Desktop' : 'Web'} · {appVersion}
                    </dd>
                  </div>
                </dl>
                <div className="card-actions">
                  <button
                    className="button secondary"
                    disabled={busy}
                    onClick={() => void perform(() => auth.status())}
                  >
                    {busy ? <span className="spinner" /> : <Icon name="refresh" />}
                    {busy ? m.processing : m.checkConnection}
                  </button>
                  <button
                    className="text-button"
                    disabled={busy}
                    onClick={() => void perform(() => auth.logout())}
                  >
                    <Icon name="logout" />
                    {m.signOut}
                  </button>
                </div>
              </section>
              <div className="next-section">
                <span className="section-index">{m.nextCaps}</span>
                <h2>{m.nextTitle}</h2>
                <p className="muted">{m.nextText}</p>
                <ExternalLink className="inline-link">
                  {m.goToRedmine} <Icon name="arrowUpRight" />
                </ExternalLink>
              </div>
            </main>
          )}
          <footer className="workspace-footer">
            ESTUARY SOLUTIONS WORKSPACE<span>{m.sessionFooter}</span>
          </footer>
        </div>
      </div>
    );

  return (
    <main className="login-layout">
      <section className="login-story" aria-label="Estuary Solutions Workspace">
        <WaterBackdrop />
        <a href="/" className="brand">
          <Mark />
          <BrandText />
        </a>
        <div className="story-content">
          <span className="story-eyebrow">
            <span />
            {m.storyEyebrow}
          </span>
          <h1>
            {m.storyTitle1}
            <br /> {m.storyTitle2}
            <br />
            <em>{m.storyTitle3}</em>
          </h1>
          <p>
            {m.storyText1}
            <br />
            {m.storyText2}
          </p>
        </div>
        <div className="story-footer">
          <span>{m.builtFor}</span>
          <span>01 / WORKSPACE</span>
        </div>
      </section>
      <section className="login-panel">
        <div className="login-panel-top">
          <span className="platform-tag">{isDesktop ? 'DESKTOP APP' : 'WEB APP'}</span>
          <div className="header-tools">
            <ExternalLink>
              {m.openRedmine} <Icon name="arrowUpRight" />
            </ExternalLink>
            <LanguageSwitch />
          </div>
        </div>
        <div className="login-form-container">
          <span className="eyebrow">{m.welcomeBack}</span>
          <h2>
            {m.signInTitle1}
            <br /> {m.signInTitle2}
          </h2>
          <p className="form-intro">{m.signInText}</p>
          <div className="server-label">
            <span className="server-icon" aria-hidden="true">
              <Icon name="server" />
            </span>
            <span>
              {m.companyRedmineCaps}
              <strong>redmine.estuary.solutions</strong>
            </span>
            <span className="server-fixed">{m.fixedServer}</span>
          </div>
          <form onSubmit={(event) => void login(event)} aria-busy={busy}>
            <label htmlFor="username">{m.username}</label>
            <div className="username-field">
              <input
                ref={usernameRef}
                id="username"
                name="username"
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                value={username}
                onChange={(event) => setUsername(localPart(event.target.value))}
                aria-describedby={username.includes('@') ? undefined : 'username-domain'}
                maxLength={236}
                placeholder={m.usernamePlaceholder}
                required
                disabled={busy}
              />
              {!username.includes('@') && <span id="username-domain">{DOMAIN}</span>}
            </div>
            <label htmlFor="password">{m.password}</label>
            <div className="password-field">
              <input
                id="password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                maxLength={4096}
                placeholder={m.passwordPlaceholder}
                required
                disabled={busy}
              />
              <button
                type="button"
                className="password-toggle"
                aria-label={showPassword ? m.hidePassword : m.showPassword}
                aria-pressed={showPassword}
                disabled={busy}
                onClick={() => setShowPassword(!showPassword)}
              >
                <Icon name={showPassword ? 'eyeOff' : 'eye'} />
              </button>
            </div>
            {error && (
              <div className="alert" role="alert">
                {serverText(error.message)}
              </div>
            )}
            <button
              className="button primary"
              type="submit"
              disabled={busy || !username.trim() || !password}
            >
              {busy ? (
                <>
                  <span className="spinner" />
                  {m.signingIn}
                </>
              ) : (
                <>
                  {m.signIn}
                  <Icon name="arrowRight" />
                </>
              )}
            </button>
          </form>
          <p className="session-note">
            <Icon name="lock" />
            {m.passwordNote1}
            <br />
            {m.passwordNote2}
          </p>
        </div>
        <footer className="login-footer">
          <span>{m.copyright}</span>
          <span>{appVersion}</span>
        </footer>
      </section>
    </main>
  );
}
