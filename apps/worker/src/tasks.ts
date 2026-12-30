import type {
  FieldOption,
  ReportCondition,
  Task,
  TaskFilter,
  TaskOperators,
  TaskOptions,
  TaskPage,
  TaskQuery,
  ProjectTaskQuery,
} from '../../../packages/contracts/src/index.ts';
import { exactKeys, fail, positiveId, record } from './errors.ts';
import { validDate } from './api.ts';
import { attr, byId, document, elements } from './html.ts';
import type { Redmine } from './redmine.ts';
import { appendFilters, choices, filterChoices, scriptValue, validKey } from './reports.ts';

/** Same limits and rules as crates/redmine-core/src/tasks.rs. */
const TASK_PAGE = 100;
/** Same size as PROJECT_TASK_PAGE in crates/redmine-core/src/projects.rs. */
const PROJECT_TASK_PAGE = 25;
const RELATIONS = ['assigned_to_id', 'author_id', 'watcher_id'];
const SORTS = ['updated_on:desc', 'updated_on:asc', 'created_on:desc', 'created_on:asc'];
/** Fewest and most values each operator takes. */
const OPERATORS = new Map<string, [number, number]>([
  ...'* !* o c *o !o t ld nd w lw l2w nw m lm nm y'
    .split(' ')
    .map((op): [string, [number, number]] => [op, [0, 0]]),
  ['><', [2, 2]],
  ...'= ! ev !ev cf'.split(' ').map((op): [string, [number, number]] => [op, [1, 200]]),
  ...'~ *~ !~ ^ $ >= <= =p =!p !p <t+ >t+ ><t+ t+ <t- >t- ><t- t-'
    .split(' ')
    .map((op): [string, [number, number]] => [op, [1, 1]]),
]);
type Page = { issues: Task[]; total_count: number; offset: number };

/** Reads the filters from Redmine's own issue list, so they follow the account's permissions. */
export const taskOptions = (client: Redmine): Promise<TaskOptions> => filterPage(client, 'issues');

/** The filters a Redmine page offers, with its groups and operators. */
export async function filterPage(client: Redmine, path: string): Promise<TaskOptions> {
  const doc = document(await client.html(path));
  const available = scriptValue(doc, 'availableFilters');
  if (!record(available) || !Object.keys(available).length) fail('UNEXPECTED_RESPONSE');
  // Redmine groups and orders the filters only in its "Add filter" list.
  const list = byId(doc, 'add_filter_select');
  const places = new Map<string, { index: number; group: string }>();
  if (list) {
    const groups = new Map(
      elements(list, (e) => e.tagName === 'optgroup').flatMap((group) =>
        elements(group, (e) => e.tagName === 'option').map((option) => [
          option,
          attr(group, 'label') ?? '',
        ]),
      ),
    );
    elements(list, (e) => e.tagName === 'option').forEach((option, index) =>
      places.set(attr(option, 'value') ?? '', { index, group: groups.get(option) ?? '' }),
    );
  }
  const filters = Object.entries(available).flatMap(([key, config]): TaskFilter[] =>
    validKey(key) &&
    record(config) &&
    typeof config.name === 'string' &&
    typeof config.type === 'string'
      ? [
          {
            key,
            label: config.name,
            kind: config.type,
            group: places.get(key)?.group ?? '',
            remote: config.remote === true,
            options: choices(config.values),
          },
        ]
      : [],
  );
  const place = ({ key }: TaskFilter) => places.get(key)?.index ?? Number.MAX_SAFE_INTEGER;
  filters.sort((a, b) => place(a) - place(b));
  return {
    filters,
    operators: operators(scriptValue(doc, 'operatorByType'), scriptValue(doc, 'operatorLabels')),
    projects: choices(scriptValue(doc, 'allProjects')),
  };
}

