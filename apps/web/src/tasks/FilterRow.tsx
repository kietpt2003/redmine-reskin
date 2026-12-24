import type {
  FieldOption,
  ReportCondition,
  TaskFilter,
  TaskOptions,
} from '../../../../packages/contracts/src';
import { useI18n } from '../i18n';
import { entryOf, operatorsFor } from './filters';

export function FilterRow({
  filter,
  config,
  options,
  choices,
  onChange,
  onRemove,
  onRetry,
}: {
  filter: ReportCondition;
  config: TaskFilter;
  options: TaskOptions;
  /** Undefined while loading, null when the choices could not be loaded. */
  choices: FieldOption[] | null | undefined;
  onChange(filter: ReportCondition): void;
  onRemove(): void;
  onRetry(): void;
}) {
  const { m } = useI18n();
  const entry = entryOf(config.kind, filter.operator);
  const label = m.filterValue(config.label, 0);

  function set(index: number, value: string) {
    const values = [...filter.values];
    // Keeps the first value a string when only the second one is filled in.
    for (let i = 0; i < index; i++) values[i] ??= '';
    values[index] = value;
    onChange({ ...filter, values });
  }

  function list() {
    if (choices === undefined) return <span className="muted">{m.loading}</span>;
    if (choices === null)
      return (
        <button type="button" className="text-button" onClick={onRetry}>
          {m.choicesFailed}
        </button>
      );
    const left = choices.filter(({ value }) => !filter.values.includes(value));
    return (
      <>
        {filter.values.map((value) => {
          const name = choices.find((option) => option.value === value)?.label ?? value;
          return (
            <button
              key={value}
              type="button"
              className="filter-value"
              aria-label={m.removeValue(name, config.label)}
              onClick={() =>
                onChange({ ...filter, values: filter.values.filter((item) => item !== value) })
              }
            >
              {name} <span aria-hidden="true">✕</span>
            </button>
          );
        })}
        <select
          aria-label={label}
          required={!filter.values.length}
          value=""
          onChange={(event) =>
            onChange({ ...filter, values: [...filter.values, event.target.value] })
          }
        >
          <option value="">{filter.values.length ? m.addValue : m.chooseValue}</option>
          {left.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </>
    );
  }

  return (
    <li data-filter={filter.key}>
      <strong title={config.label}>{config.label}</strong>
      <select
        aria-label={m.filterOperator(config.label)}
        value={filter.operator}
        onChange={(event) => {
          const operator = event.target.value;
          // A list of users makes no sense as a number of days, and so on.
          const same = entryOf(config.kind, operator) === entry;
          onChange({ ...filter, operator, values: same ? filter.values : [] });
        }}
      >
        {operatorsFor(options, config.kind, m.operators).map((operator) => (
          <option key={operator.value} value={operator.value}>
            {operator.label}
          </option>
        ))}
      </select>
      <div className="report-values">
        {entry === 'list' ? (
          list()
        ) : entry === 'project' ? (
          <select
            aria-label={label}
            required
            value={filter.values[0] ?? ''}
            onChange={(event) => set(0, event.target.value)}
          >
            <option value="">{m.chooseValue}</option>
            {options.projects.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        ) : entry === 'none' ? null : (
          Array.from({ length: filter.operator === '><' ? 2 : 1 }, (_, index) => (
            <input
              key={index}
              aria-label={m.filterValue(config.label, index)}
              type={entry === 'days' ? 'number' : entry}
              step={entry === 'number' ? 'any' : undefined}
              min={
                entry === 'days'
                  ? 0
                  : index === 1 && entry === 'date'
                    ? filter.values[0]
                    : undefined
              }
              placeholder={entry === 'days' ? m.numberOfDays : undefined}
              maxLength={255}
              pattern={entry === 'text' ? '.*\\S.*' : undefined}
              required
              value={filter.values[index] ?? ''}
              onChange={(event) => set(index, event.target.value)}
            />
          ))
        )}
      </div>
      <button
        type="button"
        className="text-button"
        aria-label={m.removeFilter(config.label)}
        onClick={onRemove}
      >
        ✕
      </button>
    </li>
  );
}
