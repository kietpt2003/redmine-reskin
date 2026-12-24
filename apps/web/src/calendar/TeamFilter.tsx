import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import type { ApiError, ReportCondition, TaskOptions } from '../../../../packages/contracts/src';
import { useI18n } from '../i18n';
import { Icon } from '../Icon';
import { asApiError, reports, team } from '../transport';
import { FilterFields, useFilterChoices } from '../tasks/FilterFields';
import { conditionsOf, newCondition } from '../tasks/filters';

/** Chooses whose time logs the calendar shows, with every time log filter Redmine offers. */
export function TeamFilter({
  applied,
  disabled,
  onApply,
  onExpired,
}: {
  /** Null while the calendar still shows only the signed-in user. */
  applied: ReportCondition[] | null;
  disabled: boolean;
  onApply(filters: ReportCondition[]): void;
  onExpired(error: ApiError): void;
}) {
  const { m, serverText } = useI18n();
  const [options, setOptions] = useState<TaskOptions | null>(null);
  const [filters, setFilters] = useState<ReportCondition[]>([]);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const mounted = useRef(true);
  const failed = useCallback(
    (failure: unknown) => {
      const problem = asApiError(failure);
      if (problem.code === 'SESSION_EXPIRED' && mounted.current) onExpired(problem);
      return problem.message;
    },
    [onExpired],
  );
  const [choices, retry] = useFilterChoices(options, filters, reports.filterOptions, failed);

  useEffect(() => {
    mounted.current = true;
    let active = true;
    setError('');
    team
      .options()
      .then((result) => {
        if (!active) return;
        // The calendar's own month already filters the dates.
        const available = result.filters.filter(({ key }) => key !== 'spent_on');
        setOptions({ ...result, filters: available });
        setFilters(
          available.some(({ key }) => key === 'user_id')
            ? [{ key: 'user_id', operator: '=', values: ['me'] }]
            : [],
        );
      })
      .catch((failure: unknown) => {
        if (active) setError(failed(failure));
      });
    return () => {
      active = false;
      mounted.current = false;
    };
  }, [revision, failed]);

  if (error)
    return (
      <div className="alert" role="alert">
        {serverText(error)}{' '}
        <button type="button" className="text-button" onClick={() => setRevision((v) => v + 1)}>
          {m.retry}
        </button>
      </div>
    );
  if (!options)
    return (
      <p className="calendar-notice" role="status">
        <span className="spinner" /> {m.loadingFilters}
      </p>
    );

  const conditions = conditionsOf(options, filters);
  function toggle(key: string) {
    if (!options) return;
    setFilters((prev) =>
      prev.some((filter) => filter.key === key)
        ? prev.filter((filter) => filter.key !== key)
        : [...prev, newCondition(options, key, m.operators)],
    );
  }
  function everyone() {
    const others = filters.filter((filter) => filter.key !== 'user_id');
    setFilters(others);
    onApply(conditionsOf(options!, others));
  }
  return (
    <form
      className="report-form filter-form team-filter"
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        if (!disabled) onApply(conditions);
      }}
    >
      <p className="muted">{m.teamHint}</p>
      <FilterFields
        options={options}
        filters={filters}
        choices={choices}
        onToggle={toggle}
        onChange={(next) =>
          setFilters((prev) => prev.map((filter) => (filter.key === next.key ? next : filter)))
        }
        onRetry={retry}
      />
      <div className="report-actions">
        {JSON.stringify(applied) !== JSON.stringify(conditions) && (
          <span className="filters-changed" role="status">
            {m.filtersChanged}
          </span>
        )}
        <button
          type="submit"
          className="button secondary"
          // Unfinished filters stop this button too, instead of being dropped silently.
          disabled={disabled}
          onClick={(event) => {
            if (
              !event.currentTarget.form?.querySelector(
                '[data-filter]:not([data-filter="user_id"]) :invalid',
              )
            ) {
              event.preventDefault();
              everyone();
            }
          }}
        >
          {m.everyone}
        </button>
        <button type="submit" className="button calendar-primary" disabled={disabled}>
          <Icon name="check" />
          {m.applyFilters}
        </button>
      </div>
    </form>
  );
}
