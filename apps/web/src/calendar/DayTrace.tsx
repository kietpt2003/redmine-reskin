import type { ReactNode } from 'react';
import type { Issue, TimeEntry } from '../../../../packages/contracts/src';
import { Assignee } from '../Assignee';
import { useI18n } from '../i18n';
import { Water } from './Water';

/**
 * A day as a trace: one span per time log, as long as its hours, each starting where the one
 * before it ends. Redmine keeps no clock times, so only lengths and order carry meaning.
 */
export function DayTrace({
  entries,
  shown,
  scale,
  issues,
  opened,
  onToggle,
  card,
}: {
  /** Every log of the day, so a filter hides spans without moving the others. */
  entries: TimeEntry[];
  shown: TimeEntry[];
  /** Hours across the full width, equal for all days so that lengths compare. */
  scale: number;
  issues: Record<number, Issue>;
  opened: number | null;
  onToggle(id: number): void;
  card(entry: TimeEntry): ReactNode;
}) {
  const { m } = useI18n();
  const percent = (hours: number) => `${(hours * 100) / scale}%`;
  const step = scale > 16 ? 4 : 2;
  let end = 0;
  const spans = entries.map((entry, index) => {
    const start = end;
    end += entry.hours;
    return { entry, start, end, previous: entries[index - 1] };
  });
  return (
    <div className="trace">
      <div className="trace-axis" aria-hidden="true">
        {Array.from({ length: Math.floor((scale - 1) / step) + 1 }, (_, i) => (
          <span key={i} style={{ left: percent(i * step) }}>
            {i * step}h
          </span>
        ))}
      </div>
      <ol style={{ backgroundSize: `${percent(step)} 100%` }}>
        {spans
          .filter(({ entry }) => shown.includes(entry))
          .map(({ entry, start, end, previous }) => {
            const issue = entry.issue ? issues[entry.issue.id] : undefined;
            const name = entry.issue
              ? `#${entry.issue.id} · ${issue?.subject ?? 'Issue'}`
              : m.projectTimeLog;
            const progress = issue ? ` · ${issue.done_ratio}%` : '';
            // The label goes where there is most room: in the bar, after it or before it.
            const room = { inside: end - start, after: scale - end, before: start };
            const side =
              room.inside >= Math.max(room.after, room.before)
                ? 'inside'
                : room.after >= room.before
                  ? 'after'
                  : 'before';
            return (
              <li key={entry.id}>
                <button
                  type="button"
                  className="trace-span"
                  data-span={entry.id}
                  aria-expanded={opened === entry.id}
                  title={`${issue?.assigned_to ? `${issue.assigned_to.name} · ` : ''}${name} · ${m.number(entry.hours)}h${progress}`}
                  onClick={() => onToggle(entry.id)}
                >
                  <span
                    className={`trace-bar ${previous && shown.includes(previous) ? 'linked' : ''}`}
                    style={{ left: percent(start), width: percent(end - start) }}
                  >
                    {issue && <Water level={issue.done_ratio} />}
                  </span>
                  <span
                    className={`trace-label ${side}`}
                    style={{
                      left: side === 'before' ? 0 : percent(side === 'after' ? end : start),
                      right:
                        side === 'after' ? 0 : percent(scale - (side === 'before' ? start : end)),
                    }}
                  >
                    <span>
                      <Assignee person={issue?.assigned_to} />
                      {name}
                    </span>
                    <small>
                      {m.number(entry.hours)}h{progress}
                    </small>
                  </span>
                </button>
                {opened === entry.id && card(entry)}
              </li>
            );
          })}
      </ol>
    </div>
  );
}
