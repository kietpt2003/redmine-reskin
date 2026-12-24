import type {
  FieldOption,
  Issue,
  ReportCondition,
  Task,
  TaskFilter,
  TaskOptions,
  TaskQuery,
} from '../../../../packages/contracts/src';
import { isDate, isList, isNumber, operatorsOf } from '../report/filters';

/** About how many tasks each page adds. */
export const PAGE = 100;
export const RELATIONS = ['assigned_to_id', 'author_id', 'watcher_id'] as const;
export type Relation = (typeof RELATIONS)[number];

const NO_VALUE = '* !* o c *o !o t ld nd w lw l2w nw m lm nm y'.split(' ');
const DAYS = '<t+ >t+ ><t+ t+ <t- >t- ><t- t-'.split(' ');
const PROJECT = ['=p', '=!p', '!p'];

/** How the value of a filter is entered. */
export type Entry = 'none' | 'list' | 'project' | 'days' | 'date' | 'number' | 'text';
export function entryOf(kind: string, operator: string): Entry {
  if (NO_VALUE.includes(operator)) return 'none';
  if (PROJECT.includes(operator)) return 'project';
  if (DAYS.includes(operator)) return 'days';
  if (isList(kind)) return 'list';
  return isDate(kind) ? 'date' : isNumber(kind) ? 'number' : 'text';
}

/** Redmine's operators for a filter, or the common ones when the page does not tell. */
export function operatorsFor(
  options: TaskOptions,
  kind: string,
  labels: Record<string, string>,
): FieldOption[] {
  const known = options.operators.find((item) => item.kind === kind)?.operators;
  if (known?.length) return known;
  return operatorsOf(kind).map((value) => ({ value, label: labels[value] ?? value }));
}

/** The values to send: only what the operator takes, without what was typed for another one. */
export function toCondition(kind: string, filter: ReportCondition): ReportCondition {
  const entry = entryOf(kind, filter.operator);
  const count = entry === 'none' ? 0 : filter.operator === '><' ? 2 : 1;
  const values = entry === 'list' ? filter.values : filter.values.slice(0, count);
  return { ...filter, values: values.map((value) => value.trim()) };
}

export const conditionsOf = (options: TaskOptions, filters: ReportCondition[]) =>
  filters.flatMap((filter) => {
    const config = options.filters.find(({ key }) => key === filter.key);
    return config ? [toCondition(config.kind, filter)] : [];
  });

export function newCondition(
  options: TaskOptions,
  key: string,
  labels: Record<string, string>,
): ReportCondition {
  const kind = options.filters.find((filter) => filter.key === key)?.kind ?? '';
  return { key, operator: operatorsFor(options, kind, labels)[0].value, values: [] };
}

/** Open tasks assigned to, written by or watched by the signed-in user. */
export const defaultQuery = (available: TaskFilter[]): TaskQuery => ({
  related: [...RELATIONS],
  filters: available.some(({ key }) => key === 'status_id')
    ? [{ key: 'status_id', operator: 'o', values: [] }]
    : [],
  sort: 'updated_on:desc',
  offsets: [],
});

export const isoDate = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
export const dateText = (date: string | null) => (date ? date.split('-').reverse().join('/') : '—');

/** Nothing is left to do, so a passed due date no longer matters. */
export const finished = ({ status }: Task) =>
  ['closed', 'done', 'resolved', 'rejected'].includes(status.name.trim().toLowerCase());

/** A listed task after its issue was edited. */
export const updateTask = (task: Task, issue: Issue): Task =>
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
    : task;

/** Filters under Redmine's own headings, in its order. */
export function grouped(filters: TaskFilter[]): [string, TaskFilter[]][] {
  const groups = new Map<string, TaskFilter[]>();
  for (const filter of filters)
    groups.set(filter.group, [...(groups.get(filter.group) ?? []), filter]);
  return [...groups];
}
