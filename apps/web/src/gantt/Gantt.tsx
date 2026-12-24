import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type {
  ApiError,
  Task,
  TaskOptions,
  TaskQuery,
  TimeEntry,
} from '../../../../packages/contracts/src';
import { Assignee } from '../Assignee';
import { IssueEditor, type EditMode } from '../calendar/IssueEditor';
import { TimeLogDialog } from '../calendar/TimeLogDialog';
import { useI18n, type Notice } from '../i18n';
import { tone } from '../issueTone';
import { IssueLink } from '../RedmineLink';
import { dateText, defaultQuery, finished, isoDate, updateTask } from '../tasks/filters';
import { TaskFilters } from '../tasks/TaskFilters';
import { asApiError, tasks as transport } from '../transport';
import {
  byDate,
  dateOf,
  dayOf,
  isLate,
  monthsIn,
  rangeOf,
  SCALES,
  spanOf,
  step,
  summarize,
  ticks,
  withSubprojects,
  type Range,
  type Scale,
  type Summary,
} from './timeline';
import { useTimeLogs } from './useTimeLogs';
import '../calendar/calendar.css';
import './gantt.css';

/** Issues read before asking whether to go on. */
const LOT = 500;
/** Days ahead that count as due soon. */
const SOON = 7;
type Show = 'all' | 'late' | 'soon' | 'done' | 'undated';
type Offsets = TaskQuery['offsets'];
const unread = (next: Offsets) => next.some((offset) => offset !== null);

