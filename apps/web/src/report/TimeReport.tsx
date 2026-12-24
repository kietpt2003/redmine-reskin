import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import type {
  ApiError,
  FieldOption,
  ReportFilter,
  ReportOptions,
  ReportQuery,
  TimeReport as Report,
} from '../../../../packages/contracts/src';
import { useI18n } from '../i18n';
import { Icon } from '../Icon';
import { asApiError, reports } from '../transport';
import {
  defaultFilters,
  isDate,
  isList,
  isNumber,
  operatorsOf,
  toCondition,
  valueCount,
  valueOf,
  type ActiveFilter,
} from './filters';
import './report.css';

const pick = (options: FieldOption[], value: string) =>
  options.some((option) => option.value === value) ? value : (options[0]?.value ?? '');

export function TimeReport({ onExpired }: { onExpired(error: ApiError): void }) {
  const { m, serverText } = useI18n();
  const [options, setOptions] = useState<ReportOptions | null>(null);
  const [columns, setColumns] = useState('');
  const [criterion, setCriterion] = useState('');
  const [filters, setFilters] = useState<ActiveFilter[]>([]);
  // Choices Redmine sends only on request; null when they could not be loaded.
  const [choices, setChoices] = useState<Record<string, FieldOption[] | null>>({});
  const [report, setReport] = useState<Report | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  // Only the newest report is shown, and nothing after the tab is closed.
  const latest = useRef(0);
  const requested = useRef(new Set<string>());

  const failed = useCallback(
    (failure: unknown) => {
      const problem = asApiError(failure);
      if (problem.code === 'SESSION_EXPIRED') onExpired(problem);
      return problem.message;
    },
    [onExpired],
  );

  const generate = useCallback(
    async (query: ReportQuery) => {
      const id = ++latest.current;
      setLoading(true);
      setError('');
      setReport(null);
      try {
        const result = await reports.generate(query);
        if (latest.current === id) setReport(result);
      } catch (failure: unknown) {
        if (latest.current === id) setError(failed(failure));
      } finally {
        if (latest.current === id) setLoading(false);
      }
    },
    [failed],
  );

  const reset = useCallback(
    (from: ReportOptions) => {
      const next = {
        columns: pick(from.columns, 'month'),
        criterion: pick(from.criteria, 'project'),
      };
      const active = defaultFilters(from.filters);
      setColumns(next.columns);
      setCriterion(next.criterion);
      setFilters(active);
      void generate({ ...next, filters: active.map((filter) => toCondition(filter, [])) });
    },
    [generate],
  );

  useEffect(() => {
    const id = ++latest.current;
    setLoading(true);
    setError('');
    reports
      .options()
      .then((result) => {
        if (latest.current !== id) return;
        setOptions(result);
        reset(result);
      })
      .catch((failure: unknown) => {
        if (latest.current !== id) return;
        setError(failed(failure));
        setLoading(false);
      });
    return () => {
      latest.current++;
    };
  }, [revision, reset, failed]);

  const configOf = (key: string) => options?.filters.find((filter) => filter.key === key);
  const choicesOf = (config: ReportFilter) =>
    config.remote ? (choices[config.key] ?? []) : config.options;

  const loadChoices = useCallback(
    (key: string) => {
      if (requested.current.has(key)) return;
      requested.current.add(key);
      reports
        .filterOptions(key)
        .then((result) => setChoices((prev) => ({ ...prev, [key]: result })))
        .catch((failure: unknown) => {
          requested.current.delete(key);
          setChoices((prev) => ({ ...prev, [key]: null }));
          failed(failure);
        });
    },
    [failed],
  );
  useEffect(() => {
    for (const { key } of filters) {
      const config = options?.filters.find((filter) => filter.key === key);
      // A failed load is only repeated by its own button.
      if (config?.remote && isList(config.kind) && choices[key] === undefined) loadChoices(key);
    }
  }, [filters, options, choices, loadChoices]);

  const change = (key: string, patch: Partial<ActiveFilter>) =>
    setFilters((prev) =>
      prev.map((filter) => (filter.key === key ? { ...filter, ...patch } : filter)),
    );

  function submit(event: FormEvent) {
    event.preventDefault();
    if (loading) return;
    void generate({
      columns,
      criterion,
      filters: filters.map((filter) => {
        const config = configOf(filter.key)!;
        return toCondition(filter, isList(config.kind) ? choicesOf(config) : []);
      }),
    });
  }

  function renderValue(filter: ActiveFilter, config: ReportFilter, index: number) {
    const label = m.filterValue(config.label, index);
    const list = choicesOf(config);
    const set = (value: string) => {
      const values: [string, string] = [...filter.values];
      values[index] = value;
      change(filter.key, { values });
    };
    if (isList(config.kind)) {
      if (config.remote && choices[config.key] === null)
        return (
          <button
            key={index}
            type="button"
            className="text-button"
            onClick={() => {
              setChoices(({ [config.key]: _, ...rest }) => rest);
            }}
          >
            {m.choicesFailed}
          </button>
        );
      if (config.remote && !choices[config.key])
        return (
          <span key={index} className="muted">
            {m.loading}
          </span>
        );
      return (
        <select
          key={index}
          aria-label={label}
          value={valueOf(filter, index, list)}
          onChange={(event) => set(event.target.value)}
        >
          {list.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      );
    }
    return (
      <input
        key={index}
        aria-label={label}
        type={isDate(config.kind) ? 'date' : isNumber(config.kind) ? 'number' : 'text'}
        step={isNumber(config.kind) ? 'any' : undefined}
        min={isDate(config.kind) && index === 1 ? filter.values[0] : undefined}
        maxLength={255}
        required
        value={filter.values[index]}
        onChange={(event) => set(event.target.value)}
      />
    );
  }

  const unused = (options?.filters ?? [])
    .filter(({ key }) => !filters.some((filter) => filter.key === key))
    .sort((a, b) => a.label.localeCompare(b.label));

  return (
    <main className="calendar-page report-page">
      <div className="calendar-title">
        <div>
          <span className="eyebrow">{m.reportEyebrow}</span>
          <h1>{m.reportTitle}</h1>
        </div>
      </div>
      {options && (
        <form className="report-form" onSubmit={submit}>
          <div className="report-options">
            <label>
              {m.reportColumns}
              <select value={columns} onChange={(event) => setColumns(event.target.value)}>
                {options.columns.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {m.reportGroup}
              <select value={criterion} onChange={(event) => setCriterion(event.target.value)}>
                {options.criteria.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <ul className="report-filters" aria-label={m.reportFilters}>
            {filters.map((filter) => {
              const config = configOf(filter.key);
              if (!config) return null;
              return (
                <li key={filter.key} data-filter={filter.key}>
                  <strong title={config.label}>{config.label}</strong>
                  <select
                    aria-label={m.filterOperator(config.label)}
                    value={filter.operator}
                    onChange={(event) => change(filter.key, { operator: event.target.value })}
                  >
                    {operatorsOf(config.kind).map((operator) => (
                      <option key={operator} value={operator}>
                        {m.operators[operator]}
                      </option>
                    ))}
                  </select>
                  <div className="report-values">
                    {Array.from({ length: valueCount(filter.operator) }, (_, index) =>
                      renderValue(filter, config, index),
                    )}
                  </div>
                  <button
                    type="button"
                    className="text-button"
                    aria-label={m.removeFilter(config.label)}
                    onClick={() =>
                      setFilters((prev) => prev.filter(({ key }) => key !== filter.key))
                    }
                  >
                    ✕
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="report-actions">
            <select
              aria-label={m.addFilter}
              value=""
              onChange={(event) => {
                const config = configOf(event.target.value);
                if (config)
                  setFilters((prev) => [
                    ...prev,
                    {
                      key: config.key,
                      operator: operatorsOf(config.kind)[0],
                      values: ['', ''],
                    },
                  ]);
              }}
            >
              <option value="">{m.addFilter}…</option>
              {unused.map(({ key, label }) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="button secondary"
              disabled={loading}
              onClick={() => reset(options)}
            >
              {m.resetReport}
            </button>
            <button type="submit" className="button calendar-primary" disabled={loading}>
              {loading ? <span className="spinner" /> : <Icon name="refresh" />}
              {m.generateReport}
            </button>
          </div>
        </form>
      )}
      {error && (
        <div className="alert" role="alert">
          {serverText(error)}{' '}
          {!options && (
            <button type="button" className="text-button" onClick={() => setRevision((v) => v + 1)}>
              {m.retry}
            </button>
          )}
        </div>
      )}
      <section className="report-result" aria-label={m.reportTable} aria-busy={loading}>
        {loading ? (
          <p className="report-empty" role="status">
            <span className="spinner" /> {m.loadingReport}
          </p>
        ) : report?.rows.length ? (
          <table>
            <thead>
              <tr>
                {report.headers.map((header, index) => (
                  <th key={index} scope="col">
                    {header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {report.rows.map((row, index) => (
                <tr key={index}>
                  <th scope="row">{row.name}</th>
                  {row.hours.map((hours, column) => (
                    <td key={column}>{hours || '–'}</td>
                  ))}
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th scope="row">{m.reportTotal}</th>
                {report.totals.map((hours, column) => (
                  <td key={column}>{hours || '–'}</td>
                ))}
              </tr>
            </tfoot>
          </table>
        ) : (
          report && (
            <p className="report-empty" role="status">
              {m.reportEmpty}
            </p>
          )
        )}
      </section>
    </main>
  );
}
