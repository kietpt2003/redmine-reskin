import type { ProjectItem, ProjectTaskQuery, Task } from '../../../../packages/contracts/src';
import { monthsAgo } from './tree';

/** What the light project view last read, so going back to it asks Redmine for nothing. */
export type ProjectList = { items: ProjectItem[]; at: number };
export type TaskList = { tasks: Task[]; total: number; next: number | null; at: number };
export type View = {
  project: number | null;
  onlyMine: boolean;
  onlyOpen: boolean;
  recentOnly: boolean;
  recentMonths: number;
  search: string;
};

const MINUTE = 60_000;
const PROJECTS_KEPT = 30 * MINUTE;
const TASKS_KEPT = 5 * MINUTE;
/** Quick changes of project or filters settle this long, and only the last one is read. */
export const SETTLE = 350;

const newView: View = {
  project: null,
  onlyMine: false,
  onlyOpen: true,
  recentOnly: false,
  recentMonths: 2,
  search: '',
};

// In memory only, for one signed-in account.
class Memory {
  view = newView;
  projects: ProjectList | null = null;
  readonly lists = new Map<string, TaskList>();
  readonly userId: number;
  constructor(userId: number) {
    this.userId = userId;
  }
  freshProjects() {
    return this.projects && Date.now() - this.projects.at < PROJECTS_KEPT ? this.projects : null;
  }
  freshList(key: string) {
    const list = this.lists.get(key);
    return list && Date.now() - list.at < TASKS_KEPT ? list : null;
  }
}
let memory: Memory | null = null;

export function memoryOf(userId: number): Memory {
  if (memory?.userId !== userId) memory = new Memory(userId);
  return memory;
}
export function forgetProjects() {
  memory = null;
}

export const queryOf = (view: View): ProjectTaskQuery | null =>
  view.project === null
    ? null
    : {
        projectId: view.project,
        onlyMine: view.onlyMine,
        onlyOpen: view.onlyOpen,
        createdSince: view.recentOnly ? monthsAgo(view.recentMonths) : null,
        search: view.search,
        offset: 0,
      };

export type ProjectRow = { id: number; name: string; depth: number; children: boolean };

/** Projects under their parents; the ones below a closed row are left out. */
export function projectRows(items: ProjectItem[], open: Set<number>): ProjectRow[] {
  const known = new Set(items.map((item) => item.id));
  const children = new Map<number, ProjectItem[]>();
  for (const item of items) {
    // A project whose parent is closed or hidden is listed at the top.
    const parent = item.parent && known.has(item.parent.id) ? item.parent.id : 0;
    children.set(parent, [...(children.get(parent) ?? []), item]);
  }
  const rows: ProjectRow[] = [];
  const add = (parent: number, depth: number) => {
    for (const { id, name } of children.get(parent) ?? []) {
      rows.push({ id, name, depth, children: children.has(id) });
      if (open.has(id)) add(id, depth + 1);
    }
  };
  add(0, 0);
  return rows;
}

export function findProjects(items: ProjectItem[], query: string): ProjectItem[] {
  const term = query.trim().toLowerCase().replace(/^#/, '');
  return items.filter(
    ({ id, name }) => name.toLowerCase().includes(term) || String(id).includes(term),
  );
}
