import { useCallback, useEffect, useRef, useState } from 'react';
import type { FieldOption, ReportCondition, TaskOptions } from '../../../../packages/contracts/src';
import { useI18n } from '../i18n';
import { isList } from '../report/filters';
import { grouped } from './filters';
import { FilterRow } from './FilterRow';
import '../report/report.css';
import './filters.css';

/** Choices Redmine sends only on request; null when they could not be loaded. */
export type Choices = Record<string, FieldOption[] | null>;

/** Loads those choices for the filters in use. `failed` hears of every failure. */
export function useFilterChoices(
  options: TaskOptions | null,
  filters: ReportCondition[] | undefined,
  read: (key: string) => Promise<FieldOption[]>,
  failed: (failure: unknown) => void,
): [Choices, (key: string) => void] {
  const [choices, setChoices] = useState<Choices>({});
  const requested = useRef(new Set<string>());
  useEffect(() => {
    for (const { key } of filters ?? []) {
      const config = options?.filters.find((filter) => filter.key === key);
      // A failed load is only repeated by its own button.
      if (!config?.remote || !isList(config.kind) || choices[key] !== undefined) continue;
      if (requested.current.has(key)) continue;
      requested.current.add(key);
      read(key)
        .then((result) => setChoices((prev) => ({ ...prev, [key]: result })))
        .catch((failure: unknown) => {
          requested.current.delete(key);
          setChoices((prev) => ({ ...prev, [key]: null }));
          failed(failure);
        });
    }
  }, [filters, options, choices, read, failed]);
  const retry = useCallback((key: string) => setChoices(({ [key]: _, ...rest }) => rest), []);
  return [choices, retry];
}

/** Every filter Redmine offers, in its groups, followed by a row for each one in use. */
export function FilterFields({
  options,
  filters,
  choices,
  onToggle,
  onChange,
  onRetry,
}: {
  options: TaskOptions;
  filters: ReportCondition[];
  choices: Choices;
  onToggle(key: string): void;
  onChange(filter: ReportCondition): void;
  onRetry(key: string): void;
}) {
  const { m } = useI18n();
  const active = (key: string) => filters.some((filter) => filter.key === key);
  return (
    <>
      <details className="filter-panel">
        <summary>{m.allFilters(options.filters.length)}</summary>
        {grouped(options.filters).map(([group, items]) => {
          const name = group || m.mainFilters;
          const used = items.filter(({ key }) => active(key)).length;
          return (
            <details key={group}>
              <summary>
                {name} ({items.length}){used > 0 && <small>{m.filtersUsed(used)}</small>}
              </summary>
              <div role="group" aria-label={name}>
                {items.map(({ key, label }) => (
                  <label key={key}>
                    <input type="checkbox" checked={active(key)} onChange={() => onToggle(key)} />
                    {label}
                  </label>
                ))}
              </div>
            </details>
          );
        })}
      </details>
      <ul className="report-filters" aria-label={m.activeFilters}>
        {filters.map((filter) => {
          const config = options.filters.find(({ key }) => key === filter.key);
          return (
            config && (
              <FilterRow
                key={filter.key}
                filter={filter}
                config={config}
                options={options}
                choices={config.remote ? choices[filter.key] : config.options}
                onChange={onChange}
                onRemove={() => onToggle(filter.key)}
                onRetry={() => onRetry(filter.key)}
              />
            )
          );
        })}
      </ul>
    </>
  );
}
