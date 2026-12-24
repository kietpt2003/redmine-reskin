import type {
  FieldOption,
  ReportCondition,
  ReportFilter,
  ReportOptions,
  ReportQuery,
  TimeReport,
} from '../../../packages/contracts/src/index.ts';
import { validDate } from './api.ts';
import { validationMessage } from './editor.ts';
import { exactKeys, fail, record } from './errors.ts';
import { attr, byId, document, elements, text, type Element, type Node } from './html.ts';
import type { Redmine } from './redmine.ts';

/** Redmine field names such as `user_id`, `issue.tracker_id` or `cf_12`. */
export const validKey = (key: unknown): key is string =>
  typeof key === 'string' && /^[A-Za-z0-9_.]{1,100}$/.test(key);
/** Values each operator needs. */
const OPERATORS = new Map([
  ...['*', '!*', 'w', 'lw', 'm', 'lm'].map((op) => [op, 0] as const),
  ...['=', '!', '~', '!~', '>=', '<='].map((op) => [op, 1] as const),
  ['><', 2] as const,
]);
const clean = (node: Element | undefined) => text(node).trim().replace(/\s+/g, ' ');
const hasClass = (node: Element, name: string) =>
  (attr(node, 'class') ?? '').split(/\s+/).includes(name);

/** Redmine sends choices as "name" or ["name", "value", group]. */
export function choices(values: unknown): FieldOption[] {
  if (!Array.isArray(values)) return [];
  const plain = (value: unknown) =>
    typeof value === 'string' || typeof value === 'number' ? String(value) : null;
  return values.flatMap((item: unknown) => {
    const [label, value] = (Array.isArray(item) ? item : [item, item]).map(plain);
    return typeof label === 'string' && value ? [{ label, value }] : [];
  });
}

/** The JSON object or array at the start of `code`, whatever script follows it. */
function leadingValue(code: string): unknown {
  let depth = 0;
  let quoted = false;
  for (let i = 0; i < code.length; i++) {
    const char = code[i];
    if (quoted) {
      if (char === '\\') i++;
      else if (char === '"') quoted = false;
    } else if (char === '"') quoted = true;
    else if (char === '{' || char === '[') depth++;
    else if ((char === '}' || char === ']') && --depth === 0) {
      try {
        return JSON.parse(code.slice(0, i + 1));
      } catch {
        return null;
      }
    }
  }
  return null;
}

/** The value of `var name = ...` in one of the page's scripts; null when missing. */
export function scriptValue(doc: Node, name: string): unknown {
  const start = new RegExp(`var ${name}\\s*=([\\s\\S]*)`);
  const code = elements(doc, (e) => e.tagName === 'script')
    .map((e) => start.exec(text(e))?.[1])
    .find((found) => found !== undefined);
  return leadingValue(code ?? '');
}

/** The filters as Redmine's own forms send them. */
export function appendFilters(query: URLSearchParams, filters: ReportCondition[]): void {
  for (const { key, operator, values } of filters) {
    query.append('f[]', key);
    query.append(`op[${key}]`, operator);
    for (const value of values) query.append(`v[${key}][]`, value.trim());
  }
  // Keeps Redmine from adding its default filters when none is chosen.
  query.append('f[]', '');
}

/** Reads the choices from Redmine's own report page, so they follow the account's permissions. */
export async function reportOptions(client: Redmine): Promise<ReportOptions> {
  const doc = document(await client.html('time_entries/report'));
  const select = (id: string): FieldOption[] => {
    const node = byId(doc, id);
    if (!node) return [];
    return elements(node, (e) => e.tagName === 'option' && Boolean(attr(e, 'value'))).map((e) => ({
      value: attr(e, 'value')!,
      label: clean(e),
    }));
  };
  // The filters are only in the page's script: var availableFilters = {...};
  const available = scriptValue(doc, 'availableFilters');
  const columns = select('columns');
  const criteria = select('criterias');
  if (!record(available) || !columns.length || !criteria.length) fail('UNEXPECTED_RESPONSE');
  const filters = Object.entries(available).flatMap(([key, config]): ReportFilter[] =>
    validKey(key) &&
    record(config) &&
    typeof config.name === 'string' &&
    typeof config.type === 'string'
      ? [
          {
            key,
            label: config.name,
            kind: config.type,
            remote: config.remote === true,
            options: choices(config.values),
          },
        ]
      : [],
  );
  return { columns, criteria, filters };
}

