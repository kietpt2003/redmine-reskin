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
import { Icon } from '../Icon';
import { tone } from '../issueTone';
import { IssueLink, NewSubtaskLink, ProjectLink } from '../RedmineLink';
import { asApiError, loadExplorer } from '../transport';
import { readFavorites, toggleFavorite } from './favorites';
import {
  buildTree,
  filterTree,
  treeStats,
  twoMonthsAgo,
  type ProjectNode,
  type TaskNode,
} from './tree';
import './projects.css';

type Scope = {
  onlyMine: boolean;
  recentOnly: boolean;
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
  const [favorites, setFavorites] = useState(() => readFavorites(userId));
  const [scope, setScope] = useState<Scope>(() =>
    remembered?.userId === userId
      ? remembered.scope
      : {
          onlyMine: false,
          recentOnly: true,
          includeInactive: false,
          favoritesOnly: readFavorites(userId).length > 0,
        },
  );
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [favoriteError, setFavoriteError] = useState('');
  const [notice, setNotice] = useState('');
  const [projectQuery, setProjectQuery] = useState('');
  const [taskQuery, setTaskQuery] = useState('');
  // Nodes are closed until opened; a search opens every match.
  const [open, setOpen] = useState<{ all: boolean; except: Set<string> }>({
    all: false,
    except: new Set(),
  });
  const [editing, setEditing] = useState<number | null>(null);
  const [logging, setLogging] = useState<ExplorerTask | null>(null);
  const request = useRef<AbortController | null>(null);

  const load = useCallback(
    async (next: Scope, favoriteIds: number[]) => {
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
                  createdSince: next.recentOnly ? twoMonthsAgo() : null,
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
    void load(initial.current.scope, initial.current.favorites);
    return () => {
      request.current?.abort();
      request.current = null;
    };
  }, [load]);

  function changeScope(change: Partial<Scope>) {
    const next = { ...scope, ...change };
    remembered = { userId, scope: next };
    setScope(next);
    setNotice('');
    const ids = readFavorites(userId);
    setFavorites(ids);
    void load(next, ids);
  }

  function changeFavorite(id: number) {
    try {
      const next = toggleFavorite(userId, id);
      setFavorites(next);
      setFavoriteError('');
      if (scope.favoritesOnly) void load(scope, next);
    } catch {
      setFavoriteError('Không lưu được dự án yêu thích trên máy này. Vui lòng thử lại.');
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
        aria-label={`${expanded ? 'Thu gọn' : 'Mở rộng'} ${label}`}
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
              <IssueLink id={task.id} className={`task-id ${closed ? 'closed' : ''}`}>
                #<Highlight text={String(task.id)} query={shownTaskQuery} />
              </IssueLink>
              <span className={`task-subject ${closed ? 'closed' : ''}`} title={task.subject}>
                <Highlight text={task.subject} query={shownTaskQuery} />
              </span>
              <span className="task-meta">
                <span className={`issue-tag ${tone(task.tracker.name)}`}>{task.tracker.name}</span>
                <span className={`issue-tag ${tone(task.status.name)}`}>{task.status.name}</span>
                <span className="task-hours" title="Giờ đã log">
                  {(task.spent_hours ?? 0).toFixed(1)}h
                </span>
                <NewSubtaskLink
                  projectId={task.project.id}
                  parentId={task.id}
                  className="issue-tag gray"
                >
                  + Subtask ↗
                </NewSubtaskLink>
                <button
                  type="button"
                  className="issue-tag gray"
                  aria-label={`Sửa issue #${task.id}`}
                  onClick={() => setEditing(task.id)}
                >
                  Sửa
                </button>
                <button
                  type="button"
                  className="issue-tag log-time"
                  aria-label={`Log time issue #${task.id}`}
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
              {renderToggle(key, `dự án ${node.name}`, !empty)}
              <button
                type="button"
                className={`favorite ${favorite ? 'on' : ''}`}
                aria-pressed={favorite}
                aria-label={`Yêu thích dự án ${node.name}`}
                title={favorite ? 'Bỏ yêu thích' : 'Thêm vào yêu thích'}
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
              <span className="task-count">{stats.byProject.get(node.id) ?? 0} task</span>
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

  const filters: { key: keyof Scope; label: string; title: string }[] = [
    { key: 'onlyMine', label: 'Only My Tasks', title: 'Chỉ issue được giao cho bạn' },
    {
      key: 'recentOnly',
      label: 'Created: Last 2 Months',
      title: 'Issue được tạo trong hai tháng gần nhất',
    },
    {
      key: 'includeInactive',
      label: 'Include Inactive Projects',
      title: 'Gồm cả dự án đã đóng hoặc lưu trữ mà bạn được xem',
    },
    {
      key: 'favoritesOnly',
      label: '★ Only Favorite Projects',
      title: 'Dự án yêu thích và các dự án con, lưu trên máy này',
    },
  ];

  return (
    <main className="calendar-page explorer-page">
      <div className="calendar-title">
        <div>
          <span className="eyebrow">DỰ ÁN VÀ CÔNG VIỆC</span>
          <h1>Dự án</h1>
        </div>
        <button
          type="button"
          className="button calendar-primary"
          disabled={loading}
          onClick={() => {
            setNotice('');
            void load(scope, favorites);
          }}
        >
          {loading ? <span className="spinner" /> : <Icon name="refresh" />}
          Đồng bộ
        </button>
      </div>
      <div className="explorer-filters" role="group" aria-label="Bộ lọc dự án">
        {filters.map(({ key, label, title }) => (
          <label key={key} title={title}>
            <input
              type="checkbox"
              checked={scope[key]}
              onChange={(event) => changeScope({ [key]: event.target.checked })}
            />
            {label}
          </label>
        ))}
      </div>
      <div className="explorer-search">
        <input
          type="search"
          aria-label="Tìm dự án"
          placeholder="Tìm tên hoặc #ID dự án…"
          value={projectQuery}
          onChange={(event) => search('project', event.target.value)}
        />
        <input
          type="search"
          aria-label="Tìm issue"
          placeholder="Tìm tiêu đề hoặc #ID issue…"
          value={taskQuery}
          onChange={(event) => search('task', event.target.value)}
        />
      </div>
      <div className="explorer-status">
        <span role="status">
          {loading
            ? 'Đang tải dự án và issue từ Redmine…'
            : loaded
              ? `${stats.tasks.toLocaleString('vi-VN')} task · ${stats.projects} dự án · đồng bộ lúc ${loaded.at.toLocaleTimeString('vi-VN')}`
              : 'Chưa có dữ liệu'}
        </span>
        <button
          type="button"
          className="text-button"
          disabled={!visible.length}
          onClick={() => setOpen({ all: false, except: new Set() })}
        >
          Thu gọn tất cả
        </button>
      </div>
      {notice && (
        <p className="calendar-notice" role="status">
          {notice}
        </p>
      )}
      {favoriteError && (
        <div className="alert" role="alert">
          {favoriteError}
        </div>
      )}
      {error && (
        <div className="alert" role="alert">
          {error}{' '}
          <button type="button" className="text-button" onClick={() => void load(scope, favorites)}>
            Thử lại
          </button>
        </div>
      )}
      <section className="explorer-tree" aria-label="Cây dự án" aria-busy={loading}>
        {loading ? (
          <div className="explorer-empty">
            <span className="spinner" />
            <p>Có thể mất một lúc nếu phạm vi lọc có nhiều issue.</p>
          </div>
        ) : visible.length ? (
          renderProjects(visible)
        ) : (
          loaded && (
            <p className="explorer-empty">
              {projectQuery.trim() || taskQuery.trim()
                ? 'Không tìm thấy dữ liệu phù hợp.'
                : loaded.scope.favoritesOnly
                  ? favorites.length
                    ? 'Không có dự án yêu thích nào khớp bộ lọc hiện tại.'
                    : 'Chưa có dự án yêu thích. Tắt Only Favorite Projects rồi bấm ngôi sao cạnh dự án.'
                  : 'Không có dự án để hiển thị với bộ lọc hiện tại.'}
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
            setNotice(
              issue
                ? `Đã cập nhật issue #${editing}.`
                : `Đã lưu issue #${editing}. Bấm Đồng bộ để tải lại dữ liệu.`,
            );
            setEditing(null);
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
            setNotice(
              `Đã log ${hours.toLocaleString('vi-VN')}h cho issue #${logging.id} ngày ${date.split('-').reverse().join('/')}.`,
            );
            setLogging(null);
          }}
        />
      )}
    </main>
  );
}
