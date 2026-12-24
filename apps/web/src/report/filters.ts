import type {
  FieldOption,
  ReportCondition,
  ReportFilter,
} from '../../../../packages/contracts/src';

export type ActiveFilter = { key: string; operator: string; values: [string, string] };

const optional = ['=', '!', '*', '!*'];
const byKind: Record<string, string[]> = {
  list: ['=', '!'],
  date: ['><', '=', '>=', '<=', 'w', 'lw', 'm', 'lm', '*'],
  date_past: ['><', '=', '>=', '<=', 'w', 'lw', 'm', 'lm', '*'],
  string: ['~', '!~', '=', '!', '*', '!*'],
  text: ['~', '!~', '*', '!*'],
  integer: ['=', '>=', '<=', '><', '*', '!*'],
  float: ['=', '>=', '<=', '><', '*', '!*'],
  tree: ['=', '~', '*', '!*'],
};
export const operatorsOf = (kind: string) => byKind[kind] ?? optional;
export const isList = (kind: string) => kind.startsWith('list');
export const isDate = (kind: string) => kind.startsWith('date');
export const isNumber = (kind: string) => kind === 'integer' || kind === 'float';

/** How many values an operator takes. */
export const valueCount = (operator: string) =>
  operator === '><' ? 2 : ['*', '!*', 'w', 'lw', 'm', 'lm'].includes(operator) ? 0 : 1;

const isoDate = (date: Date) =>
  [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-');

/** The signed-in user's time in the current month. */
export function defaultFilters(available: ReportFilter[], now = new Date()): ActiveFilter[] {
  const month = (offset: number, day: number) =>
    isoDate(new Date(now.getFullYear(), now.getMonth() + offset, day));
  const defaults: ActiveFilter[] = [
    { key: 'spent_on', operator: '><', values: [month(0, 1), month(1, 0)] },
    { key: 'user_id', operator: '=', values: ['me', ''] },
  ];
  return defaults.filter(({ key }) => available.some((filter) => filter.key === key));
}

/** A list always has a choice, so its first one counts until another is picked. */
export const valueOf = (filter: ActiveFilter, index: number, options: FieldOption[]) =>
  filter.values[index] || (index === 0 ? (options[0]?.value ?? '') : '');

export const toCondition = (filter: ActiveFilter, options: FieldOption[]): ReportCondition => ({
  key: filter.key,
  operator: filter.operator,
  values: Array.from({ length: valueCount(filter.operator) }, (_, i) =>
    valueOf(filter, i, options),
  ),
});