export const reportFilterOptions = (client: Redmine, key: string): Promise<FieldOption[]> =>
  filterChoices(client, 'TimeEntryQuery', key);

/** The choices Redmine sends only when a filter is used. */
export async function filterChoices(
  client: Redmine,
  type: string,
  key: string,
): Promise<FieldOption[]> {
  if (!validKey(key)) fail('INVALID_INPUT');
  const query = new URLSearchParams({ type, name: key });
  const body = await client.html(`queries/filter?${query}`);
  let values: unknown;
  try {
    values = JSON.parse(body);
  } catch {
    fail('UNEXPECTED_RESPONSE');
  }
  return choices(values);
}

function validateReport(input: unknown): asserts input is ReportQuery {
  exactKeys(input, ['columns', 'criterion', 'filters']);
  const { columns, criterion, filters } = input;
  if (
    !['year', 'month', 'week', 'day'].includes(columns as string) ||
    !validKey(criterion) ||
    !Array.isArray(filters) ||
    filters.length > 30
  )
    fail('INVALID_INPUT', 'Tùy chọn báo cáo không hợp lệ.');
  const seen = new Set();
  for (const filter of filters as unknown[]) {
    exactKeys(filter, ['key', 'operator', 'values']);
    const { key, operator, values } = filter;
    if (!validKey(key) || seen.has(key)) fail('INVALID_INPUT', 'Tùy chọn báo cáo không hợp lệ.');
    seen.add(key);
    if (
      !Array.isArray(values) ||
      OPERATORS.get(operator as string) !== values.length ||
      !values.every((v) => typeof v === 'string' && v.trim() && [...v].length <= 255)
    )
      fail('INVALID_INPUT', 'Vui lòng điền đủ giá trị cho các bộ lọc.');
    if (key === 'spent_on') {
      if (!values.every(validDate)) fail('INVALID_INPUT', 'Ngày lọc không hợp lệ.');
      if (operator === '><' && values[0] > values[1])
        fail('INVALID_INPUT', 'Ngày bắt đầu phải trước hoặc bằng ngày kết thúc.');
    }
  }
}

export async function timeReport(client: Redmine, input: unknown): Promise<TimeReport> {
  validateReport(input);
  const query = new URLSearchParams({
    set_filter: '1',
    columns: input.columns,
    'criteria[]': input.criterion,
  });
  appendFilters(query, input.filters);
  const html = await client.html(`time_entries/report?${query}`);
  const doc = document(html);
  if (byId(doc, 'errorExplanation')) fail('VALIDATION_FAILED', validationMessage(html));
  const table = byId(doc, 'time-report');
  if (!table) {
    // Without matching time logs, Redmine shows the options but no table.
    if (!byId(doc, 'columns')) fail('UNEXPECTED_RESPONSE');
    return { headers: [], rows: [], totals: [] };
  }
  const inside = (tag: string) => elements(table, (e) => e.tagName === tag);
  const hours = (row: Element) =>
    elements(row, (e) => e.tagName === 'td' && hasClass(e, 'hours')).map(clean);
  const report: TimeReport = { headers: [], rows: [], totals: [] };
  report.headers = inside('thead').flatMap((head) =>
    elements(head, (e) => e.tagName === 'th').map(clean),
  );
  for (const row of inside('tbody').flatMap((body) => elements(body, (e) => e.tagName === 'tr'))) {
    if (hasClass(row, 'total')) report.totals = hours(row);
    else
      report.rows.push({
        name: clean(elements(row, (e) => e.tagName === 'td' && hasClass(e, 'name'))[0]),
        hours: hours(row),
      });
  }
  // Hours must never appear under the wrong period.
  if (
    [...report.rows.map((row) => row.hours), report.totals].some(
      (cells) => cells.length + 1 !== report.headers.length,
    )
  )
    fail('UNEXPECTED_RESPONSE');
  return report;
}
