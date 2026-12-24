import { useCallback, useEffect, useRef, useState } from 'react';
import type { TimeEntry } from '../../../../packages/contracts/src';
import { asApiError, team } from '../transport';

/** Redmine takes at most this many values in one filter. */
const MAX_VALUES = 200;

/** Everyone's time logs in some months, read one month at a time and kept while the tab is open. */
export function useTimeLogs(
  /** Null while they are not needed. */
  months: string[] | null,
  projects: number[],
  failed: (failure: unknown) => string,
) {
  const cache = useRef(new Map<string, TimeEntry[]>());
  const [logs, setLogs] = useState<TimeEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const wanted = months?.join() ?? '';
  const scope = projects.length > MAX_VALUES ? '' : projects.join();

  useEffect(() => {
    let active = true;
    setError('');
    setLogs([]);
    setLoading(false);
    if (!wanted) return;
    const filters = scope ? [{ key: 'project_id', operator: '=', values: scope.split(',') }] : [];
    async function read() {
      const all: TimeEntry[] = [];
      setLoading(true);
      try {
        for (const month of wanted.split(',')) {
          const key = `${month}|${scope}`;
          let entries = cache.current.get(key);
          if (!entries) {
            const found = new Map<number, TimeEntry>();
            for (let offset: number | null = 0; offset !== null;) {
              const part: Awaited<ReturnType<typeof team.entries>> = await team.entries({
                month,
                filters,
                offset,
              });
              if (!active) return;
              for (const entry of part.entries) found.set(entry.id, entry);
              offset = part.next;
            }
            entries = [...found.values()];
            cache.current.set(key, entries);
          }
          all.push(...entries);
          setLogs([...all]);
        }
      } catch (failure: unknown) {
        if (active) setError(failed(asApiError(failure)));
      } finally {
        if (active) setLoading(false);
      }
    }
    void read();
    return () => {
      active = false;
    };
  }, [wanted, scope, revision, failed]);

  const reload = useCallback(() => {
    cache.current.clear();
    setRevision((value) => value + 1);
  }, []);
  return { logs, loading, error, reload };
}
