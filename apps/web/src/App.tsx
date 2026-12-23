import { useCallback, useEffect, useRef, useState, type FormEvent, type MouseEvent } from 'react';
import type { ApiError, AuthStatus } from '../../../packages/contracts/src';
import { asApiError, auth, isDesktop, openRedmine } from './transport';
import { Icon } from './Icon';
import { Calendar } from './calendar/Calendar';
import { ProjectExplorer } from './projects/ProjectExplorer';

const REDMINE_URL = 'https://redmine.estuary.solutions/';

function Mark() {
  return <img className="brand-mark" src="/brand/estuary-logo.png" alt="" width="44" height="44" />;
}

function ExternalLink({ children, className }: { children: React.ReactNode; className?: string }) {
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
      {failed && (
        <small role="alert">Không mở được trình duyệt. Truy cập redmine.estuary.solutions.</small>
      )}
    </>
  );
}

export function App() {
  const [session, setSession] = useState<AuthStatus | null>(null);
  const [initializing, setInitializing] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const operation = useRef(false);
  const usernameRef = useRef<HTMLInputElement>(null);
  const [tab, setTab] = useState<'overview' | 'calendar' | 'projects'>('overview');
  const [calendarBusy, setCalendarBusy] = useState(false);
  const calendarExpired = useCallback((problem: ApiError) => {
    setError(problem);
    setSession(null);
    setCalendarBusy(false);
  }, []);
  const profile = session?.profile;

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
    const credentials = { username: username.trim(), password };
    try {
      await perform(() => auth.login(credentials));
    } finally {
      credentials.password = '';
      setPassword('');
      setShowPassword(false);
    }
  }

  if (initializing)
    return (
      <main className="boot" aria-live="polite">
        <Mark />
        <span className="spinner" />
        Đang kiểm tra phiên đăng nhập…
      </main>
    );

  if (profile)
    return (
      <div className="workspace">
        <aside className="sidebar">
          <a href="/" className="brand">
            <Mark />
            <span>
              estuary<span className="brand-sub">REDMINE WORKSPACE</span>
            </span>
          </a>
          <p className="nav-caption">KHÔNG GIAN LÀM VIỆC</p>
          <nav aria-label="Điều hướng">
            <button
              type="button"
              disabled={calendarBusy}
              onClick={() => setTab('overview')}
              className={`nav-item ${tab === 'overview' ? 'selected' : ''}`}
            >
              <Icon name="overview" />
              Tổng quan
            </button>
            <button
              type="button"
              disabled={calendarBusy}
              onClick={() => setTab('calendar')}
              className={`nav-item ${tab === 'calendar' ? 'selected' : ''}`}
            >
              <Icon name="calendar" />
              Calendar
            </button>
            <button
              type="button"
              disabled={calendarBusy}
              onClick={() => setTab('projects')}
              className={`nav-item ${tab === 'projects' ? 'selected' : ''}`}
            >
              <Icon name="folder" />
              Dự án
            </button>
            <span className="nav-item unavailable">
              <Icon name="tasks" />
              Công việc<small>Sắp có</small>
            </span>
            <span className="nav-item unavailable">
              <Icon name="clock" />
              Thời gian<small>Sắp có</small>
            </span>
          </nav>
          <div className="sidebar-bottom">
            <span className="connection-dot" />
            Redmine công ty
            <ExternalLink className="sidebar-link">
              Mở trang gốc <Icon name="arrowUpRight" />
            </ExternalLink>
          </div>
        </aside>
        <div className="workspace-content">
          <header className="workspace-header">
            <span>{{ overview: 'Tổng quan', calendar: 'Calendar', projects: 'Dự án' }[tab]}</span>
            <div className="user-chip">
              <span className="avatar">{profile.displayName.slice(0, 1).toUpperCase()}</span>
              <span>
                {profile.displayName}
                <small>@{profile.login}</small>
              </span>
            </div>
          </header>
          {tab === 'calendar' ? (
            <Calendar onExpired={calendarExpired} onBusy={setCalendarBusy} />
          ) : tab === 'projects' ? (
            <ProjectExplorer key={profile.id} userId={profile.id} onExpired={calendarExpired} />
          ) : (
            <main className="dashboard">
              <span className="eyebrow">KHỞI ĐẦU MỚI, CÔNG VIỆC QUEN THUỘC</span>
              <h1>Xin chào, {profile.displayName}.</h1>
              <p className="muted">Không gian làm việc của bạn đã kết nối với Redmine Estuary.</p>
              {error && (
                <div className="alert" role="alert">
                  {error.message}
                </div>
              )}
              <section className="account-card" aria-labelledby="account-title">
                <div className="account-card-top">
                  <div>
                    <span className="status-badge">
                      <span className="connection-dot" />
                      Đã đăng nhập
                    </span>
                    <h2 id="account-title">Tài khoản Redmine</h2>
                  </div>
                  <span className="account-icon" aria-hidden="true">
                    <Icon name="shield" />
                  </span>
                </div>
                <dl>
                  <div>
                    <dt>Tên đăng nhập</dt>
                    <dd>{profile.login}</dd>
                  </div>
                  <div>
                    <dt>Mã tài khoản</dt>
                    <dd>#{profile.id}</dd>
                  </div>
                  <div>
                    <dt>Máy chủ</dt>
                    <dd>redmine.estuary.solutions</dd>
                  </div>
                  <div>
                    <dt>Ứng dụng</dt>
                    <dd>{isDesktop ? 'Desktop' : 'Web'} · v0.1.0</dd>
                  </div>
                </dl>
                <div className="card-actions">
                  <button
                    className="button secondary"
                    disabled={busy}
                    onClick={() => void perform(() => auth.status())}
                  >
                    {busy ? <span className="spinner" /> : <Icon name="refresh" />}
                    {busy ? 'Đang xử lý…' : 'Kiểm tra kết nối'}
                  </button>
                  <button
                    className="text-button"
                    disabled={busy}
                    onClick={() => void perform(() => auth.logout())}
                  >
                    <Icon name="logout" />
                    Đăng xuất
                  </button>
                </div>
              </section>
              <div className="next-section">
                <span className="section-index">TIẾP THEO</span>
                <h2>Một nơi cho mọi công việc.</h2>
                <p className="muted">
                  Dự án, công việc và lịch làm việc sẽ được bổ sung ở giai đoạn tiếp theo. Bạn có
                  thể tiếp tục làm việc trên Redmine hiện tại.
                </p>
                <ExternalLink className="inline-link">
                  Đến Redmine công ty <Icon name="arrowUpRight" />
                </ExternalLink>
              </div>
            </main>
          )}
          <footer className="workspace-footer">
            ESTUARY WORKSPACE<span>Phiên được giữ trong ứng dụng; mật khẩu không được lưu.</span>
          </footer>
        </div>
      </div>
    );

  return (
    <main className="login-layout">
      <section className="login-story" aria-label="Estuary Workspace">
        <a href="/" className="brand">
          <Mark />
          <span>
            estuary<span className="brand-sub">REDMINE WORKSPACE</span>
          </span>
        </a>
        <div className="story-content">
          <span className="story-eyebrow">
            <span />
            KHÔNG GIAN LÀM VIỆC CỦA ĐỘI NGŨ
          </span>
          <h1>
            Cùng một đội ngũ.
            <br /> Một nhịp làm việc
            <br />
            <em>mới.</em>
          </h1>
          <p>
            Kết nối với công việc quen thuộc,
            <br />
            trong một không gian gọn gàng hơn.
          </p>
          <div className="story-lines" aria-hidden="true">
            <span />
            <span />
            <span />
            <span />
            <span />
          </div>
        </div>
        <div className="story-footer">
          <span>ĐƯỢC XÂY DỰNG CHO ESTUARY</span>
          <span>01 / WORKSPACE</span>
        </div>
      </section>
      <section className="login-panel">
        <div className="login-panel-top">
          <span className="platform-tag">{isDesktop ? 'DESKTOP APP' : 'WEB APP'}</span>
          <ExternalLink>
            Mở Redmine gốc <Icon name="arrowUpRight" />
          </ExternalLink>
        </div>
        <div className="login-form-container">
          <span className="eyebrow">CHÀO MỪNG TRỞ LẠI</span>
          <h2>
            Đăng nhập vào
            <br /> không gian của bạn.
          </h2>
          <p className="form-intro">Sử dụng tài khoản Redmine công ty để tiếp tục.</p>
          <div className="server-label">
            <span className="server-icon" aria-hidden="true">
              <Icon name="server" />
            </span>
            <span>
              REDMINE CÔNG TY<strong>redmine.estuary.solutions</strong>
            </span>
            <span className="server-fixed">Cố định</span>
          </div>
          <form onSubmit={(event) => void login(event)} aria-busy={busy}>
            <label htmlFor="username">Tên đăng nhập</label>
            <input
              ref={usernameRef}
              id="username"
              name="username"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              maxLength={256}
              placeholder="Tên đăng nhập Redmine"
              required
              disabled={busy}
            />
            <label htmlFor="password">Mật khẩu</label>
            <div className="password-field">
              <input
                id="password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                maxLength={4096}
                placeholder="Nhập mật khẩu của bạn"
                required
                disabled={busy}
              />
              <button
                type="button"
                className="password-toggle"
                aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                aria-pressed={showPassword}
                disabled={busy}
                onClick={() => setShowPassword(!showPassword)}
              >
                <Icon name={showPassword ? 'eyeOff' : 'eye'} />
              </button>
            </div>
            {error && (
              <div className="alert" role="alert">
                {error.message}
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
                  Đang kết nối Redmine…
                </>
              ) : (
                <>
                  Đăng nhập
                  <Icon name="arrowRight" />
                </>
              )}
            </button>
          </form>
          <p className="session-note">
            <Icon name="lock" />
            Mật khẩu chỉ dùng để đăng nhập, không được lưu.
            <br />
            Phiên kết nối được giữ trong ứng dụng.
          </p>
        </div>
        <footer className="login-footer">
          <span>© Estuary · Nội bộ công ty</span>
          <span>v0.1.0</span>
        </footer>
      </section>
    </main>
  );
}
