import type { FormEvent, ReactNode } from 'react';
import type {
  FieldOption,
  ReportCondition,
  TaskOptions,
  TaskQuery,
} from '../../../../packages/contracts/src';
import { useI18n } from '../i18n';
import { Icon } from '../Icon';
import { FilterFields, useFilterChoices } from './FilterFields';
import { conditionsOf, newCondition, RELATIONS, type Relation } from './filters';
import './tasks.css';

/** Which issues to read: those tied to the user, and every filter Redmine offers. */
export function TaskFilters({
  options,
  query,
  applied,
  busy,
  loading,
  readChoices,
  failed,
  onQuery,
  onApply,
  onReset,
  children,
}: {
  options: TaskOptions;
  /** What the form shows; `applied` is what the issues were loaded with. */
  query: TaskQuery;
  applied: TaskQuery | null;
  busy: boolean;
  /** Shows the spinner in the button. */
  loading: boolean;
  readChoices(key: string): Promise<FieldOption[]>;
  failed(failure: unknown): unknown;
  onQuery(query: TaskQuery): void;
  onApply(query: TaskQuery): void;
  onReset(): void;
  children?: ReactNode;
}) {
  const { m } = useI18n();
  const [choices, retry] = useFilterChoices(options, query.filters, readChoices, failed);
  const conditions = conditionsOf(options, query.filters);
  const changed =
    !!applied &&
    JSON.stringify([query.related, conditions]) !==
      JSON.stringify([applied.related, applied.filters]);

  /** Takes effect at once, without the filters that are still being filled in. */
  function toggleRelation(key: Relation) {
    if (!applied) return;
    const on = !query.related.includes(key);
    const related = RELATIONS.filter((item) => (item === key ? on : query.related.includes(item)));
    // Redmine takes each filter once.
    const without = (filters: ReportCondition[]) =>
      filters.filter((filter) => !related.some((item) => item === filter.key));
    onQuery({ ...query, related, filters: without(query.filters) });
    onApply({ ...applied, related, filters: without(applied.filters) });
  }

  function toggleFilter(key: string) {
    if (query.filters.some((filter) => filter.key === key))
      return onQuery({ ...query, filters: query.filters.filter((filter) => filter.key !== key) });
    onQuery({
      ...query,
      related: query.related.filter((item) => item !== key),
      filters: [...query.filters, newCondition(options, key, m.operators)],
    });
  }

  return (
    <form
      className="report-form filter-form"
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        if (!busy) onApply({ ...query, filters: conditions });
      }}
    >
      <fieldset className="tasklist-relations">
        <legend>{m.relatedToMe}</legend>
        {RELATIONS.map((key) => (
          <label key={key}>
            <input
              type="checkbox"
              checked={query.related.includes(key)}
              onChange={() => toggleRelation(key)}
            />
            {m.relations[key]}
          </label>
        ))}
        <small>{query.related.length ? m.relatedHint : m.allTasksHint}</small>
      </fieldset>
      <FilterFields
        options={options}
        filters={query.filters}
        choices={choices}
        onToggle={toggleFilter}
        onChange={(next) =>
          onQuery({
            ...query,
            filters: query.filters.map((item) => (item.key === next.key ? next : item)),
          })
        }
        onRetry={retry}
      />
      <div className="report-actions">
        {children}
        {changed && (
          <span className="filters-changed" role="status">
            {m.filtersChanged}
          </span>
        )}
        <button type="button" className="button secondary" disabled={busy} onClick={onReset}>
          {m.resetReport}
        </button>
        <button type="submit" className="button calendar-primary" disabled={busy}>
          {loading ? <span className="spinner" /> : <Icon name="check" />}
          {m.applyFilters}
        </button>
      </div>
    </form>
  );
}