export function Gantt({ onExpired }: { onExpired(error: ApiError): void }) {
  const { m, serverText } = useI18n();
  const today = isoDate(new Date());
  const now = dayOf(today);
  const [options, setOptions] = useState<TaskOptions | null>(null);
  const [query, setQuery] = useState<TaskQuery | null>(null);
  const [applied, setApplied] = useState<TaskQuery | null>(null);
  const [project, setProject] = useState('');
  const [list, setList] = useState<{ tasks: Task[]; total: number; next: Offsets } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState<Notice | null>(null);
  const [revision, setRevision] = useState(0);
  const [scale, setScale] = useState<Scale>('months');
  const [day, setDay] = useState(now);
  const [groupBy, setGroupBy] = useState<'project' | 'person'>('project');
  const [show, setShow] = useState<Show>('all');
  const [withLogs, setWithLogs] = useState(true);
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
  const [opened, setOpened] = useState<number | null>(null);
  const [editing, setEditing] = useState<{ id: number; mode: EditMode } | null>(null);
  const [logging, setLogging] = useState<Task | null>(null);
  // Only the newest list is shown, and nothing after the tab is closed.
  const latest = useRef(0);

  const failed = useCallback(
    (failure: unknown) => {
      const problem = asApiError(failure);
      if (problem.code === 'SESSION_EXPIRED') onExpired(problem);
      return problem.message;
    },
    [onExpired],
  );

  /** Reads page after page, as progress only means something with all issues of a project. */
  const load = useCallback(
    async (wanted: TaskQuery, from: Offsets = []) => {
      const id = ++latest.current;
      setLoading(true);
      setError('');
      setNotice(null);
      if (!from.length) {
        setApplied(wanted);
        setList(null);
        setOpened(null);
        setShow('all');
      }
      try {
        let offsets = from;
        let read = 0;
        do {
          const page = await transport.list({ ...wanted, offsets });
          if (latest.current !== id) return;
          const first = !offsets.length;
          offsets = page.next;
          read += page.tasks.length;
          setList((prev) => {
            if (first || !prev)
              return { tasks: page.tasks, total: page.total ?? 0, next: page.next };
            const shown = new Set(prev.tasks.map((task) => task.id));
            const added = page.tasks.filter((task) => !shown.has(task.id));
            return { ...prev, tasks: [...prev.tasks, ...added], next: page.next };
          });
        } while (unread(offsets) && read < LOT);
      } catch (failure: unknown) {
        if (latest.current === id) setError(failed(failure));
      } finally {
        if (latest.current === id) setLoading(false);
      }
    },
    [failed],
  );

  const reset = useCallback(
    (from: TaskOptions) => {
      const next = defaultQuery(from.filters);
      setProject('');
      setQuery(next);
      void load(next);
    },
    [load],
  );

  useEffect(() => {
    const id = ++latest.current;
    setLoading(true);
    setError('');
    transport
      .options()
      .then((result) => {
        if (latest.current !== id) return;
        setOptions(result);
        reset(result);
      })
      .catch((failure: unknown) => {
        if (latest.current !== id) return;
        setError(failed(failure));
        setLoading(false);
      });
    return () => {
      latest.current++;
    };
  }, [revision, reset, failed]);

  /** A whole project: everyone's issues, finished ones too, or its progress would be too low. */
  function chooseProject(id: string) {
    if (!options) return;
    if (!id) return reset(options);
    const next: TaskQuery = {
      ...defaultQuery([]),
      related: [],
      filters: [
        {
          key: 'project_id',
          operator: '=',
          values: withSubprojects(options.projects, id).slice(0, 200),
        },
      ],
    };
    setProject(id);
    setQuery(next);
    void load(next);
  }

  const range = useMemo(() => rangeOf(scale, day), [scale, day]);
  const lines = useMemo(() => ticks(scale, range), [scale, range]);
  const tasks = useMemo(() => [...(list?.tasks ?? [])].sort(byDate), [list]);
  const projects = useMemo(
    () => [...new Set(tasks.map((task) => task.project.id))].sort((a, b) => a - b),
    [tasks],
  );
  // A year of days is too narrow to tell one from the next.
  const logsShown = withLogs && scale !== 'year';
  const months = useMemo(
    () => (logsShown && !loading && projects.length ? monthsIn(range) : null),
    [logsShown, loading, projects, range],
  );
  const timeLogs = useTimeLogs(months, projects, failed);
  const logsOf = useMemo(() => {
    const byIssue = new Map<number, TimeEntry[]>();
    for (const entry of timeLogs.logs) {
      const at = dayOf(entry.spent_on);
      if (!entry.issue || at < range.from || at >= range.to) continue;
      byIssue.set(entry.issue.id, [...(byIssue.get(entry.issue.id) ?? []), entry]);
    }
    return byIssue;
  }, [timeLogs.logs, range]);

  const soon = (task: Task) =>
    !!task.due_date &&
    !finished(task) &&
    task.due_date >= today &&
    dayOf(task.due_date) <= now + SOON;
  const matches: Record<Show, (task: Task) => boolean> = {
    all: () => true,
    late: (task) => isLate(task, today),
    soon,
    done: finished,
    undated: (task) => !spanOf(task),
  };
  const visible = tasks.filter(matches[show]);
  const groups = new Map<string, { name: string; tasks: Task[] }>();
  for (const task of visible) {
    if (!spanOf(task)) continue;
    const { id, name } =
      groupBy === 'project' ? task.project : (task.assigned_to ?? { id: 0, name: m.unassigned });
    const key = `${groupBy}-${id}`;
    if (!groups.has(key)) groups.set(key, { name, tasks: [] });
    groups.get(key)!.tasks.push(task);
  }
  const undated = visible.filter((task) => !spanOf(task));
  const total = summarize(tasks, today);

  const percent = (at: number) => ((at - range.from) * 100) / (range.to - range.from);
  /** The part of a span on screen. */
  const place = ({ from, to }: Range): CSSProperties => {
    const [left, right] = [Math.max(from, range.from), Math.min(to, range.to)];
    return { left: `${percent(left)}%`, width: `${percent(right) - percent(left)}%` };
  };
  const onScreen = ({ from, to }: Range) => from < range.to && to > range.from;
  /** Stands in for a bar that is out of view, and leads to it. */
  const elsewhere = (span: Range) => {
    const before = span.to <= range.from;
    const at = before ? span.to - 1 : span.from;
    return (
      <button
        type="button"
        className={`gantt-elsewhere ${before ? 'before' : 'after'}`}
        aria-label={m.showDate(dateText(dateOf(at)))}
        onClick={() => setDay(at)}
      >
        {before ? '‹ ' : ''}
        {dateText(dateOf(at))}
        {before ? '' : ' ›'}
      </button>
    );
  };

  const toggle = (key: string) =>
    setFolded((prev) => {
      const next = new Set(prev);
      if (!next.delete(key)) next.add(key);
      return next;
    });

  const progressText = ({ progress, planned }: Summary) =>
    planned === null ? `${progress}%` : m.progressAgainst(progress, planned);
  const behind = ({ progress, planned }: Summary) => planned !== null && progress < planned;

  const row = (task: Task) => {
    const span = spanOf(task);
    const late = isLate(task, today);
    const done = finished(task);
    const logs = logsOf.get(task.id) ?? [];
    const daily = new Map<string, number>();
    for (const { spent_on, hours } of logs) daily.set(spent_on, (daily.get(spent_on) ?? 0) + hours);
    const dates = `${dateText(task.start_date)} → ${dateText(task.due_date)}`;
    const label = `#${task.id} · ${task.subject} · ${dates} · ${task.done_ratio}%${late ? ` · ${m.overdue}` : ''}`;
    const open = opened === task.id;
    return (
      <li key={task.id} data-gantt={task.id} className="gantt-item">
        <div className="gantt-row">
          <div className="gantt-name">
            <span className="gantt-subject" title={task.subject}>
              <Assignee person={task.assigned_to} />
              <IssueLink id={task.id} className={done ? 'closed' : undefined}>
                #{task.id} · {task.subject}
              </IssueLink>
            </span>
            <span className="gantt-meta">
              <span className={`issue-tag ${tone(task.status.name)}`}>{task.status.name}</span>
              <strong>{task.done_ratio}%</strong>
              {late && <em>{m.daysLate(now - dayOf(task.due_date!))}</em>}
              <button
                type="button"
                className="text-button"
                aria-expanded={open}
                aria-label={m.detailsOf(task.id)}
                onClick={() => setOpened(open ? null : task.id)}
              >
                {m.issueDetails}
              </button>
            </span>
          </div>
          <div className="gantt-lane">
            {!span ? (
              <button
                type="button"
                className="gantt-elsewhere before"
                aria-label={m.setDatesOf(task.id)}
                onClick={() => setEditing({ id: task.id, mode: 'edit' })}
              >
                {m.setDates}
              </button>
            ) : onScreen(span) ? (
              <button
                type="button"
                className={[
                  'gantt-bar',
                  late && 'late',
                  done && 'done',
                  (!task.start_date || !task.due_date) && 'partial',
                  span.from < range.from && 'cut-left',
                  span.to > range.to && 'cut-right',
                ]
                  .filter(Boolean)
                  .join(' ')}
                style={place(span)}
                title={label}
                aria-label={label}
                onClick={() => setOpened(open ? null : task.id)}
              >
                <Fill span={span} range={range} level={done ? 100 : task.done_ratio} />
              </button>
            ) : (
              elsewhere(span)
            )}
            {[...daily].map(([date, hours]) => (
              <i
                key={date}
                className="gantt-log"
                style={{ left: `${percent(dayOf(date) + 0.5)}%` }}
                title={`${dateText(date)}: ${m.number(hours)}h`}
              />
            ))}
          </div>
        </div>
        {open && (
          <div className="gantt-details">
            <dl>
              <dt>{m.startDate}</dt>
              <dd>{dateText(task.start_date)}</dd>
              <dt>{m.dueDate}</dt>
              <dd>{dateText(task.due_date)}</dd>
              <dt>{m.assignee}</dt>
              <dd>{task.assigned_to?.name ?? '—'}</dd>
              <dt>{m.project}</dt>
              <dd>{task.project.name}</dd>
            </dl>
            <span className="tasklist-actions">
              {(
                [
                  ['status', 'Status'],
                  ['progress', 'Progress'],
                  ['edit', m.edit],
                ] as const
              ).map(([mode, text]) => (
                <button
                  key={mode}
                  type="button"
                  className="issue-tag gray"
                  aria-label={mode === 'edit' ? m.editIssue(task.id) : `${text} #${task.id}`}
                  onClick={() => setEditing({ id: task.id, mode })}
                >
                  {text}
                </button>
              ))}
              <button
                type="button"
                className="issue-tag log-time"
                aria-label={m.logTimeIssue(task.id)}
                onClick={() => setLogging(task)}
              >
                + Log time
              </button>
            </span>
            {logsShown && !timeLogs.loading && !timeLogs.error && (
              <p>
                {logs.length
                  ? `${m.logsOnScreen(logs.reduce((sum, { hours }) => sum + hours, 0))} ${logs
                      .map(
                        ({ spent_on, hours, user }) =>
                          `${dateText(spent_on).slice(0, 5)} ${user.name} ${m.number(hours)}h`,
                      )
                      .join(' · ')}`
                  : m.noLogsOnScreen}
              </p>
            )}
          </div>
        )}
      </li>
    );
  };

  const section = (key: string, name: string, items: Task[], dated: boolean) => {
    const open = !folded.has(key);
    const sum = summarize(items, today);
    return (
      <section key={key} className="gantt-group" aria-label={name}>
        <div className="gantt-row">
          <div className="gantt-name">
            <button
              type="button"
              className="gantt-fold"
              aria-expanded={open}
              onClick={() => toggle(key)}
            >
              <span className={`tree-arrow ${open ? 'open' : ''}`} aria-hidden="true" />
              <span>{name}</span>
              <small>{items.length}</small>
            </button>
            {dated && (
              <span className={`gantt-meta ${behind(sum) ? 'behind' : ''}`}>
                <strong title={m.progressHint}>{progressText(sum)}</strong>
                {sum.late > 0 && <em>{m.lateCount(sum.late)}</em>}
              </span>
            )}
          </div>
          <div className="gantt-lane">
            {dated && sum.span && onScreen(sum.span) && (
              <span className="gantt-bar whole" style={place(sum.span)}>
                <Fill span={sum.span} range={range} level={sum.progress} />
              </span>
            )}
            {dated && sum.span && !onScreen(sum.span) && elsewhere(sum.span)}
          </div>
        </div>
        {open && <ul>{items.map(row)}</ul>}
      </section>
    );
  };

  const more = !!list && unread(list.next);
  const chips: [Show, string, number][] = [
    ['all', m.allIssues, tasks.length],
    ['late', m.overdue, total.late],
    ['soon', m.dueSoon(SOON), tasks.filter(soon).length],
    ['done', m.finished, total.done],
    ['undated', m.noDates, tasks.filter(matches.undated).length],
  ];

  return (
    <main className="calendar-page gantt-page">
      <div className="calendar-title">
        <div>
          <span className="eyebrow">{m.ganttEyebrow}</span>
          <h1>{m.gantt}</h1>
          <p className="muted">{m.ganttText}</p>
        </div>
        <button
          type="button"
          className="button secondary"
          disabled={loading || !applied}
          onClick={() => {
            timeLogs.reload();
            if (applied) void load(applied);
          }}
        >
          {m.reload}
        </button>
      </div>
      {options && query && (
        <>
          {!!options.projects.length && (
            <label className="gantt-project">
              {m.project}
              <select value={project} onChange={(event) => chooseProject(event.target.value)}>
                <option value="">{m.myOpenIssues}</option>
                {options.projects.map(({ value, label }) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
              <small>{project ? m.wholeProjectHint : m.myOpenIssuesHint}</small>
            </label>
          )}
          <TaskFilters
            options={options}
            query={query}
            applied={applied}
            busy={loading}
            loading={loading && !list}
            readChoices={transport.filterOptions}
            failed={failed}
            onQuery={setQuery}
            onApply={(next) => {
              // The filters below may no longer be the whole project.
              setProject('');
              void load(next);
            }}
            onReset={() => reset(options)}
          />
        </>
      )}
      {error && (
        <div className="alert" role="alert">
          {serverText(error)}{' '}
          <button
            type="button"
            className="text-button"
            onClick={() => {
              if (!options || !applied) setRevision((value) => value + 1);
              else void load(applied, list?.next);
            }}
          >
            {m.retry}
          </button>
        </div>
      )}
      {notice && (
        <p className="calendar-notice" role="status">
          {notice.text(m)}
        </p>
      )}
      {!!list && !!tasks.length && (
        <>
          <div className="gantt-overview">
            <div className={`gantt-total ${behind(total) ? 'behind' : ''}`} title={m.progressHint}>
              <span>{m.averageProgress}</span>
              <strong>{progressText(total)}</strong>
              <span className="gantt-meter" aria-hidden="true">
                <span style={{ width: `${total.progress}%` }} />
                {total.planned !== null && <i style={{ left: `${total.planned}%` }} />}
              </span>
            </div>
            <div className="gantt-chips" role="group" aria-label={m.showIssues}>
              {chips.map(([key, name, count]) => (
                <button
                  key={key}
                  type="button"
                  data-show={key}
                  aria-pressed={show === key}
                  onClick={() => setShow(key)}
                >
                  <strong>{m.number(count)}</strong> {name}
                </button>
              ))}
            </div>
          </div>
          <div className="gantt-tools">
            <div className="month-controls">
              <button
                type="button"
                className="button secondary"
                aria-label={m.earlier}
                onClick={() => setDay(step(scale, day, -1))}
              >
                ‹
              </button>
              <button
                type="button"
                className="button secondary"
                aria-label={m.later}
                onClick={() => setDay(step(scale, day, 1))}
              >
                ›
              </button>
              <button type="button" className="text-button" onClick={() => setDay(now)}>
                {m.today}
              </button>
              <strong className="gantt-range">
                {dateText(dateOf(range.from))} – {dateText(dateOf(range.to - 1))}
              </strong>
            </div>
            <div className="calendar-scope" role="group" aria-label={m.timeScale}>
              {SCALES.map((value) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={scale === value}
                  onClick={() => setScale(value)}
                >
                  {m.timeScales[value]}
                </button>
              ))}
            </div>
            <select
              aria-label={m.groupBy}
              value={groupBy}
              onChange={(event) => setGroupBy(event.target.value as typeof groupBy)}
            >
              <option value="project">{m.byProject}</option>
              <option value="person">{m.byPerson}</option>
            </select>
            <label className="gantt-check">
              <input
                type="checkbox"
                checked={logsShown}
                disabled={scale === 'year'}
                onChange={(event) => setWithLogs(event.target.checked)}
              />
              {m.showLogs}
            </label>
          </div>
        </>
      )}
      <p className="gantt-status" role="status">
        {loading ? (
          <>
            <span className="spinner" />{' '}
            {list ? m.loadedIssues(tasks.length, list.total) : m.loadingTasks}
          </>
        ) : timeLogs.loading ? (
          <>
            <span className="spinner" /> {m.loadingLogs}
          </>
        ) : null}
      </p>
      {timeLogs.error && (
        <div className="alert" role="alert">
          {m.logsFailed} {serverText(timeLogs.error)}{' '}
          <button type="button" className="text-button" onClick={timeLogs.reload}>
            {m.retry}
          </button>
        </div>
      )}
      {more && !loading && !error && (
        <p className="calendar-notice">
          {m.partOfIssues(tasks.length, list.total)}{' '}
          <button
            type="button"
            className="text-button"
            onClick={() => applied && void load(applied, list.next)}
          >
            {m.loadRest}
          </button>
        </p>
      )}
      {list && !visible.length && !loading && (
        <p className="calendar-notice" role="status">
          {m.noTasks}
        </p>
      )}
      {!!visible.length && (
        <div className="gantt" role="region" aria-label={m.ganttRegion}>
          <div className={`gantt-row gantt-head ${scale}`} aria-hidden="true">
            <div className="gantt-name">Issue</div>
            <div className="gantt-lane">
              {lines
                // Days are too narrow for a label each: only Mondays have one.
                .filter((_, index) => scale !== 'weeks' || index % 7 === 0)
                .map(({ day: at, date }) => (
                  <span key={at} style={{ left: `${percent(at)}%` }}>
                    {scale === 'year'
                      ? m.shortMonth(Number(date.slice(5, 7)), date.slice(0, 4))
                      : `${date.slice(8)}/${date.slice(5, 7)}`}
                  </span>
                ))}
            </div>
          </div>
          <div className="gantt-body">
            <div className="gantt-lines" aria-hidden="true">
              {scale === 'weeks' &&
                lines
                  .filter(({ day: at }) => (at + 3) % 7 >= 5)
                  .map(({ day: at }) => <b key={at} style={place({ from: at, to: at + 1 })} />)}
              {lines.map(({ day: at }) => (
                <span key={at} style={{ left: `${percent(at)}%` }} />
              ))}
              {now >= range.from && now < range.to && (
                <span className="now" style={{ left: `${percent(now + 0.5)}%` }} />
              )}
            </div>
            {[...groups].map(([key, group]) => section(key, group.name, group.tasks, true))}
            {!!undated.length && section('undated', m.noDates, undated, false)}
          </div>
        </div>
      )}
      {!!visible.length && (
        <p className="gantt-legend">
          <span className="legend-progress" /> {m.legendProgress}
          <span className="legend-late" /> {m.overdue}
          <span className="legend-now" /> {m.today}
          {logsShown && (
            <>
              <span className="legend-log" /> {m.legendLog}
            </>
          )}
        </p>
      )}
      {editing && (
        <IssueEditor
          {...editing}
          onExpired={onExpired}
          onClose={() => setEditing(null)}
          onSaved={(result) => {
            const { issue } = result;
            if (issue)
              setList(
                (prev) =>
                  prev && { ...prev, tasks: prev.tasks.map((task) => updateTask(task, issue)) },
              );
            const { id } = editing;
            setNotice({
              text: (m) =>
                result.refreshRequired ? m.issueSavedUnverified(id) : m.issueUpdated(id),
            });
            setEditing(null);
          }}
        />
      )}
      {logging && (
        <TimeLogDialog
          id={logging.id}
          subject={logging.subject}
          initialDate={today}
          loggedOn={() => null}
          onExpired={onExpired}
          onClose={() => setLogging(null)}
          onReload={() => {
            setLogging(null);
            timeLogs.reload();
          }}
          onSaved={(_, date, hours) => {
            const { id } = logging;
            setNotice({ text: (m) => m.timeLogged(hours, id, dateText(date)) });
            setLogging(null);
            timeLogs.reload();
          }}
        />
      )}
    </main>
  );
}

/** The done part of a bar, right even when the bar starts before the first day shown. */
function Fill({ span, range, level }: { span: Range; range: Range; level: number }) {
  const from = Math.max(span.from, range.from);
  const to = Math.min(span.to, range.to);
  const end = span.from + ((span.to - span.from) * level) / 100;
  const width = Math.min(100, Math.max(0, ((end - from) * 100) / (to - from)));
  return <span className="gantt-fill" style={{ width: `${width}%` }} />;
}
