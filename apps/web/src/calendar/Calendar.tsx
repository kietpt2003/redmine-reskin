import { useEffect, useMemo, useRef, useState } from 'react';
import type {
  ApiError,
  Issue,
  ReportCondition,
  TeamEntries,
  TimeEntry,
} from '../../../../packages/contracts/src';
import { useI18n, type Notice } from '../i18n';
import { asApiError, calendar, team } from '../transport';
import { Assignee } from '../Assignee';
import { IssueLink } from '../RedmineLink';
import { tone } from '../issueTone';
import { IssueEditor, type EditMode } from './IssueEditor';
import { DayTrace } from './DayTrace';
import { PersonDay } from './PersonDay';
import { TeamFilter } from './TeamFilter';
import { Water } from './Water';
import { TimeLogDialog } from './TimeLogDialog';
import './calendar.css';

const monthOf = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
const dateText = (date: string | null) => (date ? date.split('-').reverse().join('/') : '—');
type Snapshot = {
  month: string;
  entries: TimeEntry[];
  issues: Record<number, Issue>;
  failed: number[];
};
/** Filters that choose people; any other one leaves out part of their hours. */
const aboutPeople = ({ key }: ReportCondition) => key === 'user_id' || key.startsWith('user.');
const FINISHED = ['closed', 'done', 'resolved'];
const finished = (issue: Issue) => FINISHED.includes(issue.status.name.trim().toLowerCase());
/** Where the weekdays run: across the top (`columns`) or down the side (`rows`). */
type Layout = 'columns' | 'rows';
const LAYOUT_KEY = 'estuary.calendarLayout.v1';
function storedLayout(): Layout {
  try {
    return localStorage.getItem(LAYOUT_KEY) === 'rows' ? 'rows' : 'columns';
  } catch {
    return 'columns';
  }
}
type QueueItem = {
  id: number;
  subject: string;
  state: 'waiting' | 'processing' | 'updated' | 'skipped' | 'warning' | 'failed' | 'cancelled';
  message?: string;
};
export function Calendar({
  userId,
  onExpired,
  onBusy,
}: {
  userId: number;
  onExpired(error: ApiError): void;
  onBusy(busy: boolean): void;
}) {
  const { m, serverText } = useI18n();
  const today = new Date();
  const [month, setMonth] = useState(monthOf(today));
  const [data, setData] = useState<Snapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState<Notice | null>(null);
  const [revision, setRevision] = useState(0);
  // Whose time logs are shown: null for the signed-in user's own.
  const [scope, setScope] = useState<ReportCondition[] | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [loaded, setLoaded] = useState<{ count: number; total: number } | null>(null);
  const [person, setPerson] = useState('');
  const [project, setProject] = useState('');
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const [hoursFilter, setHoursFilter] = useState('');
  const [layout, setLayout] = useState(storedLayout);
  const [opened, setOpened] = useState<number | null>(null);
  const [editing, setEditing] = useState<{ id: number; mode: EditMode } | null>(null);
  const [logging, setLogging] = useState<{ id: number; date: string } | null>(null);
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [queueMonth, setQueueMonth] = useState('');
  const [running, setRunning] = useState(false);
  const operation = useRef(false);
  const mounted = useRef(true);
  const scroller = useRef<HTMLDivElement>(null);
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
    setLoaded(null);
    /** A team's month comes in parts, and its issues in lots of 100. */
    async function readTeam(filters: ReportCondition[]) {
      const found = new Map<number, TimeEntry>();
      for (let offset: number | null = 0; offset !== null;) {
        const part: TeamEntries = await team.entries({ month, filters, offset });
        if (!active) return;
        for (const entry of part.entries) found.set(entry.id, entry);
        offset = part.next;
        setLoaded({ count: found.size, total: part.total });
      }
      const entries = [...found.values()];
      setData({ month, entries, issues: {}, failed: [] });
      setLoading(false);
      setDetailsLoading(true);
      const ids = [...new Set(entries.flatMap((entry) => (entry.issue ? [entry.issue.id] : [])))];
      for (let i = 0; i < ids.length; i += 100) {
        const lot = ids.slice(i, i + 100);
        let issues: Issue[] = [];
        try {
          issues = await team.issues(lot);
        } catch (failure: unknown) {
          if (asApiError(failure).code === 'SESSION_EXPIRED') throw failure;
        }
        if (!active) return;
        const read = Object.fromEntries(issues.map((issue) => [issue.id, issue]));
        setData(
          (prev) =>
            prev && {
              ...prev,
              issues: { ...prev.issues, ...read },
              failed: [...prev.failed, ...lot.filter((id) => !read[id])],
            },
        );
      }
    }
    async function load() {
      try {
        if (scope) {
          await readTeam(scope);
          return;
        }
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
  }, [month, scope, revision, onExpired]);

  useEffect(() => {
    onBusy(running || !!editing || !!logging);
  }, [running, editing, logging, onBusy]);

  // With weekdays down the side the weeks run sideways, so the current one may start out of view.
  useEffect(() => {
    const region = scroller.current;
    const current = region?.querySelector<HTMLElement>('[aria-current="date"]');
    if (layout !== 'rows' || loading || !region || !current) return;
    const label = region.querySelector<HTMLElement>('.weekday')?.offsetWidth ?? 0;
    region.scrollLeft +=
      current.getBoundingClientRect().left - region.getBoundingClientRect().left - label;
  }, [layout, loading, month]);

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
  // Each person's hours by day, as 8h is a target for one person.
  const personal = useMemo(() => {
    const hours: Record<string, number> = {};
    for (const { user, spent_on, hours: h } of data?.month === month ? data.entries : []) {
      const key = `${user.id}|${spent_on}`;
      hours[key] = Math.round(((hours[key] ?? 0) + h) * 1e6) / 1e6;
    }
    return hours;
  }, [data, month]);
  const hoursOf = (user: number, date: string) => personal[`${user}|${date}`] ?? 0;
  const partial = !!scope?.some((filter) => !aboutPeople(filter));
  const people = [...new Map(entries.map((e) => [e.user.id, e.user.name])).entries()].sort((a, b) =>
    a[1].localeCompare(b[1]),
  );
  // People chosen by name count even without a time log.
  const chosen = scope?.find(({ key, operator }) => key === 'user_id' && operator === '=');
  const chosenIds = new Set(chosen?.values.map((id) => (id === 'me' ? userId : Number(id))));
  const headcount = scope ? Math.max(1, people.length, chosenIds.size) : 1;
  const fullOn = (date: string) => people.filter(([id]) => hoursOf(id, date) >= 8).length;
  const isFull = (date: string) => (scope ? fullOn(date) >= headcount : (totals[date] ?? 0) >= 8);
  // Whether every time log of the signed-in user is among those loaded.
  const mineShown =
    !scope || (!partial && scope.length === (chosen ? 1 : 0) && (!chosen || chosenIds.has(userId)));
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
      (!hoursFilter || (hoursFilter === 'full') === hoursOf(e.user.id, e.spent_on) >= 8) &&
      (!person || String(e.user.id) === person) &&
      (!term ||
        `${e.issue?.id ?? ''} ${issue?.subject ?? ''} ${e.project.name} ${e.comments} ${scope ? e.user.name : ''}`
          .toLowerCase()
          .includes(term))
    );
  });
  // Never finishes issues in bulk that only other people worked on.
  const ids = [
    ...new Set(
      filtered.flatMap((e) => (e.issue && (!scope || e.user.id === userId) ? [e.issue.id] : [])),
    ),
  ];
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
  const scale = Math.max(8, Math.ceil(Math.max(0, ...Object.values(scope ? personal : totals))));
  const fullDays = Object.keys(totals).filter(isFull).length;
  const target = workingDays * 8 * headcount;
  const processed = queue.filter(
    (item) => item.state !== 'waiting' && item.state !== 'processing',
  ).length;
  const percent = queue.length ? Math.round((processed * 100) / queue.length) : 0;
  const disabled = running || !!editing || !!logging;

  function changeMonth(next: string) {
    if (!/^\d{4}-\d{2}$/.test(next) || next < '1900-01' || next > '9999-12' || disabled) return;
    setMonth(next);
    clearFilters();
  }
  function clearFilters() {
    setPerson('');
    setProject('');
    setStatus('');
    setQueue([]);
    setNotice(null);
  }
  function changeScope(next: ReportCondition[] | null) {
    if (disabled) return;
    setHoursFilter('');
    clearFilters();
    // Applying the same filters again reads the calendar again.
    setScope(next);
  }
  function changeLayout(next: Layout) {
    setLayout(next);
    try {
      localStorage.setItem(LAYOUT_KEY, next);
    } catch {
      /* The choice still applies until the calendar is closed. */
    }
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
    setNotice(null);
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
        setNotice({ text: (m) => m.completeResult(updated, skipped, problems) });
      }
    } finally {
      operation.current = false;
      if (mounted.current) {
        setRunning(false);
        onBusy(false);
      }
    }
  }

  const card = (entry: TimeEntry) => {
    const issue = entry.issue ? issues[entry.issue.id] : undefined;
    const id = entry.issue?.id;
    const closed = issue?.status.name.toLowerCase() === 'closed';
    return (
      <article className="calendar-entry" key={entry.id} data-entry={entry.id}>
        {issue && <Water level={issue.done_ratio} />}
        <div className="entry-project">
          <span>{entry.project.name}</span>
          <strong>{m.number(entry.hours)}h</strong>
        </div>
        {id ? (
          <IssueLink id={id} className={`entry-subject ${closed ? 'closed' : ''}`}>
            <Assignee person={issue?.assigned_to} />#{id} · {issue?.subject ?? 'Issue'}
          </IssueLink>
        ) : (
          <strong className="entry-subject">{m.projectTimeLog}</strong>
        )}
        {issue && (
          <span className={`issue-tag ${tone(issue.tracker.name)}`}>{issue.tracker.name}</span>
        )}
        {id && (
          <div className="entry-actions">
            <button
              className="issue-tag log-time"
              aria-label={m.logTimeIssue(id)}
              disabled={disabled}
              onClick={() => setLogging({ id, date: entry.spent_on })}
            >
              + Log time
            </button>
            <button
              disabled={disabled || detailsLoading}
              className={`issue-tag ${issue ? tone(issue.status.name) : 'gray'}`}
              onClick={() => setEditing({ id, mode: 'status' })}
            >
              Status:{' '}
              {issue?.status.name ?? (snapshot?.failed.includes(id) ? m.loadFailed : m.loading)}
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
              aria-label={m.editIssue(id)}
              disabled={disabled || detailsLoading}
              onClick={() => setEditing({ id, mode: 'edit' })}
            >
              {m.edit}
            </button>
          </div>
        )}
        {entry.comments && <p className="entry-comment">{entry.comments}</p>}
        {issue && (
          <details className="entry-details">
            <summary>{m.issueDetails}</summary>
            <dl>
              <dt>{m.assignee}</dt>
              <dd>{issue.assigned_to?.name ?? '—'}</dd>
              <dt>{m.priority}</dt>
              <dd>{issue.priority?.name ?? '—'}</dd>
              <dt>{m.startDate}</dt>
              <dd>{dateText(issue.start_date)}</dd>
              <dt>{m.dueDate}</dt>
              <dd>{dateText(issue.due_date)}</dd>
            </dl>
          </details>
        )}
      </article>
    );
  };

  /** A day's time logs, of one person when the calendar shows several. */
  const logs = (date: string, shown: TimeEntry[], user?: number) => {
    const own = (e: TimeEntry) => user === undefined || e.user.id === user;
    return layout === 'columns' ? (
      <div className="day-entries">{shown.filter(own).map(card)}</div>
    ) : (
      <DayTrace
        entries={entries.filter((e) => e.spent_on === date && own(e))}
        shown={shown.filter(own)}
        scale={scale}
        issues={issues}
        opened={opened}
        onToggle={(id) => setOpened((now) => (now === id ? null : id))}
        card={card}
      />
    );
  };

  return (
    <main className="calendar-page">
      <div className="calendar-title">
        <div>
          <span className="eyebrow">{m.calendarEyebrow}</span>
          <h1>{m.calendar}</h1>
          <p className="muted">{m.calendarText}</p>
        </div>
        <button
          type="button"
          className="button secondary"
          disabled={disabled || loading}
          onClick={() => setRevision((v) => v + 1)}
        >
          {m.reload}
        </button>
      </div>
      <div className="calendar-toolbar">
        <div className="month-controls">
          <button
            className="button secondary"
            aria-label={m.previousMonth}
            disabled={disabled || month === '1900-01'}
            onClick={() => moveMonth(-1)}
          >
            ‹
          </button>
          {/* WKWebView (macOS desktop) has no month picker for <input type="month">. */}
          <select
            className="month-select"
            aria-label={m.shownMonth}
            value={monthNumber}
            disabled={disabled}
            onChange={(event) => changeMonth(`${year}-${event.target.value.padStart(2, '0')}`)}
          >
            {Array.from({ length: 12 }, (_, i) => (
              <option key={i} value={i + 1}>
                {m.monthName(i + 1)}
              </option>
            ))}
          </select>
          <select
            className="year-select"
            aria-label={m.shownYear}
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
            aria-label={m.nextMonth}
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
            {m.thisMonth}
          </button>
        </div>
        <div className="month-progress">
          <span>
            {m.logged}{' '}
            <strong>
              {snapshot ? m.number(total) : '—'}
              {partial ? 'h' : ` / ${m.number(target)}h`}
            </strong>
          </span>
          {partial ? (
            <small>{m.partialHours}</small>
          ) : (
            <>
              <progress aria-label={m.loggedInMonth} max={target} value={Math.min(total, target)} />
              <small>
                {snapshot ? m.fullDays(fullDays) : ''}
                {scope ? m.peopleTarget(headcount) : m.monthTarget}
              </small>
            </>
          )}
        </div>
      </div>
      <div className="calendar-scope" role="group" aria-label={m.calendarScope}>
        <button
          type="button"
          aria-pressed={!choosing}
          disabled={disabled}
          onClick={() => {
            setChoosing(false);
            if (scope) changeScope(null);
          }}
        >
          {m.onlyMe}
        </button>
        <button
          type="button"
          aria-pressed={choosing}
          disabled={disabled}
          onClick={() => setChoosing(true)}
        >
          {m.severalPeople}
        </button>
      </div>
      {choosing && (
        <TeamFilter
          applied={scope}
          disabled={disabled || loading}
          onApply={changeScope}
          onExpired={onExpired}
        />
      )}
      <div className={`calendar-filters ${scope ? 'several-filters' : ''}`}>
        {scope && (
          <label>
            {m.person}
            <select
              aria-label={m.person}
              value={person}
              disabled={disabled || loading}
              onChange={(e) => setPerson(e.target.value)}
            >
              <option value="">
                {m.allPeople} ({people.length})
              </option>
              {people.map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          {m.project}
          <select
            aria-label={m.project}
            value={project}
            disabled={disabled || loading}
            onChange={(e) => setProject(e.target.value)}
          >
            <option value="">{m.allProjects}</option>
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
            <option value="">{m.allStatuses}</option>
            {statuses.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label>
          {m.dayHours}
          <select
            aria-label={m.dayHours}
            value={hoursFilter}
            disabled={disabled || loading || partial}
            onChange={(e) => setHoursFilter(e.target.value)}
          >
            <option value="">{m.allDays}</option>
            <option value="full">{m.atLeast8}</option>
            <option value="short">{m.under8}</option>
          </select>
        </label>
        <label>
          {m.findIssue}
          <input
            type="search"
            placeholder={m.findIssuePlaceholder}
            value={search}
            disabled={disabled || loading}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        <label>
          {m.layout}
          <select
            aria-label={m.layout}
            value={layout}
            onChange={(e) => changeLayout(e.target.value as Layout)}
          >
            <option value="columns">{m.layoutColumns}</option>
            <option value="rows">{m.layoutRows}</option>
          </select>
        </label>
      </div>
      <div className="calendar-toolbar bulk-toolbar">
        <button
          className="button calendar-primary"
          disabled={disabled || loading || detailsLoading || !ids.length}
          onClick={() => void completeMonth()}
        >
          {running ? m.updating : m.completeAll}
        </button>
        <span>
          {scope ? m.completeOwn(ids.length) : m.completeScope(ids.length, monthNumber, year)}
        </span>
      </div>
      {notice && (
        <p className="calendar-notice" role="status">
          {notice.text(m)}
        </p>
      )}
      {error && (
        <div className="alert" role="alert">
          {serverText(error)}{' '}
          <button type="button" className="text-button" onClick={() => setRevision((v) => v + 1)}>
            {m.retry}
          </button>
        </div>
      )}
      {loading && (
        <p role="status" className="calendar-notice">
          {loaded ? m.loadedLogs(loaded.count, loaded.total) : m.loadingMonth(month)}
        </p>
      )}
      {detailsLoading && (
        <p role="status" className="calendar-notice">
          {m.loadingDetails}
        </p>
      )}
      {!!snapshot?.failed.length && (
        <p className="alert" role="alert">
          {m.detailsFailed(snapshot.failed.length)}
        </p>
      )}
      {!!queue.length && (
        <section className="bulk-queue" aria-label={m.queue}>
          <div className="calendar-toolbar">
            <h2>{m.queueTitle(queueMonth)}</h2>
            <span role="status">{m.queueProgress(processed, queue.length, percent)}</span>
          </div>
          <progress aria-label={m.queueProgressLabel} max={100} value={percent} />
          <ul>
            {queue.map((task) => (
              <li key={task.id} data-bulk-issue={task.id} data-state={task.state}>
                <div>
                  <IssueLink id={task.id}>
                    #{task.id} · {task.subject}
                  </IssueLink>
                  {task.message && <p>{serverText(task.message)}</p>}
                </div>
                <strong>{m.queueStates[task.state]}</strong>
              </li>
            ))}
          </ul>
        </section>
      )}
      <p className="calendar-legend">
        <span className="legend-full" />
        {m.legendFull} <span className="legend-short" />
        {m.legendShort} <span className="legend-weekend" />
        {m.legendWeekend}
        <small>
          {scope ? m.legendTeam : m.legendText} {layout === 'rows' ? m.traceText : m.waterText}
        </small>
      </p>
      {!loading && !error && !filtered.length && (
        <p className="calendar-notice" role="status">
          {m.noTimeLogs}
        </p>
      )}
      <div
        ref={scroller}
        className={`calendar-scroll ${layout}`}
        role="region"
        aria-label={m.calendarRegion}
        tabIndex={0}
      >
        <div className="calendar-grid">
          {m.weekdays.map((day) => (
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
            // Like the hours, the count covers the whole day whatever the filters show.
            const dayIssues = [
              ...new Set(
                entries.flatMap((e) => (e.spent_on === date && e.issue ? [e.issue.id] : [])),
              ),
            ];
            const known = dayIssues.every((id) => issues[id]);
            const done = dayIssues.filter((id) => issues[id] && finished(issues[id])).length;
            return (
              <section
                key={date}
                aria-label={date}
                aria-current={date === todayDate ? 'date' : undefined}
                data-hours={dayHours}
                className={`calendar-day ${loading || error ? '' : partial ? (weekend ? 'weekend' : '') : isFull(date) ? 'full' : dayHours > 0 || (!weekend && date <= todayDate) ? 'short' : weekend ? 'weekend' : ''}`}
              >
                <div className="day-heading">
                  <strong>
                    {i + 1}
                    {date === todayDate && <em>{m.today}</em>}
                  </strong>
                  {!!dayIssues.length && (
                    <b
                      className={`day-done ${known && done === dayIssues.length ? 'all' : ''}`}
                      title={m.dayDone}
                    >
                      <span aria-hidden="true">✓ </span>
                      {known ? done : '–'}/{dayIssues.length}
                      <span className="visually-hidden"> {m.dayDone}</span>
                    </b>
                  )}
                  <span
                    className="day-hours"
                    title={
                      scope && snapshot && !partial
                        ? m.peopleFull(fullOn(date), headcount)
                        : undefined
                    }
                  >
                    {snapshot &&
                      (partial
                        ? `${m.number(dayHours)}h`
                        : `${m.number(dayHours)} / ${m.number(8 * headcount)}h`)}
                  </span>
                </div>
                {!loading &&
                  !!dayEntries.length &&
                  (scope ? (
                    <div className="day-people">
                      {people
                        .filter(([id]) => dayEntries.some((e) => e.user.id === id))
                        .map(([id, name]) => (
                          <PersonDay
                            key={`${id}-${layout}`}
                            name={name}
                            hours={hoursOf(id, date)}
                            complete={!partial}
                            startOpen={headcount <= 3}
                          >
                            {() => logs(date, dayEntries, id)}
                          </PersonDay>
                        ))}
                    </div>
                  ) : (
                    logs(date, dayEntries)
                  ))}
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
            snapshot && mineShown && date.startsWith(`${month}-`)
              ? ((scope ? hoursOf(userId, date) : totals[date]) ?? 0)
              : null
          }
          onExpired={onExpired}
          onClose={() => setLogging(null)}
          onReload={() => {
            setLogging(null);
            setRevision((v) => v + 1);
          }}
          onSaved={({ entry }, date, hours) => {
            // Redmine decides whether the new log matches the filters.
            if (!entry || (scope && !mineShown)) setRevision((v) => v + 1);
            else if (entry.spent_on.startsWith(`${month}-`))
              setData((prev) => (prev ? { ...prev, entries: [...prev.entries, entry] } : prev));
            setNotice({ text: (m) => m.timeLogged(hours, logging.id, dateText(date)) });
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
            setNotice({
              text: (m) =>
                result.refreshRequired
                  ? m.issueSavedUnverified(editing.id)
                  : m.issueUpdated(editing.id),
            });
            setEditing(null);
            onBusy(false);
          }}
        />
      )}
    </main>
  );
}