/** The operators of each filter type, in Redmine's order and wording. */
function operators(byKind: unknown, labels: unknown): TaskOperators[] {
  if (!record(byKind)) return [];
  const names = record(labels) ? labels : {};
  return Object.entries(byKind).map(([kind, list]) => ({
    kind,
    operators: [...new Set(Array.isArray(list) ? (list as unknown[]) : [])].flatMap(
      (value): FieldOption[] => {
        if (typeof value !== 'string' || !OPERATORS.has(value)) return [];
        const label = names[value];
        return [{ value, label: typeof label === 'string' ? label : value }];
      },
    ),
  }));
}

export const taskFilterOptions = (client: Redmine, key: string): Promise<FieldOption[]> =>
  filterChoices(client, 'IssueQuery', key);

function validateTasks(input: unknown): asserts input is TaskQuery {
  exactKeys(input, ['related', 'filters', 'sort', 'offsets']);
  const { related, filters, sort, offsets } = input;
  const invalid = () => fail('INVALID_INPUT', 'Bộ lọc công việc không hợp lệ.');
  if (
    !Array.isArray(related) ||
    !related.every((key) => RELATIONS.includes(key)) ||
    !SORTS.includes(sort as string) ||
    !Array.isArray(offsets) ||
    (offsets.length > 0 && offsets.length !== Math.max(1, related.length)) ||
    !offsets.every((n) => n === null || (Number.isSafeInteger(n) && n >= 0 && n <= 100_000))
  )
    return invalid();
  validateConditions(filters);
  const keys = [...related, ...filters.map((filter) => filter.key)];
  if (new Set(keys).size !== keys.length) return invalid();
}

/** Filters as Redmine takes them: each once, with the values its operator needs. */
export function validateConditions(filters: unknown): asserts filters is ReportCondition[] {
  const invalid = () => fail('INVALID_INPUT', 'Bộ lọc không hợp lệ.');
  if (!Array.isArray(filters) || filters.length > 60) return invalid();
  const keys = new Set<string>();
  let complete = true;
  for (const filter of filters as unknown[]) {
    exactKeys(filter, ['key', 'operator', 'values']);
    const { key, operator, values } = filter;
    if (!validKey(key) || keys.has(key)) return invalid();
    keys.add(key);
    const [min, max] = OPERATORS.get(operator as string) ?? [1, 0];
    complete &&=
      Array.isArray(values) &&
      values.length >= min &&
      values.length <= max &&
      values.every((v) => typeof v === 'string' && v.trim() && [...v].length <= 255);
  }
  if (!complete) fail('INVALID_INPUT', 'Vui lòng điền đủ giá trị cho các bộ lọc.');
}

async function readPage(
  client: Redmine,
  filters: ReportCondition[],
  sort: string,
  from: number,
  limit: number,
): Promise<Page> {
  const query = new URLSearchParams({ set_filter: '1', sort: `${sort},id:${sort.split(':')[1]}` });
  appendFilters(query, filters);
  query.append('limit', String(limit));
  query.append('offset', String(from));
  const page = await client.json<Page>(`issues.json?${query}`);
  if (
    !record(page) ||
    !Array.isArray(page.issues) ||
    !Number.isSafeInteger(page.total_count) ||
    page.offset !== from ||
    (!page.issues.length && from < page.total_count)
  )
    fail('UNEXPECTED_RESPONSE');
  return page;
}

/** Always a single small issue request, however large the project is. */
export async function projectTasks(client: Redmine, input: unknown): Promise<TaskPage> {
  exactKeys(input, ['projectId', 'onlyMine', 'onlyOpen', 'createdSince', 'search', 'offset']);
  const { projectId, onlyMine, onlyOpen, createdSince, search, offset } =
    input as unknown as ProjectTaskQuery;
  if (
    typeof onlyMine !== 'boolean' ||
    typeof onlyOpen !== 'boolean' ||
    typeof search !== 'string' ||
    [...search].length > 255 ||
    !Number.isSafeInteger(offset) ||
    offset < 0 ||
    offset > 100_000
  )
    fail('INVALID_INPUT');
  if (createdSince !== null && !validDate(createdSince))
    fail('INVALID_INPUT', 'Ngày lọc không hợp lệ.');
  const filters: ReportCondition[] = [
    { key: 'project_id', operator: '=', values: [String(positiveId(projectId))] },
    { key: 'status_id', operator: onlyOpen ? 'o' : '*', values: [] },
  ];
  if (onlyMine) filters.push({ key: 'assigned_to_id', operator: '=', values: ['me'] });
  if (createdSince) filters.push({ key: 'created_on', operator: '>=', values: [createdSince] });
  if (search.trim()) filters.push({ key: 'subject', operator: '~', values: [search.trim()] });
  const page = await readPage(client, filters, 'updated_on:desc', offset, PROJECT_TASK_PAGE);
  const read = offset + page.issues.length;
  return {
    tasks: page.issues.map(task),
    total: page.total_count,
    next: [read < page.total_count ? read : null],
  };
}

