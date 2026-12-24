import type { NamedId } from '../../../packages/contracts/src';
import { useI18n } from './i18n';

/** Who an issue is assigned to, shown before its number; nothing when nobody is. */
export function Assignee({ person }: { person: NamedId | null | undefined }) {
  const { m } = useI18n();
  return (
    person && (
      <>
        <span className="issue-assignee" title={`${m.assignee}: ${person.name}`}>
          {person.name}
        </span>{' '}
      </>
    )
  );
}
