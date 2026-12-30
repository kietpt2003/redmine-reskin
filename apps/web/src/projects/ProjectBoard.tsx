import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import type { ApiError, ProjectTaskQuery, Task } from '../../../../packages/contracts/src';
import { IssueEditor, type EditMode } from '../calendar/IssueEditor';
import { TimeLogDialog } from '../calendar/TimeLogDialog';
import { useI18n, type Notice } from '../i18n';
import { Icon } from '../Icon';
import { tone } from '../issueTone';
import { IssueLink, ProjectLink } from '../RedmineLink';
import { dateText, finished, isoDate, updateTask } from '../tasks/filters';
import { asApiError, projects as transport } from '../transport';
import {
  findProjects,
  memoryOf,
  projectRows,
  queryOf,
  SETTLE,
  type ProjectList,
  type TaskList,
  type View,
} from './board';
import { readFavorites, toggleFavorite } from './favorites';
import { MonthSlider } from './MonthSlider';
import { SubtaskDialog } from './SubtaskDialog';
import '../tasks/tasks.css';
import './projects.css';
import './board.css';

/**
 * Projects without the full scan of the Projects tab: opening it reads the project names, and
 * every choice reads one page of one project. Nothing is loaded ahead or retried by itself.
 */
export function ProjectBoard({
  userId,
  onExpired,
}: {
  userId: number;
  onExpired(error: ApiError): void;
}) {
  const { m, serverText } = useI18n();
  const memory = useMemo(() => memoryOf(userId), [userId]);
  const [favorites, setFavorites] = useState(() => readFavorites(userId));
  const [favoriteError, setFavoriteError] = useState(false);
  const [projects, setProjects] = useState<ProjectList | null>(() => memory.freshProjects());
  const [projectsError, setProjectsError] = useState('');
  const [projectsRevision, setProjectsRevision] = useState(0);
  const [projectQuery, setProjectQuery] = useState('');
  const [open, setOpen] = useState<Set<number>>(new Set());

  const [view, setView] = useState<View>(memory.view);
  const [typed, setTyped] = useState(view.search);
  const [list, setList] = useState<TaskList | null>(null);
  const [loading, setLoading] = useState<'list' | 'more' | null>(null);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [editing, setEditing] = useState<{ id: number; mode: EditMode } | null>(null);
  const [logging, setLogging] = useState<Task | null>(null);
  const [addingTo, setAddingTo] = useState<Task | null>(null);
  const request = useRef<AbortController | null>(null);

  const failed = useCallback(
    (failure: unknown) => {
      const problem = asApiError(failure);
      if (problem.code === 'SESSION_EXPIRED') onExpired(problem);
      return problem.message;
    },
    [onExpired],
  );

  useEffect(() => {
    if (memory.freshProjects()) return;
    const current = new AbortController();
    setProjectsError('');
    const start = async () => {
      try {
        const items = await transport.list(current.signal);
        if (current.signal.aborted) return;
        memory.projects = { items, at: Date.now() };
        setProjects(memory.projects);
      } catch (failure: unknown) {
        if (!current.signal.aborted) setProjectsError(failed(failure));
      }
    };
    // React's development double mount would otherwise read the list twice.
    const timer = setTimeout(() => void start());
    return () => {
      clearTimeout(timer);
      current.abort();
    };
  }, [memory, projectsRevision, failed]);

  const query = queryOf(view);
  const key = query && JSON.stringify(query);

  const read = useCallback(
    async (wanted: ProjectTaskQuery, from: TaskList | null, listKey: string) => {
      const current = new AbortController();
      request.current = current;
      setLoading(from ? 'more' : 'list');
      setError('');
      try {
        const page = await transport.tasks(wanted, current.signal);
        if (current.signal.aborted) return;
        // An issue saved while more were loading is already in the kept list.
        const before = from && (memory.lists.get(listKey) ?? from);
        // A task updated meanwhile moves down a page and would show twice.
        const shown = new Set(before?.tasks.map((task) => task.id));
        const next: TaskList = {
          tasks: [...(before?.tasks ?? []), ...page.tasks.filter((task) => !shown.has(task.id))],
          total: page.total ?? 0,
          next: page.next[0] ?? null,
          at: from?.at ?? Date.now(),
        };
        memory.lists.set(listKey, next);
        setList(next);
      } catch (failure: unknown) {
        if (!current.signal.aborted) setError(failed(failure));
      } finally {
        if (!current.signal.aborted) setLoading(null);
      }
    },
    [memory, failed],
  );

  useEffect(() => {
    if (!key) return;
    const known = memory.freshList(key);
    setList(known);
    setError('');
    setLoading(known ? null : 'list');
    const timer = known
      ? undefined
      : setTimeout(() => void read(JSON.parse(key) as ProjectTaskQuery, null, key), SETTLE);
    return () => {
      clearTimeout(timer);
      request.current?.abort();
    };
  }, [memory, key, revision, read]);

  function change(patch: Partial<View>) {
    const next = { ...view, ...patch };
    memory.view = next;
    setView(next);
    setNotice(null);
  }
  function reload() {
    // Any list may hold the changed issue; the others are read again only when opened.
    memory.lists.clear();
    setRevision((value) => value + 1);
  }
  function loadMore() {
    if (!query || !key || !list || list.next === null || loading) return;
    void read({ ...query, offset: list.next }, list, key);
  }
  function changeFavorite(id: number) {
    try {
      setFavorites(toggleFavorite(userId, id));
      setFavoriteError(false);
    } catch {
      setFavoriteError(true);
    }
  }

  const items = projects?.items ?? [];
  const names = useMemo(
    () => new Map(projects?.items.map((item) => [item.id, item.name])),
    [projects],
  );
  const selected = view.project;
  const today = isoDate(new Date());

  const projectRow = (id: number, name: string, depth = 0, toggle?: ReactNode) => {
    const favorite = favorites.includes(id);
    return (
      <li
        key={id}
        className={`board-project ${id === selected ? 'selected' : ''}`}
        style={{ '--depth': depth } as CSSProperties}
      >
        {toggle}
        <button
          type="button"
          className="board-project-name"
          aria-current={id === selected || undefined}
          title={name}
          onClick={() => change({ project: id })}
        >
          {name}
        </button>
        <button
          type="button"
          className={`favorite ${favorite ? 'on' : ''}`}
          aria-pressed={favorite}
          aria-label={m.favoriteProject(name)}
          title={favorite ? m.removeFavorite : m.addFavorite}
          onClick={() => changeFavorite(id)}
        >
          {favorite ? '★' : '☆'}
        </button>
      </li>
    );
  };

  const starred = items.filter((item) => favorites.includes(item.id));
  const found = projectQuery.trim() ? findProjects(items, projectQuery) : null;

  const taskRow = (task: Task) => {
    const late = !!task.due_date && task.due_date < today && !finished(task);
    return (
      <li key={task.id} className="board-task" data-task={task.id}>
        <div className="board-task-top">
          <IssueLink id={task.id} className="board-subject">
            <span>#{task.id}</span> {task.subject}
          </IssueLink>
          <button
            type="button"
            className={`issue-tag ${tone(task.status.name)}`}
            aria-label={`Status #${task.id}: ${task.status.name}`}
            onClick={() => setEditing({ id: task.id, mode: 'status' })}
          >
            {task.status.name}
          </button>
        </div>
        <div className="board-task-bottom">
          <span className={`issue-tag ${tone(task.tracker.name)}`}>{task.tracker.name}</span>
          <span title={m.assignee}>{task.assigned_to?.name ?? m.unassigned}</span>
          {task.priority && <span title={m.priority}>{task.priority.name}</span>}
          {task.due_date && (
            <span className={late ? 'board-late' : undefined}>
              {m.dueDate}: {dateText(task.due_date)}
              {late && ` · ${m.overdue}`}
            </span>
          )}
          <span>
            {m.updated}: {dateText(isoDate(new Date(task.updated_on)))}
          </span>
          <span className="board-actions">
            <button
              type="button"
              className="tasklist-progress"
              aria-label={`Progress #${task.id}: ${task.done_ratio}%`}
              style={{ '--level': `${task.done_ratio}%` } as CSSProperties}
              onClick={() => setEditing({ id: task.id, mode: 'progress' })}
            >
              <span>{task.done_ratio}%</span>
            </button>
            <button
              type="button"
              className="issue-tag gray"
              aria-label={m.addSubtask(task.id)}
              onClick={() => setAddingTo(task)}
            >
              + Subtask
            </button>
            <button
              type="button"
              className="issue-tag gray"
              aria-label={m.editIssue(task.id)}
              onClick={() => setEditing({ id: task.id, mode: 'edit' })}
            >
              {m.edit}
            </button>
            <button
              type="button"
              className="issue-tag log-time"
              aria-label={m.logTimeIssue(task.id)}
              onClick={() => setLogging(task)}
            >
              + Log time
            </button>
          </span>
        </div>
      </li>
    );
  };

  return (
    <main className="calendar-page explorer-page board-page">
      <div className="calendar-title">
        <div>
          <span className="eyebrow">{m.projectsEyebrow}</span>
          <h1>{m.board}</h1>
          <p className="muted">{m.boardText}</p>
        </div>
      </div>
      {favoriteError && (
        <div className="alert" role="alert">
          {m.favoriteFailed}
        </div>
      )}
      <div className="board">
        <nav className="board-projects" aria-label={m.boardProjects}>
          <div className="board-find">
            <input
              type="search"
              aria-label={m.findProject}
              placeholder={m.findProjectPlaceholder}
              value={projectQuery}
              onChange={(event) => setProjectQuery(event.target.value)}
            />
            <button
              type="button"
              className="board-refresh"
              aria-label={m.reloadProjects}
              title={m.reloadProjects}
              disabled={!projects && !projectsError}
              onClick={() => {
                memory.projects = null;
                setProjects(null);
                setProjectsRevision((value) => value + 1);
              }}
            >
              <Icon name="refresh" />
            </button>
          </div>
          {projectsError ? (
            <div className="alert" role="alert">
              {serverText(projectsError)}{' '}
              <button
                type="button"
                className="text-button"
                onClick={() => setProjectsRevision((value) => value + 1)}
              >
                {m.retry}
              </button>
            </div>
          ) : !projects ? (
            <p className="board-hint" role="status">
              <span className="spinner" /> {m.loadingProjectList}
            </p>
          ) : found ? (
            found.length ? (
              <ul>{found.map(({ id, name }) => projectRow(id, name))}</ul>
            ) : (
              <p className="board-hint">{m.noMatches}</p>
            )
          ) : (
            <>
              {starred.length > 0 && (
                <>
                  <h2>{m.boardFavorites}</h2>
                  <ul>{starred.map(({ id, name }) => projectRow(id, name))}</ul>
                </>
              )}
              <h2>{m.boardAll(items.length)}</h2>
              <ul>
                {projectRows(items, open).map(({ id, name, depth, children }) =>
                  projectRow(
                    id,
                    name,
                    depth,
                    children ? (
                      <button
                        type="button"
                        className={`tree-toggle ${open.has(id) ? 'open' : ''}`}
                        aria-expanded={open.has(id)}
                        aria-label={`${open.has(id) ? m.collapse : m.expand} ${m.projectNamed(name)}`}
                        onClick={() => {
                          const next = new Set(open);
                          if (!next.delete(id)) next.add(id);
                          setOpen(next);
                        }}
                      />
                    ) : (
                      <span className="tree-toggle leaf" aria-hidden="true" />
                    ),
                  ),
                )}
              </ul>
            </>
          )}
        </nav>
        <section className="board-list" aria-label={m.taskTable} aria-busy={!!loading}>
          {selected === null ? (
            <p className="explorer-empty">{m.pickProject}</p>
          ) : (
            <>
              <div className="board-head">
                <div>
                  <h2>
                    <ProjectLink id={selected}>{names.get(selected) ?? `#${selected}`}</ProjectLink>
                  </h2>
                  <p role="status">
                    {list
                      ? `${m.taskTotal(list.tasks.length, list.total)} · ${m.readAt(m.clock(new Date(list.at)))}`
                      : loading
                        ? m.loadingTasks
                        : m.noData}
                  </p>
                </div>
                <button
                  type="button"
                  className="button secondary"
                  disabled={!!loading}
                  onClick={() => {
                    setNotice(null);
                    reload();
                  }}
                >
                  <Icon name="refresh" />
                  {m.reload}
                </button>
              </div>
              <div className="explorer-filters" role="group" aria-label={m.projectFilters}>
                <label>
                  <input
                    type="checkbox"
                    checked={view.onlyOpen}
                    onChange={(event) => change({ onlyOpen: event.target.checked })}
                  />
                  {m.boardOpen}
                </label>
                <label title={m.onlyMineHint}>
                  <input
                    type="checkbox"
                    checked={view.onlyMine}
                    onChange={(event) => change({ onlyMine: event.target.checked })}
                  />
                  {m.boardMine}
                </label>
                <div className="explorer-filter">
                  <label title={m.recentHint(view.recentMonths)}>
                    <input
                      type="checkbox"
                      checked={view.recentOnly}
                      onChange={(event) => change({ recentOnly: event.target.checked })}
                    />
                    {m.boardRecent}
                  </label>
                  <MonthSlider
                    months={view.recentMonths}
                    disabled={!view.recentOnly}
                    onChange={(recentMonths) => change({ recentMonths })}
                  />
                </div>
              </div>
              <form
                className="board-search"
                onSubmit={(event) => {
                  event.preventDefault();
                  change({ search: typed.trim() });
                }}
              >
                <input
                  type="search"
                  aria-label={m.findIssue}
                  placeholder={m.boardSearchPlaceholder}
                  maxLength={255}
                  value={typed}
                  onChange={(event) => {
                    setTyped(event.target.value);
                    if (!event.target.value && view.search) change({ search: '' });
                  }}
                />
                <button type="submit" className="button secondary">
                  {m.boardSearch}
                </button>
              </form>
              {notice && (
                <p className="calendar-notice" role="status">
                  {notice.text(m)}
                </p>
              )}
              {list?.tasks.length ? (
                <ul className="board-tasks">{list.tasks.map(taskRow)}</ul>
              ) : loading === 'list' ? (
                <p className="explorer-empty">
                  <span className="spinner" />
                </p>
              ) : (
                list && <p className="explorer-empty">{m.noTasks}</p>
              )}
              {error ? (
                <div className="alert" role="alert">
                  {serverText(error)}{' '}
                  <button type="button" className="text-button" onClick={list ? loadMore : reload}>
                    {m.retry}
                  </button>
                </div>
              ) : (
                list &&
                list.next !== null && (
                  <button
                    type="button"
                    className="button secondary board-more"
                    disabled={!!loading}
                    onClick={loadMore}
                  >
                    {loading === 'more' && <span className="spinner" />}
                    {loading === 'more' ? m.loadingMore : m.boardMore}
                  </button>
                )
              )}
            </>
          )}
        </section>
      </div>
      {editing && (
        <IssueEditor
          {...editing}
          onExpired={onExpired}
          onClose={() => setEditing(null)}
          onSaved={(result) => {
            const { id } = editing;
            const { issue } = result;
            // Shown from the saved issue, so no list is read again.
            if (issue && list && key) {
              const next = { ...list, tasks: list.tasks.map((task) => updateTask(task, issue)) };
              memory.lists.clear();
              memory.lists.set(key, next);
              setList(next);
            }
            setNotice({
              text: (m) =>
                result.refreshRequired ? m.issueSavedUnverified(id) : m.issueUpdated(id),
            });
            setEditing(null);
          }}
        />
      )}
      {addingTo && (
        <SubtaskDialog
          parent={addingTo}
          onExpired={onExpired}
          onClose={() => setAddingTo(null)}
          onReload={() => {
            setAddingTo(null);
            reload();
          }}
          onSaved={({ id }) => {
            const parent = addingTo.id;
            setNotice({ text: (m) => m.subtaskCreated(id, parent) });
            setAddingTo(null);
            reload();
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
            reload();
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