export async function taskList(client: Redmine, input: unknown): Promise<TaskPage> {
  validateTasks(input);
  const { related, sort, offsets } = input;
  const read = (relations: string[], from: number, limit: number): Promise<Page> => {
    const mine = relations.map((key): ReportCondition => ({ key, operator: '=', values: ['me'] }));
    return readPage(client, [...input.filters, ...mine], sort, from, limit);
  };
  // Redmine only joins filters with "and", so each relation is its own list, read in the same order
  // and merged. One request at a time: this Redmine slows down under parallel issue scans.
  const lists = related.length < 2 ? [related] : related.map((key) => [key]);
  const field = sort.startsWith('created_on') ? 'created_on' : 'updated_on';
  const direction = sort.endsWith(':desc') ? -1 : 1;
  // Redmine's timestamps are all in the same UTC format, so they sort as text.
  const order = (a: string, b: string) => (a === b ? 0 : a < b ? -direction : direction);
  const pages: (Page | null)[] = [];
  let sum = 0;
  // Tasks after this date may still have unread ones from another list before them.
  let until: string | null = null;
  for (const [index, relations] of lists.entries()) {
    const offset = offsets.length ? offsets[index] : 0;
    if (offset === null) {
      pages.push(null);
      continue;
    }
    const page = await read(relations, offset, TASK_PAGE);
    sum += page.total_count;
    const last = page.issues.at(-1)?.[field];
    if (last && offset + page.issues.length < page.total_count)
      if (until === null || order(last, until) < 0) until = last;
    pages.push(page);
  }
  const found = new Map<number, Task>();
  const next = pages.map((page) => {
    if (!page) return null;
    const beyond = page.issues.findIndex(
      (issue) => until !== null && order(issue[field], until) > 0,
    );
    const taken = beyond < 0 ? page.issues : page.issues.slice(0, beyond);
    for (const issue of taken) found.set(issue.id, task(issue));
    const offset = page.offset + taken.length;
    return offset < page.total_count ? offset : null;
  });
  let total: number | null = null;
  if (!offsets.length) {
    if (next.every((offset) => offset === null)) total = found.size;
    else {
      // The sum counts tasks with several relations more than once.
      for (const [index, first] of related.entries())
        for (const second of related.slice(index + 1))
          sum -= (await read([first, second], 0, 1)).total_count;
      if (related.length === 3) sum += (await read(related, 0, 1)).total_count;
      total = Math.max(0, sum);
    }
  }
  const tasks = [...found.values()].sort(
    (a, b) => order(a[field], b[field]) || direction * (a.id - b.id),
  );
  return { tasks, total, next };
}

/** Only the fields the list shows; descriptions and custom fields stay out of the response. */
const task = (issue: Task): Task => ({
  id: issue.id,
  subject: issue.subject,
  project: issue.project,
  tracker: issue.tracker,
  status: issue.status,
  priority: issue.priority ?? null,
  author: issue.author ?? null,
  assigned_to: issue.assigned_to ?? null,
  done_ratio: issue.done_ratio,
  start_date: issue.start_date ?? null,
  due_date: issue.due_date ?? null,
  created_on: issue.created_on,
  updated_on: issue.updated_on,
});
