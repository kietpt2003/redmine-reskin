import type { ExplorerData, ExplorerTask } from '../../../../packages/contracts/src';

export type TaskNode = ExplorerTask & { subtasks: TaskNode[] };
export type ProjectNode = {
  id: number;
  name: string;
  tasks: TaskNode[];
  subProjects: ProjectNode[];
};

/** Same calendar day the selected number of months earlier, or that month's last day when it is shorter. */
export function monthsAgo(months: number, now = new Date()): string {
  const lastDay = new Date(now.getFullYear(), now.getMonth() - months + 1, 0).getDate();
  const date = new Date(
    now.getFullYear(),
    now.getMonth() - months,
    Math.min(now.getDate(), lastDay),
  );
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-');
}

export function buildTree(
  data: ExplorerData,
  { includeInactive, hideEmpty }: { includeInactive: boolean; hideEmpty: boolean },
): ProjectNode[] {
  const projects = new Map<number, ProjectNode>();
  const parents = new Map<number, number | undefined>();
  const add = (id: number, name: string, parent?: number) => {
    projects.set(id, { id, name, tasks: [], subProjects: [] });
    parents.set(id, parent);
  };
  for (const project of data.projects) add(project.id, project.name, project.parent?.id);
  const tasks = new Map<number, TaskNode>();
  for (const task of data.tasks) {
    // A visible task can belong to a project missing from Redmine's project list.
    if (!projects.has(task.project.id)) {
      if (!includeInactive) continue;
      add(task.project.id, task.project.name);
    }
    tasks.set(task.id, { ...task, subtasks: [] });
  }
  for (const task of tasks.values()) {
    const parent = task.parent ? tasks.get(task.parent.id) : undefined;
    if (parent && parent.id !== task.id && parent.project.id === task.project.id)
      parent.subtasks.push(task);
    else projects.get(task.project.id)!.tasks.push(task);
  }
  const roots: ProjectNode[] = [];
  for (const node of projects.values()) {
    const parent = projects.get(parents.get(node.id) ?? 0);
    if (parent && parent !== node) parent.subProjects.push(node);
    else roots.push(node);
  }
  if (!hideEmpty) return roots;
  const prune = (nodes: ProjectNode[]): ProjectNode[] =>
    nodes
      .map((node) => ({ ...node, subProjects: prune(node.subProjects) }))
      .filter((node) => node.tasks.length || node.subProjects.length);
  return prune(roots);
}

export function filterTree(tree: ProjectNode[], projectQuery: string, taskQuery: string) {
  const projectTerm = projectQuery.trim().toLowerCase().replace(/^#/, '');
  const taskTerm = taskQuery.trim().toLowerCase().replace(/^#/, '');
  if (!projectTerm && !taskTerm) return tree;
  const matches = (term: string, id: number, name: string) =>
    name.toLowerCase().includes(term) || String(id).includes(term);
  const filterTasks = (tasks: TaskNode[]): TaskNode[] =>
    !taskTerm
      ? tasks
      : tasks.flatMap((task) => {
          const subtasks = filterTasks(task.subtasks);
          return subtasks.length || matches(taskTerm, task.id, task.subject)
            ? [{ ...task, subtasks }]
            : [];
        });
  const filterProjects = (nodes: ProjectNode[]): ProjectNode[] =>
    nodes.flatMap((node) => {
      const tasks = filterTasks(node.tasks);
      const subProjects = filterProjects(node.subProjects);
      const self = !projectTerm || matches(projectTerm, node.id, node.name);
      const keep = subProjects.length || (self && (!taskTerm || tasks.length));
      return keep ? [{ ...node, tasks, subProjects }] : [];
    });
  return filterProjects(tree);
}

export function treeStats(tree: ProjectNode[]) {
  const byProject = new Map<number, number>();
  const countTasks = (tasks: TaskNode[]): number =>
    tasks.reduce((sum, task) => sum + 1 + countTasks(task.subtasks), 0);
  const countProjects = (nodes: ProjectNode[]): number =>
    nodes.reduce((sum, node) => {
      const total = countTasks(node.tasks) + countProjects(node.subProjects);
      byProject.set(node.id, total);
      return sum + total;
    }, 0);
  const tasks = countProjects(tree);
  return { byProject, tasks, projects: byProject.size };
}
