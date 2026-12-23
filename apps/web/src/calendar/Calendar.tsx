import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { ApiError, CalendarMonth, Issue } from '../../../../packages/contracts/src';
import { asApiError, calendar, isDesktop, openIssue } from '../transport';
import { IssueEditor, type EditMode } from './IssueEditor';
import { TimeLogDialog } from './TimeLogDialog';
import './calendar.css';

const monthOf = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
const hoursText = (hours: number) =>
  new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 }).format(hours);
const dateText = (date: string | null) => (date ? date.split('-').reverse().join('/') : '—');
function IssueLink({
  id,
  className,
  children,
}: {
  id: number;
  className?: string;
  children: ReactNode;
}) {
  const [failed, setFailed] = useState(false);
  return (
    <>
      <a
        className={className}
        href={`https://redmine.estuary.solutions/issues/${id}`}
        target="_blank"
        rel="noopener noreferrer"
        onClick={(event) => {
          if (!isDesktop) return;
          event.preventDefault();
          setFailed(false);
          openIssue(id).catch(() => setFailed(true));
        }}
      >
        {children}
      </a>
      {failed && <small role="alert">Không mở được trình duyệt.</small>}
    </>
  );
}
function tone(name: string) {
  const normalized = name.toLowerCase();
  const known: Record<string, string> = {
    bug: 'red',
    task: 'blue',
    'sub task': 'violet',
    'user story': 'amber',
    support: 'green',
    new: 'blue',
    'in progress': 'amber',
    resolved: 'green',
    done: 'green',
    closed: 'gray',
    rejected: 'red',
    feedback: 'violet',
  };
  if (known[normalized]) return known[normalized];
  return ['blue', 'violet', 'amber', 'green'][
    Array.from(normalized).reduce((sum, c) => sum + c.charCodeAt(0), 0) % 4
  ];
}
type Snapshot = CalendarMonth & { issues: Record<number, Issue>; failed: number[] };
type QueueItem = {
  id: number;
  subject: string;
  state: 'waiting' | 'processing' | 'updated' | 'skipped' | 'warning' | 'failed' | 'cancelled';
  message?: string;
};
const queueLabels: Record<QueueItem['state'], string> = {
  waiting: 'Đang chờ',
  processing: 'Đang xử lý…',
  updated: 'Đã cập nhật',
  skipped: 'Đã hoàn tất từ trước',
  warning: 'Cần kiểm tra',
  failed: 'Thất bại',
  cancelled: 'Chưa xử lý',
};

