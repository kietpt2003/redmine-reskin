import type { FieldOption, Task } from '../../../../packages/contracts/src';
import { finished } from '../tasks/filters';

/** Days are counted since 1970 in UTC, so summer time never makes one shorter. */
export const dayOf = (date: string) => Math.round(Date.parse(`${date}T00:00:00Z`) / 864e5);
export const dateOf = (day: number) => new Date(day * 864e5).toISOString().slice(0, 10);

export type Scale = 'weeks' | 'months' | 'year';
export const SCALES: Scale[] = ['weeks', 'months', 'year'];
/** The days on screen: `from` up to, but not including, `to`. */
export type Range = { from: number; to: number };

const monthStart = (day: number, add = 0) => {
  const date = new Date(day * 864e5);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + add, 1) / 864e5;
};
/** The Monday of a day's week. */
const weekStart = (day: number) => day - ((new Date(day * 864e5).getUTCDay() + 6) % 7);

/** The range that shows a day, with some of what came before it. */
export function rangeOf(scale: Scale, day: number): Range {
  if (scale === 'weeks') return { from: weekStart(day) - 7, to: weekStart(day) + 21 };
  if (scale === 'months') return { from: monthStart(day, -1), to: monthStart(day, 2) };
  return { from: monthStart(day, -3), to: monthStart(day, 9) };
}

/** The day to show after going one step back or forward. */
export function step(scale: Scale, day: number, by: 1 | -1) {
  if (scale === 'weeks') return day + 14 * by;
  return monthStart(day, scale === 'months' ? by : 3 * by);
}

/** Where the lines of the chart go, and what is written at each of them. */
export function ticks(scale: Scale, { from, to }: Range): { day: number; date: string }[] {
  const days: number[] = [];
  if (scale === 'year') for (let day = from; day < to; day = monthStart(day, 1)) days.push(day);
  else if (scale === 'weeks') for (let day = from; day < to; day++) days.push(day);
  else
    for (let day = weekStart(from) < from ? weekStart(from) + 7 : from; day < to; day += 7)
      days.push(day);
  return days.map((day) => ({ day, date: dateOf(day) }));
}

/** The months on screen, as the time logs are read by month. */
export function monthsIn({ from, to }: Range): string[] {
  const months: string[] = [];
  for (let day = monthStart(from); day < to; day = monthStart(day, 1))
    months.push(dateOf(day).slice(0, 7));
  return months;
}

/** The first and last day of an issue; one known date gives a single day. */
export function spanOf(task: Task): Range | null {
  const start = task.start_date ?? task.due_date;
  const due = task.due_date ?? task.start_date;
  if (!start || !due) return null;
  return { from: dayOf(start), to: Math.max(dayOf(start), dayOf(due)) + 1 };
}

export const isLate = (task: Task, today: string) =>
  !!task.due_date && task.due_date < today && !finished(task);

/** Progress so far, a finished issue being complete whatever its percentage says. */
const actual = (task: Task) => (finished(task) ? 100 : task.done_ratio);

/** How much of an issue should be done by the end of a day, if work goes evenly. */
export function plannedOn(task: Task, today: number): number | null {
  if (!task.start_date || !task.due_date) return null;
  const { from, to } = spanOf(task)!;
  return Math.min(1, Math.max(0, (today + 1 - from) / (to - from))) * 100;
}

export type Summary = {
  count: number;
  done: number;
  late: number;
  /** The mean progress, and what the dates call for; both of the issues with both dates. */
  progress: number;
  planned: number | null;
  span: Range | null;
};
export function summarize(tasks: Task[], today: string): Summary {
  const day = dayOf(today);
  const mean = (values: number[]) =>
    Math.round(values.reduce((sum, value) => sum + value, 0) / values.length);
  const dated = tasks.flatMap((task) => {
    const planned = plannedOn(task, day);
    return planned === null ? [] : [{ task, planned }];
  });
  // Without any dates there is no plan, but still progress.
  const measured = dated.length ? dated.map(({ task }) => task) : tasks;
  const spans = tasks.flatMap((task) => spanOf(task) ?? []);
  return {
    count: tasks.length,
    done: tasks.filter(finished).length,
    late: tasks.filter((task) => isLate(task, today)).length,
    progress: measured.length ? mean(measured.map(actual)) : 0,
    planned: dated.length ? mean(dated.map(({ planned }) => planned)) : null,
    span: spans.length
      ? spans.reduce((all, { from, to }) => ({
          from: Math.min(all.from, from),
          to: Math.max(all.to, to),
        }))
      : null,
  };
}

/** Earliest first; issues without any date come last. */
export const byDate = (a: Task, b: Task) => {
  const [x, y] = [spanOf(a), spanOf(b)];
  if (!x || !y) return x ? -1 : y ? 1 : a.id - b.id;
  return x.from - y.from || x.to - y.to || a.id - b.id;
};

/** A project with everything below it, as Redmine indents subprojects in its list. */
export function withSubprojects(projects: FieldOption[], id: string): string[] {
  const depth = ({ label }: FieldOption) => /^[\s\u00a0»-]*/.exec(label)![0].length;
  const index = projects.findIndex(({ value }) => value === id);
  if (index < 0) return [id];
  const rest = projects.slice(index + 1);
  const end = rest.findIndex((project) => depth(project) <= depth(projects[index]));
  return [id, ...rest.slice(0, end < 0 ? undefined : end).map(({ value }) => value)];
}
