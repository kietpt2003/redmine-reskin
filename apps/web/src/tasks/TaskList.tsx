import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
} from 'react';
import type {
  ApiError,
  FieldOption,
  Issue,
  ReportCondition,
  Task,
  TaskOptions,
  TaskQuery,
} from '../../../../packages/contracts/src';
import { IssueEditor, type EditMode } from '../calendar/IssueEditor';
import { TimeLogDialog } from '../calendar/TimeLogDialog';
import { useI18n, type Notice } from '../i18n';
import { Icon } from '../Icon';
import { tone } from '../issueTone';
import { IssueLink, ProjectLink } from '../RedmineLink';
import { isList } from '../report/filters';
import { asApiError, tasks as transport } from '../transport';
import {
  defaultQuery,
  grouped,
  operatorsFor,
  PAGE,
  RELATIONS,
  toCondition,
  type Relation,
} from './filters';
import { FilterRow } from './FilterRow';
import '../calendar/calendar.css';
import '../report/report.css';
import './tasks.css';

const SORTS = ['updated_on:desc', 'updated_on:asc', 'created_on:desc', 'created_on:asc'];
const isoDate = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const dateText = (date: string | null) => (date ? date.split('-').reverse().join('/') : '—');

export function TaskList({ onExpired }: { onExpired(error: ApiError): void }) {
  const { m, serverText } = useI18n();
  const [options, setOptions] = useState<TaskOptions | null>(null);
  // What the form shows; `applied` is what the list was loaded with.
  const [query, setQuery] = useState<TaskQuery | null>(null);
  const [applied, setApplied] = useState<TaskQuery | null>(null);
  // Choices Redmine sends only on request; null when they could not be loaded.
  const [choices, setChoices] = useState<Record<string, FieldOption[] | null>>({});
  const [list, setList] = useState<{
    tasks: Task[];
    total: number;
    next: TaskQuery['offsets'];
  } | null>(null);
  const [loading, setLoading] = useState<'list' | 'more' | null>('list');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState<Notice | null>(null);
  const [revision, setRevision] = useState(0);
  const [editing, setEditing] = useState<{ id: number; mode: EditMode } | null>(null);
  const [logging, setLogging] = useState<Task | null>(null);
  // Only the newest list is shown, and nothing after the tab is closed.
  const latest = useRef(0);
  const requested = useRef(new Set<string>());

  const failed = useCallback(
    (failure: unknown) => {
      const problem = asApiError(failure);
      if (problem.code === 'SESSION_EXPIRED') onExpired(problem);
      return problem.message;
    },
    [onExpired],
  );

  const load = useCallback(
    async (wanted: TaskQuery) => {
      const id = ++latest.current;
      const more = wanted.offsets.length > 0;
      setLoading(more ? 'more' : 'list');
      setError('');
      setNotice(null);
      if (!more) {
        setApplied(wanted);
        setList(null);
      }
      try {
        const page = await transport.list(wanted);
        if (latest.current !== id) return;
        const { next } = page;
        setList((prev) => {
          if (!more || !prev) return { tasks: page.tasks, total: page.total ?? 0, next };
          // A task updated meanwhile moves down a page and would show twice.
          const shown = new Set(prev.tasks.map((task) => task.id));
          const added = page.tasks.filter((task) => !shown.has(task.id));
          return { ...prev, tasks: [...prev.tasks, ...added], next };
        });
      } catch (failure: unknown) {
        if (latest.current === id) setError(failed(failure));
      } finally {
        if (latest.current === id) setLoading(null);
      }
    },
    [failed],
  );

  const reset = useCallback(
    (from: TaskOptions) => {
      const next = defaultQuery(from.filters);
      setQuery(next);
      void load(next);
    },
    [load],
  );

  useEffect(() => {
    const id = ++latest.current;
    setLoading('list');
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
        setLoading(null);
      });
    return () => {
      latest.current++;
    };
  }, [revision, reset, failed]);

  const configOf = (key: string) => options?.filters.find((filter) => filter.key === key);

  useEffect(() => {
    for (const { key } of query?.filters ?? []) {
      const config = options?.filters.find((filter) => filter.key === key);
      // A failed load is only repeated by its own button.
      if (!config?.remote || !isList(config.kind) || choices[key] !== undefined) continue;
      if (requested.current.has(key)) continue;
      requested.current.add(key);
      transport
        .filterOptions(key)
        .then((result) => setChoices((prev) => ({ ...prev, [key]: result })))
        .catch((failure: unknown) => {
          requested.current.delete(key);
          setChoices((prev) => ({ ...prev, [key]: null }));
          failed(failure);
        });
    }
  }, [query, options, choices, failed]);

  const conditions = (filters: ReportCondition[]) =>
    filters.map((filter) => toCondition(configOf(filter.key)!.kind, filter));
  const changed =
    !!query &&
    !!applied &&
    JSON.stringify([query.related, conditions(query.filters)]) !==
      JSON.stringify([applied.related, applied.filters]);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (query && !loading) void load({ ...query, filters: conditions(query.filters) });
  }

  /** Takes effect at once, without the filters that are still being filled in. */
  function toggleRelation(key: Relation) {
    if (!query || !applied) return;
    const on = !query.related.includes(key);
    const related = RELATIONS.filter((item) => (item === key ? on : query.related.includes(item)));
    // Redmine takes each filter once.
    const without = (filters: ReportCondition[]) =>
      filters.filter((filter) => !related.some((item) => item === filter.key));
    setQuery({ ...query, related, filters: without(query.filters) });
    void load({ ...applied, related, filters: without(applied.filters) });
  }

  function toggleFilter(key: string) {
    const config = configOf(key);
    if (!query || !options || !config) return;
    if (query.filters.some((filter) => filter.key === key))
      return setQuery({ ...query, filters: query.filters.filter((filter) => filter.key !== key) });
    const [operator] = operatorsFor(options, config.kind, m.operators);
    setQuery({
      ...query,
      related: query.related.filter((item) => item !== key),
      filters: [...query.filters, { key, operator: operator.value, values: [] }],
    });
  }

  const merge = (issue: Issue) =>
    setList(
      (prev) =>
        prev && {
          ...prev,
          tasks: prev.tasks.map((task) =>
            task.id === issue.id
              ? {
                  ...task,
                  subject: issue.subject,
                  project: issue.project,
                  tracker: issue.tracker,
                  status: issue.status,
                  priority: issue.priority,
                  assigned_to: issue.assigned_to,
                  done_ratio: issue.done_ratio,
                  start_date: issue.start_date,
                  due_date: issue.due_date,
                }
              : task,
          ),
        },
    );

  const today = isoDate(new Date());
  const hasMore = !!list && list.next.some((offset) => offset !== null);

  const end = useRef<HTMLDivElement>(null);
  const loadMore = useCallback(() => {
    if (applied && list) void load({ ...applied, offsets: list.next });
  }, [applied, list, load]);
  // Reads the next page well before the end of the list, as Redmine can take seconds to answer.
  // A failed one waits for its button, so an unreachable Redmine is not asked again and again.
  const waiting = hasMore && !loading && !error;
  useEffect(() => {
    if (!waiting || !end.current) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) loadMore();
      },
      { rootMargin: '3000px' },
    );
    observer.observe(end.current);
    return () => observer.disconnect();
  }, [waiting, loadMore]);

  const row = (task: Task) => {
    const late =
      !!task.due_date &&
      task.due_date < today &&
      !['closed', 'done', 'resolved', 'rejected'].includes(task.status.name.toLowerCase());
    return (
      <tr key={task.id} data-task={task.id}>
        <th scope="row">
          <IssueLink id={task.id} className="tasklist-subject">
            #{task.id} · {task.subject}
          </IssueLink>
          <span className="tasklist-meta">
            <span className={`issue-tag ${tone(task.tracker.name)}`}>{task.tracker.name}</span>
            <ProjectLink id={task.project.id}>{task.project.name}</ProjectLink>
          </span>
        </th>
        <td>
          <button
            type="button"
            className={`issue-tag ${tone(task.status.name)}`}
            aria-label={`Status #${task.id}: ${task.status.name}`}
            onClick={() => setEditing({ id: task.id, mode: 'status' })}
          >
            {task.status.name}
          </button>
        </td>
        <td>
          <button
            type="button"
            className="tasklist-progress"
            aria-label={`Progress #${task.id}: ${task.done_ratio}%`}
            style={{ '--level': `${task.done_ratio}%` } as CSSProperties}
            onClick={() => setEditing({ id: task.id, mode: 'progress' })}
          >
            <span>{task.done_ratio}%</span>
          </button>
        </td>
        <td>{task.priority?.name ?? '—'}</td>
        <td className="tasklist-person">{task.assigned_to?.name ?? '—'}</td>
        <td className={late ? 'tasklist-late' : undefined}>
          {dateText(task.due_date)}
          {late && <small>{m.overdue}</small>}
        </td>
        <td>{dateText(isoDate(new Date(task.updated_on)))}</td>
        <td>
          <span className="tasklist-actions">
            <button
              type="button"
              className="issue-tag log-time"
              aria-label={m.logTimeIssue(task.id)}
              onClick={() => setLogging(task)}
            >
              + Log time
            </button>
            <button
              type="button"
              className="issue-tag gray"
              aria-label={m.editIssue(task.id)}
              onClick={() => setEditing({ id: task.id, mode: 'edit' })}
            >
              {m.edit}
            </button>
          </span>
        </td>
      </tr>
    );
  };

  return (
    <main className="calendar-page report-page tasks-page">
      <div className="calendar-title">
        <div>
          <span className="eyebrow">{m.tasksEyebrow}</span>
          <h1>{m.tasks}</h1>
          <p className="muted">{m.tasksText}</p>
        </div>
        <button
          type="button"
          className="button secondary"
          disabled={!!loading || !applied}
          onClick={() => applied && void load(applied)}
        >
          {m.reload}
        </button>
      </div>
      {options && query && (
        <form className="report-form" onSubmit={submit}>
          <fieldset className="tasklist-relations">
            <legend>{m.relatedToMe}</legend>
            {RELATIONS.map((key) => (
              <label key={key}>
                <input
                  type="checkbox"
                  checked={query.related.includes(key)}
                  onChange={() => toggleRelation(key)}
                />
                {m.relations[key]}
              </label>
            ))}
            <small>{query.related.length ? m.relatedHint : m.allTasksHint}</small>
          </fieldset>
          <details className="tasklist-filter-panel">
            <summary>{m.allFilters(options.filters.length)}</summary>
            {grouped(options.filters).map(([group, filters]) => {
              const name = group || m.mainFilters;
              const used = filters.filter(({ key }) =>
                query.filters.some((filter) => filter.key === key),
              ).length;
              return (
                <details key={group}>
                  <summary>
                    {name} ({filters.length}){used > 0 && <small>{m.filtersUsed(used)}</small>}
                  </summary>
                  <div role="group" aria-label={name}>
                    {filters.map(({ key, label }) => (
                      <label key={key}>
                        <input
                          type="checkbox"
                          checked={query.filters.some((filter) => filter.key === key)}
                          onChange={() => toggleFilter(key)}
                        />
                        {label}
                      </label>
                    ))}
                  </div>
                </details>
              );
            })}
          </details>
          <ul className="report-filters" aria-label={m.activeFilters}>
            {query.filters.map((filter) => {
              const config = configOf(filter.key);
              return (
                config && (
                  <FilterRow
                    key={filter.key}
                    filter={filter}
                    config={config}
                    options={options}
                    choices={config.remote ? choices[filter.key] : config.options}
                    onChange={(next) =>
                      setQuery({
                        ...query,
                        filters: query.filters.map((item) => (item.key === next.key ? next : item)),
                      })
                    }
                    onRemove={() => toggleFilter(filter.key)}
                    onRetry={() => setChoices(({ [filter.key]: _, ...rest }) => rest)}
                  />
                )
              );
            })}
          </ul>
          <div className="report-actions">
            <select
              aria-label={m.sortBy}
              value={query.sort}
              onChange={(event) => {
                const sort = event.target.value;
                setQuery({ ...query, sort });
                if (applied) void load({ ...applied, sort });
              }}
            >
              {SORTS.map((sort) => (
                <option key={sort} value={sort}>
                  {m.taskSorts[sort]}
                </option>
              ))}
            </select>
            {changed && (
              <span className="tasklist-changed" role="status">
                {m.filtersChanged}
              </span>
            )}
            <button
              type="button"
              className="button secondary"
              disabled={!!loading}
              onClick={() => reset(options)}
            >
              {m.resetReport}
            </button>
            <button type="submit" className="button calendar-primary" disabled={!!loading}>
              {loading === 'list' ? <span className="spinner" /> : <Icon name="check" />}
              {m.applyFilters}
            </button>
          </div>
        </form>
      )}
      {error && !hasMore && (
        <div className="alert" role="alert">
          {serverText(error)}{' '}
          {!options && (
            <button type="button" className="text-button" onClick={() => setRevision((v) => v + 1)}>
              {m.retry}
            </button>
          )}
        </div>
      )}
      {notice && (
        <p className="calendar-notice" role="status">
          {notice.text(m)}
        </p>
      )}
      {list && (
        <p className="tasklist-count" role="status">
          {m.taskTotal(list.tasks.length, list.total)}
        </p>
      )}
      <section className="report-result" aria-label={m.taskTable} aria-busy={!!loading}>
        {loading === 'list' ? (
          <p className="report-empty" role="status">
            <span className="spinner" /> {m.loadingTasks}
          </p>
        ) : list?.tasks.length ? (
          <table>
            <thead>
              <tr>
                {[
                  'Issue',
                  'Status',
                  'Progress',
                  m.priority,
                  m.assignee,
                  m.dueDate,
                  m.updated,
                  m.actions,
                ].map((name) => (
                  <th key={name} scope="col">
                    {name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>{list.tasks.map(row)}</tbody>
          </table>
        ) : (
          list && (
            <p className="report-empty" role="status">
              {m.noTasks}
            </p>
          )
        )}
      </section>
      {hasMore && (
        <div className="tasklist-more" ref={end}>
          {error ? (
            <div className="alert" role="alert">
              {serverText(error)}{' '}
              <button type="button" className="text-button" onClick={loadMore}>
                {m.retry}
              </button>
            </div>
          ) : (
            // Room for the coming tasks, so scrolling never stops while they are loading.
            <div
              className="tasklist-coming"
              style={
                {
                  '--rows': Math.max(1, Math.min(PAGE, list.total - list.tasks.length)),
                } as CSSProperties
              }
            >
              <p role="status">
                <span className="spinner" /> {m.loadingMore}
              </p>
            </div>
          )}
        </div>
      )}
      {editing && (
        <IssueEditor
          {...editing}
          onExpired={onExpired}
          onClose={() => setEditing(null)}
          onSaved={(result) => {
            if (result.issue) merge(result.issue);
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
            if (applied) void load(applied);
          }}
          onSaved={(_, date, hours) => {
            const { id } = logging;
            setNotice({ text: (m) => m.timeLogged(hours, id, dateText(date)) });
            setLogging(null);
          }}
        />
      )}
    </main>
  );
}
