import {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { ApiError, ExplorerData, ExplorerTask } from '../../../../packages/contracts/src';
import { IssueEditor } from '../calendar/IssueEditor';
import { TimeLogDialog } from '../calendar/TimeLogDialog';
import { useI18n, type Notice } from '../i18n';
import { Icon } from '../Icon';
import { tone } from '../issueTone';
import { Assignee } from '../Assignee';
import { IssueLink, ProjectLink } from '../RedmineLink';
import { asApiError, loadExplorer } from '../transport';
import { readFavorites, toggleFavorite } from './favorites';
import { SETTLE } from './board';
import { MonthSlider } from './MonthSlider';
import { SubtaskDialog } from './SubtaskDialog';
import {
  buildTree,
  filterTree,
  treeStats,
  monthsAgo,
  type ProjectNode,
  type TaskNode,
} from './tree';
import './projects.css';

type Scope = {
  onlyMine: boolean;
  recentOnly: boolean;
  recentMonths: number;
  includeInactive: boolean;
  favoritesOnly: boolean;
};
type Loaded = { data: ExplorerData; scope: Scope; at: Date };

// Selections survive switching tabs, for the signed-in account only.
let remembered: { userId: number; scope: Scope } | null = null;

const dateInput = (date: Date) =>
  [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-');

function Highlight({ text, query }: { text: string; query: string }) {
  const term = query.trim().replace(/^#/, '');
  const at = term ? text.toLowerCase().indexOf(term.toLowerCase()) : -1;
  if (at < 0) return text;
  return (
    <>
      {text.slice(0, at)}
      <mark>{text.slice(at, at + term.length)}</mark>
      {text.slice(at + term.length)}
    </>
  );
}

export function ProjectExplorer({
  userId,
  onExpired,
}: {
  userId: number;
  onExpired(error: ApiError): void;
}) {
  const { m, serverText } = useI18n();
  const [favorites, setFavorites] = useState(() => readFavorites(userId));
  const [scope, setScope] = useState<Scope>(() =>
    remembered?.userId === userId
      ? remembered.scope
      : {
          onlyMine: false,
          recentOnly: true,
          recentMonths: 2,
          includeInactive: false,
          favoritesOnly: readFavorites(userId).length > 0,
        },
  );
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [favoriteError, setFavoriteError] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [projectQuery, setProjectQuery] = useState('');
  const [taskQuery, setTaskQuery] = useState('');
  // Nodes are closed until opened; a search opens every match.
  const [open, setOpen] = useState<{ all: boolean; except: Set<string> }>({
    all: false,
    except: new Set(),
  });
  const [editing, setEditing] = useState<number | null>(null);
  const [logging, setLogging] = useState<ExplorerTask | null>(null);
  const [addingTo, setAddingTo] = useState<ExplorerTask | null>(null);
  const request = useRef<AbortController | null>(null);
  const waiting = useRef<ReturnType<typeof setTimeout>>(undefined);

  const load = useCallback(
    async (next: Scope, favoriteIds: number[]) => {
      clearTimeout(waiting.current);
      request.current?.abort();
      const current = new AbortController();
      request.current = current;
      setLoading(true);
      setError('');
      setLoaded(null);
      try {
        const data =
          next.favoritesOnly && !favoriteIds.length
            ? { projects: [], tasks: [] }
            : await loadExplorer(
                {
                  onlyMine: next.onlyMine,
                  includeInactive: next.includeInactive,
                  createdSince: next.recentOnly ? monthsAgo(next.recentMonths) : null,
                  projectIds: next.favoritesOnly ? favoriteIds : null,
                },
                current.signal,
              );
        if (request.current !== current) return;
        setLoaded({ data, scope: next, at: new Date() });
        setOpen((prev) => ({ all: prev.all, except: new Set() }));
      } catch (failure: unknown) {
        if (request.current !== current) return;
        const problem = asApiError(failure);
        setError(problem.message);
        if (problem.code === 'SESSION_EXPIRED') onExpired(problem);
      } finally {
        if (request.current === current) setLoading(false);
      }
    },
    [onExpired],
  );

  const initial = useRef({ scope, favorites });
  useEffect(() => {
    // React's development double mount would otherwise start the scan twice.
    const { scope, favorites } = initial.current;
    waiting.current = setTimeout(() => void load(scope, favorites));
    return () => {
      clearTimeout(waiting.current);
      request.current?.abort();
      request.current = null;
    };
  }, [load]);

  /** Every load scans Redmine, so a moving slider waits until it rests. */
  function changeScope(change: Partial<Scope>, delay = 0) {
    const next = { ...scope, ...change };
    remembered = { userId, scope: next };
    setScope(next);
    setNotice(null);
    const ids = readFavorites(userId);
    setFavorites(ids);
    clearTimeout(waiting.current);
    if (delay) waiting.current = setTimeout(() => void load(next, ids), delay);
    else void load(next, ids);
  }

  function changeFavorite(id: number) {
    try {
      const next = toggleFavorite(userId, id);
      setFavorites(next);
      setFavoriteError(false);
      if (scope.favoritesOnly) void load(scope, next);
    } catch {
      setFavoriteError(true);
    }
  }

  function updateTask(id: number, change: (task: ExplorerTask) => ExplorerTask) {
    setLoaded(
      (prev) =>
        prev && {
          ...prev,
          data: {
            ...prev.data,
            tasks: prev.data.tasks.map((task) => (task.id === id ? change(task) : task)),
          },
        },
    );
  }

  function addSubtask(parentId: number, task: ExplorerTask) {
    // Redmine lists the newest issue first.
    setLoaded(
      (prev) => prev && { ...prev, data: { ...prev.data, tasks: [task, ...prev.data.tasks] } },
    );
    setOpen((prev) => {
      const except = new Set(prev.except);
      if (prev.all) except.delete(`t-${parentId}`);
      else except.add(`t-${parentId}`);
      return { ...prev, except };
    });
  }

  const tree = useMemo(
    () =>
      loaded
        ? buildTree(loaded.data, {
            includeInactive: loaded.scope.includeInactive,
            hideEmpty: loaded.scope.onlyMine,
          })
        : [],
    [loaded],
  );
  // Typing stays responsive while a large tree is filtered.
  const shownProjectQuery = useDeferredValue(projectQuery);
  const shownTaskQuery = useDeferredValue(taskQuery);
  const visible = useMemo(
    () => filterTree(tree, shownProjectQuery, shownTaskQuery),
    [tree, shownProjectQuery, shownTaskQuery],
  );
  const stats = useMemo(() => treeStats(visible), [visible]);
  const favoriteSet = useMemo(() => new Set(favorites), [favorites]);

  function search(kind: 'project' | 'task', value: string) {
    if (kind === 'project') setProjectQuery(value);
    else setTaskQuery(value);
    const other = kind === 'project' ? taskQuery : projectQuery;
    setOpen({ all: !!(value.trim() || other.trim()), except: new Set() });
  }
  const isOpen = (key: string) => open.all !== open.except.has(key);
  const toggle = (key: string) =>
    setOpen((prev) => {
      const except = new Set(prev.except);
      if (!except.delete(key)) except.add(key);
      return { ...prev, except };
    });

  function renderToggle(key: string, label: string, expandable: boolean): ReactNode {
    if (!expandable) return <span className="tree-toggle leaf" aria-hidden="true" />;
    const expanded = isOpen(key);
    return (
      <button
        type="button"
        className={`tree-toggle ${expanded ? 'open' : ''}`}
        aria-expanded={expanded}
        aria-label={`${expanded ? m.collapse : m.expand} ${label}`}
        onClick={() => toggle(key)}
      />
    );
  }

  const renderTasks = (tasks: TaskNode[]): ReactNode => (
    <ul className="task-list">
      {tasks.map((task) => {
        const key = `t-${task.id}`;
        const closed = task.status.name.toLowerCase() === 'closed';
        return (
          <li key={task.id} data-task={task.id}>
            <div className="task-row">
              {renderToggle(key, `issue #${task.id}`, task.subtasks.length > 0)}
              <Assignee person={task.assigned_to} />
              <IssueLink id={task.id} className={`task-id ${closed ? 'closed' : ''}`}>
                #<Highlight text={String(task.id)} query={shownTaskQuery} />
              </IssueLink>
              <span className={`task-subject ${closed ? 'closed' : ''}`} title={task.subject}>
                <Highlight text={task.subject} query={shownTaskQuery} />
              </span>
              <span className="task-meta">
                <span className={`issue-tag ${tone(task.tracker.name)}`}>{task.tracker.name}</span>
                <span className={`issue-tag ${tone(task.status.name)}`}>{task.status.name}</span>
                <span className="task-hours" title={m.hoursLogged}>
                  {(task.spent_hours ?? 0).toFixed(1)}h
                </span>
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
                  onClick={() => setEditing(task.id)}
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
            {task.subtasks.length > 0 && isOpen(key) && renderTasks(task.subtasks)}
          </li>
        );
      })}
    </ul>
  );

  const renderProjects = (nodes: ProjectNode[]): ReactNode => (
    <ul className="project-list">
      {nodes.map((node) => {
        const key = `p-${node.id}`;
        const favorite = favoriteSet.has(node.id);
        const empty = !node.tasks.length && !node.subProjects.length;
        return (
          <li key={node.id} className="project-node" data-project={node.id}>
            <div className="project-row">
              {renderToggle(key, m.projectNamed(node.name), !empty)}
              <button
                type="button"
                className={`favorite ${favorite ? 'on' : ''}`}
                aria-pressed={favorite}
                aria-label={m.favoriteProject(node.name)}
                title={favorite ? m.removeFavorite : m.addFavorite}
                onClick={() => changeFavorite(node.id)}
              >
                {favorite ? '★' : '☆'}
              </button>
              <Icon name="folder" />
              <span className="project-name">
                <ProjectLink id={node.id}>
                  #<Highlight text={String(node.id)} query={shownProjectQuery} />
                </ProjectLink>{' '}
                <Highlight text={node.name} query={shownProjectQuery} />
              </span>
              <span className="task-count">{m.taskCount(stats.byProject.get(node.id) ?? 0)}</span>
            </div>
            {!empty && isOpen(key) && (
              <div className="project-body">
                {node.subProjects.length > 0 && renderProjects(node.subProjects)}
                {node.tasks.length > 0 && renderTasks(node.tasks)}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );

  const filters: { key: Exclude<keyof Scope, 'recentMonths'>; label: string; title: string }[] = [
    { key: 'onlyMine', label: 'Only My Tasks', title: m.onlyMineHint },
    {
      key: 'recentOnly',
      label: `Created: Last ${scope.recentMonths} ${scope.recentMonths === 1 ? 'Month' : 'Months'}`,
      title: m.recentHint(scope.recentMonths),
    },
    {
      key: 'includeInactive',
      label: 'Include Inactive Projects',
      title: m.inactiveHint,
    },
    {
      key: 'favoritesOnly',
      label: '★ Only Favorite Projects',
      title: m.favoritesHint,
    },
  ];

  return (
    <main className="calendar-page explorer-page">
      <div className="calendar-title">
        <div>
          <span className="eyebrow">{m.projectsEyebrow}</span>
          <h1>{m.projects}</h1>
        </div>
        <button
          type="button"
          className="button calendar-primary"
          disabled={loading}
          onClick={() => {
            setNotice(null);
            void load(scope, favorites);
          }}
        >
          {loading ? <span className="spinner" /> : <Icon name="refresh" />}
          {m.sync}
        </button>
      </div>
      <div className="explorer-filters" role="group" aria-label={m.projectFilters}>
        {filters.map(({ key, label, title }) => (
          <div key={key} className="explorer-filter">
            <label title={title}>
              <input
                type="checkbox"
                checked={scope[key]}
                onChange={(event) => changeScope({ [key]: event.target.checked })}
              />
              {label}
            </label>
            {key === 'recentOnly' && (
              <MonthSlider
                months={scope.recentMonths}
                disabled={!scope.recentOnly}
                onChange={(recentMonths) => changeScope({ recentMonths }, SETTLE)}
              />
            )}
          </div>
        ))}
      </div>
      <div className="explorer-search">
        <input
          type="search"
          aria-label={m.findProject}
          placeholder={m.findProjectPlaceholder}
          value={projectQuery}
          onChange={(event) => search('project', event.target.value)}
        />
        <input
          type="search"
          aria-label={m.findIssue}
          placeholder={m.findTaskPlaceholder}
          value={taskQuery}
          onChange={(event) => search('task', event.target.value)}
        />
      </div>
      <div className="explorer-status">
        <span role="status">
          {loading
            ? m.loadingProjects
            : loaded
              ? m.explorerStats(stats.tasks, stats.projects, m.clock(loaded.at))
              : m.noData}
        </span>
        <button
          type="button"
          className="text-button"
          disabled={!visible.length}
          onClick={() => setOpen({ all: false, except: new Set() })}
        >
          {m.collapseAll}
        </button>
      </div>
      {notice && (
        <p className="calendar-notice" role="status">
          {notice.text(m)}
        </p>
      )}
      {favoriteError && (
        <div className="alert" role="alert">
          {m.favoriteFailed}
        </div>
      )}
      {error && (
        <div className="alert" role="alert">
          {serverText(error)}{' '}
          <button type="button" className="text-button" onClick={() => void load(scope, favorites)}>
            {m.retry}
          </button>
        </div>
      )}
      <section className="explorer-tree" aria-label={m.projectTree} aria-busy={loading}>
        {loading ? (
          <div className="explorer-empty">
            <span className="spinner" />
            <p>{m.slowLoad}</p>
          </div>
        ) : visible.length ? (
          renderProjects(visible)
        ) : (
          loaded && (
            <p className="explorer-empty">
              {projectQuery.trim() || taskQuery.trim()
                ? m.noMatches
                : loaded.scope.favoritesOnly
                  ? favorites.length
                    ? m.noFavoriteMatches
                    : m.noFavorites
                  : m.noProjects}
            </p>
          )
        )}
      </section>
      {editing !== null && (
        <IssueEditor
          id={editing}
          mode="edit"
          onExpired={onExpired}
          onClose={() => setEditing(null)}
          onSaved={({ issue }) => {
            if (issue)
              updateTask(issue.id, (task) => ({
                ...task,
                subject: issue.subject,
                status: issue.status,
                tracker: issue.tracker,
                assigned_to: issue.assigned_to,
              }));
            setNotice({
              text: (m) => (issue ? m.issueUpdated(editing) : m.issueSavedSync(editing)),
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
            void load(scope, favorites);
          }}
          onSaved={({ id, task }) => {
            if (task) addSubtask(addingTo.id, task);
            setNotice({
              text: (m) =>
                task ? m.subtaskCreated(id, addingTo.id) : m.subtaskCreatedSync(id, addingTo.id),
            });
            setAddingTo(null);
          }}
        />
      )}
      {logging && (
        <TimeLogDialog
          id={logging.id}
          subject={logging.subject}
          initialDate={dateInput(new Date())}
          loggedOn={() => null}
          onExpired={onExpired}
          onClose={() => setLogging(null)}
          onReload={() => {
            setLogging(null);
            void load(scope, favorites);
          }}
          onSaved={(_, date, hours) => {
            updateTask(logging.id, (task) => ({
              ...task,
              spent_hours: (task.spent_hours ?? 0) + hours,
            }));
            setNotice({
              text: (m) => m.timeLogged(hours, logging.id, date.split('-').reverse().join('/')),
            });
            setLogging(null);
          }}
        />
      )}
    </main>
  );
}
