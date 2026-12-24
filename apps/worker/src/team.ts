import type {
  Issue,
  IssueLookup,
  TaskOptions,
  TeamEntries,
  TeamQuery,
  TimeEntry,
} from '../../../packages/contracts/src/index.ts';
import { monthRange, timeEntry } from './api.ts';
import { normalizeIssue } from './editor.ts';
import { exactKeys, fail, record } from './errors.ts';
import type { Redmine } from './redmine.ts';
import { appendFilters } from './reports.ts';
import { filterPage, validateConditions } from './tasks.ts';

/** Requests to Redmine for one part of a month; the app asks for the next part itself. */
const PAGES = 10;
/** Issues read by one lookup: the most Redmine sends at once. */
const MAX_LOOKUP = 100;

/** The time log filters are the same in Redmine's report and in its list. */
export const teamOptions = (client: Redmine): Promise<TaskOptions> =>
  filterPage(client, 'time_entries/report');

function validateTeam(input: unknown): asserts input is TeamQuery {
  exactKeys(input, ['month', 'filters', 'offset']);
  const { month, filters, offset } = input;
  if (
    typeof month !== 'string' ||
    !Number.isSafeInteger(offset) ||
    (offset as number) < 0 ||
    (offset as number) > 100_000 ||
    // The month already filters the dates, and Redmine takes each filter once.
    (Array.isArray(filters) && filters.some((f) => record(f) && f.key === 'spent_on'))
  )
    fail('INVALID_INPUT', 'Bộ lọc lịch không hợp lệ.');
  validateConditions(filters);
}

export async function teamEntries(client: Redmine, input: unknown): Promise<TeamEntries> {
  validateTeam(input);
  const [from, to] = monthRange(input.month);
  const entries: TimeEntry[] = [];
  let { offset } = input;
  let total = 0;
  for (let i = 0; i < PAGES; i++) {
    const query = new URLSearchParams({ set_filter: '1', sort: 'spent_on:asc,id:asc' });
    appendFilters(query, [
      ...input.filters,
      { key: 'spent_on', operator: '><', values: [from, to] },
    ]);
    query.append('limit', '100');
    query.append('offset', String(offset));
    const page = await client.json<Record<string, unknown>>(`time_entries.json?${query}`);
    if (
      !record(page) ||
      !Array.isArray(page.time_entries) ||
      !Number.isSafeInteger(page.total_count) ||
      page.offset !== offset ||
      (!page.time_entries.length && offset < Number(page.total_count))
    )
      fail('UNEXPECTED_RESPONSE');
    const found = page.time_entries.map(timeEntry);
    if (found.some((e) => e.spent_on < from || e.spent_on > to)) fail('UNEXPECTED_RESPONSE');
    entries.push(...found);
    offset += found.length;
    total = Number(page.total_count);
    if (offset >= total) break;
  }
  return { entries, total, next: offset < total ? offset : null };
}

function validateLookup(input: unknown): asserts input is IssueLookup {
  exactKeys(input, ['ids']);
  const { ids } = input;
  if (
    !Array.isArray(ids) ||
    !ids.length ||
    ids.length > MAX_LOOKUP ||
    !ids.every((id) => Number.isSafeInteger(id) && id > 0 && id <= 0xffff_ffff)
  )
    fail('INVALID_INPUT', 'Mã issue không hợp lệ.');
}

/** Reads many issues at once; those the account cannot see are left out. */
export async function teamIssues(client: Redmine, input: unknown): Promise<Issue[]> {
  validateLookup(input);
  const query = new URLSearchParams({
    issue_id: input.ids.join(','),
    status_id: '*',
    limit: '100',
  });
  const page = await client.json<{ issues: Issue[] }>(`issues.json?${query}`);
  if (
    !record(page) ||
    !Array.isArray(page.issues) ||
    page.issues.some((issue) => !input.ids.includes(issue.id))
  )
    fail('UNEXPECTED_RESPONSE');
  return page.issues.map(normalizeIssue);
}