export function Calendar({
  onExpired,
  onBusy,
}: {
  onExpired(error: ApiError): void;
  onBusy(busy: boolean): void;
}) {
  const today = new Date();
  const [month, setMonth] = useState(monthOf(today));
  const [data, setData] = useState<Snapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [revision, setRevision] = useState(0);
  const [project, setProject] = useState('');
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const [hoursFilter, setHoursFilter] = useState('');
  const [editing, setEditing] = useState<{ id: number; mode: EditMode } | null>(null);
  const [logging, setLogging] = useState<{ id: number; date: string } | null>(null);
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [queueMonth, setQueueMonth] = useState('');
  const [running, setRunning] = useState(false);
  const operation = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setDetailsLoading(false);
    setError('');
    setData(null);
    async function load() {
      try {
        const result = await calendar.month(month);
        if (!active) return;
        if (result.month !== month)
          throw { code: 'UNEXPECTED_RESPONSE', message: 'Dữ liệu không đúng tháng đã chọn.' };
        const entries = result.entries.filter((e) => e.spent_on.startsWith(`${month}-`));
        setData({ ...result, entries, issues: {}, failed: [] });
        setLoading(false);
        setDetailsLoading(true);
        const ids = [...new Set(entries.flatMap((entry) => (entry.issue ? [entry.issue.id] : [])))];
        let next = 0;
        let expired = false;
        const worker = async () => {
          while (active && !expired && next < ids.length) {
            const id = ids[next++];
            try {
              const issue = await calendar.issue(id);
              if (active)
                setData((prev) =>
                  prev?.month === month
                    ? { ...prev, issues: { ...prev.issues, [id]: issue } }
                    : prev,
                );
            } catch (failure: unknown) {
              if (!active) return;
              const problem = asApiError(failure);
              if (problem.code === 'SESSION_EXPIRED') {
                expired = true;
                onExpired(problem);
                return;
              }
              setData((prev) =>
                prev?.month === month ? { ...prev, failed: [...prev.failed, id] } : prev,
              );
            }
          }
        };
        await Promise.all(Array.from({ length: Math.min(ids.length, 4) }, worker));
      } catch (failure: unknown) {
        if (active) {
          const problem = asApiError(failure);
          setError(problem.message);
          setData(null);
          if (problem.code === 'SESSION_EXPIRED') onExpired(problem);
        }
      } finally {
        if (active) {
          setLoading(false);
          setDetailsLoading(false);
        }
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [month, revision, onExpired]);

  useEffect(() => {
    onBusy(running || !!editing || !!logging);
  }, [running, editing, logging, onBusy]);

  const snapshot = data?.month === month ? data : null;
  const entries = snapshot?.entries ?? [];
  const issues = snapshot?.issues ?? {};
  const totals = useMemo(() => {
    const daily: Record<string, number> = {};
    for (const entry of data?.month === month ? data.entries : [])
      daily[entry.spent_on] = (daily[entry.spent_on] ?? 0) + entry.hours;
    for (const date of Object.keys(daily)) daily[date] = Math.round(daily[date] * 1e6) / 1e6;
    return daily;
  }, [data, month]);
  const projects = [
    ...new Map(entries.map((e) => [String(e.project.id), e.project.name])).entries(),
  ].sort((a, b) => a[1].localeCompare(b[1]));
  const statuses = [
    ...new Map(Object.values(issues).map((i) => [String(i.status.id), i.status.name])).entries(),
  ].sort((a, b) => a[1].localeCompare(b[1]));
  const filtered = entries.filter((e) => {
    const issue = e.issue ? issues[e.issue.id] : undefined;
    const term = search.trim().toLowerCase();
    return (
      (!project || String(e.project.id) === project) &&
      (!status || String(issue?.status.id) === status) &&
      (!hoursFilter ||
        (hoursFilter === 'full' ? totals[e.spent_on] >= 8 : totals[e.spent_on] < 8)) &&
      (!term ||
        `${e.issue?.id ?? ''} ${issue?.subject ?? ''} ${e.project.name} ${e.comments}`
          .toLowerCase()
          .includes(term))
    );
  });
  const ids = [...new Set(filtered.flatMap((e) => (e.issue ? [e.issue.id] : [])))];
  const [year, monthNumber] = month.split('-').map(Number);
  const firstYear = Math.min(year, today.getFullYear() - 10);
  const lastYear = Math.max(year, today.getFullYear() + 1);
  const years = Array.from({ length: lastYear - firstYear + 1 }, (_, i) => lastYear - i);
  const days = new Date(year, monthNumber, 0).getDate();
  const offset = (new Date(year, monthNumber - 1, 1).getDay() + 6) % 7;
  const workingDays = Array.from({ length: days }, (_, i) =>
    new Date(year, monthNumber - 1, i + 1).getDay(),
  ).filter((d) => d !== 0 && d !== 6).length;
  const total = Object.values(totals).reduce((sum, h) => sum + h, 0);
  const fullDays = Object.values(totals).filter((h) => h >= 8).length;
  const processed = queue.filter(
    (item) => item.state !== 'waiting' && item.state !== 'processing',
  ).length;
  const percent = queue.length ? Math.round((processed * 100) / queue.length) : 0;
  const disabled = running || !!editing || !!logging;

  function changeMonth(next: string) {
    if (!/^\d{4}-\d{2}$/.test(next) || next < '1900-01' || next > '9999-12' || disabled) return;
    setMonth(next);
    setProject('');
    setStatus('');
    setQueue([]);
    setNotice('');
  }
  function moveMonth(delta: number) {
    changeMonth(monthOf(new Date(year, monthNumber - 1 + delta, 1)));
  }
  function mergeIssue(issue: Issue) {
    setData((prev) =>
      prev
        ? {
            ...prev,
            issues: { ...prev.issues, [issue.id]: issue },
            failed: prev.failed.filter((id) => id !== issue.id),
          }
        : prev,
    );
  }
  function invalidateIssue(id: number) {
    setData((prev) => {
      if (!prev) return prev;
      const remaining = { ...prev.issues };
      delete remaining[id];
      return { ...prev, issues: remaining, failed: [...prev.failed, id] };
    });
  }

  async function completeMonth() {
    if (operation.current || disabled || loading || detailsLoading || !ids.length) return;
    operation.current = true;
    setRunning(true);
    onBusy(true);
    setNotice('');
    setQueueMonth(month);
    const tasks: QueueItem[] = ids.map((id) => ({
      id,
      subject: issues[id]?.subject ?? '',
      state: 'waiting',
    }));
    setQueue(tasks);
    let expired = false;
    let updated = 0,
      skipped = 0,
      problems = 0;
    const updateTask = (id: number, state: QueueItem['state'], message?: string) =>
      setQueue((prev) => prev.map((item) => (item.id === id ? { ...item, state, message } : item)));
    try {
      for (const task of tasks) {
        if (!mounted.current || expired) break;
        updateTask(task.id, 'processing');
        try {
          const result = await calendar.complete(task.id);
          if (!mounted.current) break;
          if (result.issue) mergeIssue(result.issue);
          else invalidateIssue(task.id);
          if (result.warning) {
            problems++;
            updateTask(task.id, 'warning', result.warning);
          } else if (result.updated) {
            updated++;
            updateTask(task.id, 'updated');
          } else {
            skipped++;
            updateTask(task.id, 'skipped');
          }
        } catch (failure: unknown) {
          const problem = asApiError(failure);
          problems++;
          if (!mounted.current) break;
          updateTask(task.id, 'failed', problem.message);
          if (problem.code === 'SESSION_EXPIRED') {
            expired = true;
            onExpired(problem);
          }
        }
      }
      if (mounted.current) {
        if (expired)
          setQueue((prev) =>
            prev.map((item) => (item.state === 'waiting' ? { ...item, state: 'cancelled' } : item)),
          );
        setNotice(
          `${updated} issue đã cập nhật · ${skipped} issue đã hoàn tất từ trước · ${problems} issue cần kiểm tra.`,
        );
      }
    } finally {
      operation.current = false;
      if (mounted.current) {
        setRunning(false);
        onBusy(false);
      }
    }
  }

  return (
    <main className="calendar-page">
      <div className="calendar-title">
        <div>
          <span className="eyebrow">THỜI GIAN CỦA BẠN</span>
          <h1>Calendar</h1>
          <p className="muted">Time log theo tháng · trạng thái và tiến độ issue từ Redmine.</p>
        </div>
        <button
          type="button"
          className="button secondary"
          disabled={disabled || loading}
          onClick={() => setRevision((v) => v + 1)}
        >
          Tải lại
        </button>
      </div>
      <div className="calendar-toolbar">
        <div className="month-controls">
          <button
            className="button secondary"
            aria-label="Tháng trước"
            disabled={disabled || month === '1900-01'}
            onClick={() => moveMonth(-1)}
          >
            ‹
          </button>
          {/* WKWebView (macOS desktop) has no month picker for <input type="month">. */}
          <select
            className="month-select"
            aria-label="Tháng hiển thị"
            value={monthNumber}
            disabled={disabled}
            onChange={(event) => changeMonth(`${year}-${event.target.value.padStart(2, '0')}`)}
          >
            {Array.from({ length: 12 }, (_, i) => (
              <option key={i} value={i + 1}>
                Tháng {i + 1}
              </option>
            ))}
          </select>
          <select
            className="year-select"
            aria-label="Năm hiển thị"
            value={year}
            disabled={disabled}
            onChange={(event) =>
              changeMonth(`${event.target.value}-${String(monthNumber).padStart(2, '0')}`)
            }
          >
            {years.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
          <button
            className="button secondary"
            aria-label="Tháng sau"
            disabled={disabled || month === '9999-12'}
            onClick={() => moveMonth(1)}
          >
            ›
          </button>
          <button
            className="text-button"
            disabled={disabled}
            onClick={() => changeMonth(monthOf(today))}
          >
            Tháng này
          </button>
        </div>
        <div className="month-progress">
          <span>
            Đã log{' '}
            <strong>
              {snapshot ? hoursText(total) : '—'} / {workingDays * 8}h
            </strong>
          </span>
          <progress
            aria-label="Giờ đã log trong tháng"
            max={workingDays * 8}
            value={Math.min(total, workingDays * 8)}
          />
          <small>
            {snapshot ? `${fullDays} ngày đủ 8h · ` : ''}mục tiêu T2–T6, chưa trừ ngày lễ
          </small>
        </div>
      </div>
      <div className="calendar-filters">
        <label>
          Dự án
          <select
            aria-label="Dự án"
            value={project}
            disabled={disabled || loading}
            onChange={(e) => setProject(e.target.value)}
          >
            <option value="">Tất cả dự án</option>
            {projects.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Status
          <select
            aria-label="Status"
            value={status}
            disabled={disabled || loading || detailsLoading}
            onChange={(e) => setStatus(e.target.value)}
          >
            <option value="">Tất cả status</option>
            {statuses.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Giờ trong ngày
          <select
            aria-label="Giờ trong ngày"
            value={hoursFilter}
            disabled={disabled || loading}
            onChange={(e) => setHoursFilter(e.target.value)}
          >
            <option value="">Tất cả ngày</option>
            <option value="full">Đủ 8 giờ</option>
            <option value="short">Chưa đủ 8 giờ</option>
          </select>
        </label>
        <label>
          Tìm issue
          <input
            type="search"
            placeholder="ID, tên issue, dự án, ghi chú…"
            value={search}
            disabled={disabled || loading}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
      </div>
      <div className="calendar-toolbar bulk-toolbar">
        <button
          className="button calendar-primary"
          disabled={disabled || loading || detailsLoading || !ids.length}
          onClick={() => void completeMonth()}
        >
          {running ? 'Đang cập nhật…' : 'Tự động Done / Resolved · Progress 100%'}
        </button>
        <span>
          {ids.length} issue duy nhất đang hiển thị trong tháng {monthNumber}/{year}. Chỉ cập nhật
          trường chưa đúng.
        </span>
      </div>
      {notice && (
        <p className="calendar-notice" role="status">
          {notice}
        </p>
      )}
      {error && (
        <div className="alert" role="alert">
          {error}{' '}
          <button type="button" className="text-button" onClick={() => setRevision((v) => v + 1)}>
            Thử lại
          </button>
        </div>
      )}
      {loading && (
        <p role="status" className="calendar-notice">
          Đang tải time log tháng {month}…
        </p>
      )}
      {detailsLoading && (
        <p role="status" className="calendar-notice">
          Đang tải status và progress của các issue…
        </p>
      )}
      {!!snapshot?.failed.length && (
        <p className="alert" role="alert">
          Không tải được chi tiết {snapshot.failed.length} issue. Bạn có thể tải lại; time log vẫn
          được giữ.
        </p>
      )}
      {!!queue.length && (
        <section className="bulk-queue" aria-label="Hàng đợi cập nhật issue">
          <div className="calendar-toolbar">
            <h2>Cập nhật tháng {queueMonth}</h2>
            <span role="status">
              {processed}/{queue.length} đã xử lý · {percent}%
            </span>
          </div>
          <progress aria-label="Tiến độ cập nhật issue" max={100} value={percent} />
          <ul>
            {queue.map((task) => (
              <li key={task.id} data-bulk-issue={task.id} data-state={task.state}>
                <div>
                  <IssueLink id={task.id}>
                    #{task.id} · {task.subject}
                  </IssueLink>
                  {task.message && <p>{task.message}</p>}
                </div>
                <strong>{queueLabels[task.state]}</strong>
              </li>
            ))}
          </ul>
        </section>
      )}
      <p className="calendar-legend">
        <span className="legend-full" />
        Đủ ≥ 8h <span className="legend-short" />
        Chưa đủ 8h <span className="legend-weekend" />
        Cuối tuần
        <small>Tổng giờ/ngày tính trên toàn bộ time log của bạn, kể cả khi lọc issue.</small>
      </p>
      {!loading && !error && !filtered.length && (
        <p className="calendar-notice" role="status">
          Không có time log phù hợp trong tháng này.
        </p>
      )}
      <div
        className="calendar-scroll"
        role="region"
        aria-label="Lịch time log theo tháng"
        tabIndex={0}
      >
        <div className="calendar-grid">
          {['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'].map((day) => (
            <div key={day} className="weekday">
              {day}
            </div>
          ))}
          {Array.from({ length: offset }, (_, i) => (
            <div key={`empty-${i}`} className="calendar-day blank" aria-hidden="true" />
          ))}
          {Array.from({ length: days }, (_, i) => {
            const date = `${month}-${String(i + 1).padStart(2, '0')}`;
            const weekend = [0, 6].includes(new Date(year, monthNumber - 1, i + 1).getDay());
            const dayHours = totals[date] ?? 0;
            const todayDate = `${monthOf(today)}-${String(today.getDate()).padStart(2, '0')}`;
            const dayEntries = filtered.filter((e) => e.spent_on === date);
            return (
              <section
                key={date}
                aria-label={date}
                aria-current={date === todayDate ? 'date' : undefined}
                data-hours={dayHours}
                className={`calendar-day ${loading || error ? '' : dayHours >= 8 ? 'full' : dayHours > 0 || (!weekend && date <= todayDate) ? 'short' : weekend ? 'weekend' : ''}`}
              >
                <div className="day-heading">
                  <strong>
                    {i + 1}
                    {date === todayDate && <em>Hôm nay</em>}
                  </strong>
                  <span>{snapshot ? `${hoursText(dayHours)} / 8h` : ''}</span>
                </div>
                {!loading &&
                  dayEntries.map((entry) => {
                    const issue = entry.issue ? issues[entry.issue.id] : undefined;
                    const id = entry.issue?.id;
                    const closed = issue?.status.name.toLowerCase() === 'closed';
                    return (
                      <article className="calendar-entry" key={entry.id} data-entry={entry.id}>
                        <div className="entry-project">
                          <span>{entry.project.name}</span>
                          <strong>{hoursText(entry.hours)}h</strong>
                        </div>
                        {id ? (
                          <IssueLink id={id} className={`entry-subject ${closed ? 'closed' : ''}`}>
                            #{id} · {issue?.subject ?? 'Issue'}
                          </IssueLink>
                        ) : (
                          <strong className="entry-subject">Time log theo dự án</strong>
                        )}
                        {issue && (
                          <span className={`issue-tag ${tone(issue.tracker.name)}`}>
                            {issue.tracker.name}
                          </span>
                        )}
                        {id && (
                          <div className="entry-actions">
                            <button
                              className="issue-tag log-time"
                              aria-label={`Log time issue #${id}`}
                              disabled={disabled}
                              onClick={() => setLogging({ id, date })}
                            >
                              + Log time
                            </button>
                            <button
                              disabled={disabled || detailsLoading}
                              className={`issue-tag ${issue ? tone(issue.status.name) : 'gray'}`}
                              onClick={() => setEditing({ id, mode: 'status' })}
                            >
                              Status:{' '}
                              {issue?.status.name ??
                                (snapshot?.failed.includes(id) ? 'Không tải được' : 'Đang tải…')}
                            </button>
                            <button
                              className="issue-tag blue"
                              disabled={disabled || detailsLoading}
                              onClick={() => setEditing({ id, mode: 'progress' })}
                            >
                              Progress: {issue ? `${issue.done_ratio}%` : '—'}
                            </button>
                            <button
                              className="issue-tag gray"
                              aria-label={`Sửa issue #${id}`}
                              disabled={disabled || detailsLoading}
                              onClick={() => setEditing({ id, mode: 'edit' })}
                            >
                              Sửa
                            </button>
                          </div>
                        )}
                        {entry.comments && <p className="entry-comment">{entry.comments}</p>}
                        {issue && (
                          <details className="entry-details">
                            <summary>Chi tiết issue</summary>
                            <dl>
                              <dt>Người phụ trách</dt>
                              <dd>{issue.assigned_to?.name ?? '—'}</dd>
                              <dt>Ưu tiên</dt>
                              <dd>{issue.priority?.name ?? '—'}</dd>
                              <dt>Bắt đầu</dt>
                              <dd>{dateText(issue.start_date)}</dd>
                              <dt>Hạn hoàn thành</dt>
                              <dd>{dateText(issue.due_date)}</dd>
                            </dl>
                          </details>
                        )}
                      </article>
                    );
                  })}
              </section>
            );
          })}
          {Array.from({ length: (7 - ((offset + days) % 7)) % 7 }, (_, i) => (
            <div key={`tail-${i}`} className="calendar-day blank" aria-hidden="true" />
          ))}
        </div>
      </div>
      {logging && (
        <TimeLogDialog
          id={logging.id}
          subject={issues[logging.id]?.subject ?? ''}
          initialDate={logging.date}
          loggedOn={(date) =>
            snapshot && date.startsWith(`${month}-`) ? (totals[date] ?? 0) : null
          }
          onExpired={onExpired}
          onClose={() => setLogging(null)}
          onReload={() => {
            setLogging(null);
            setRevision((v) => v + 1);
          }}
          onSaved={({ entry }, date, hours) => {
            if (!entry) setRevision((v) => v + 1);
            else if (entry.spent_on.startsWith(`${month}-`))
              setData((prev) => (prev ? { ...prev, entries: [...prev.entries, entry] } : prev));
            setNotice(
              `Đã log ${hoursText(hours)}h cho issue #${logging.id} ngày ${dateText(date)}.`,
            );
            setLogging(null);
          }}
        />
      )}
      {editing && (
        <IssueEditor
          id={editing.id}
          mode={editing.mode}
          onExpired={onExpired}
          onClose={() => {
            setEditing(null);
            onBusy(false);
          }}
          onSaved={(result) => {
            if (result.issue) mergeIssue(result.issue);
            else invalidateIssue(editing.id);
            setNotice(
              result.refreshRequired
                ? `Đã lưu issue #${editing.id}, cần tải lại để xác minh dữ liệu.`
                : `Đã cập nhật issue #${editing.id}.`,
            );
            setEditing(null);
            onBusy(false);
          }}
        />
      )}
    </main>
  );
}
