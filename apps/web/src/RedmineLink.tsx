import { useState, type ReactNode } from 'react';
import { useI18n } from './i18n';
import { isDesktop, openIssue, openNewSubtask, openProject } from './transport';

const REDMINE = 'https://redmine.estuary.solutions';

type LinkProps = { className?: string; children: ReactNode };

/** The desktop webview ignores target="_blank", so links are opened natively there. */
function RedmineLink({
  path,
  open,
  className,
  children,
}: LinkProps & { path: string; open(): Promise<void> }) {
  const { m } = useI18n();
  const [failed, setFailed] = useState(false);
  return (
    <>
      <a
        className={className}
        href={`${REDMINE}/${path}`}
        target="_blank"
        rel="noopener noreferrer"
        onClick={(event) => {
          if (!isDesktop) return;
          event.preventDefault();
          setFailed(false);
          open().catch(() => setFailed(true));
        }}
      >
        {children}
      </a>
      {failed && <small role="alert">{m.browserFailed}</small>}
    </>
  );
}

export const IssueLink = ({ id, ...rest }: LinkProps & { id: number }) => (
  <RedmineLink path={`issues/${id}`} open={() => openIssue(id)} {...rest} />
);

export const ProjectLink = ({ id, ...rest }: LinkProps & { id: number }) => (
  <RedmineLink path={`projects/${id}`} open={() => openProject(id)} {...rest} />
);

export const NewSubtaskLink = ({
  projectId,
  parentId,
  ...rest
}: LinkProps & { projectId: number; parentId: number }) => (
  <RedmineLink
    path={`projects/${projectId}/issues/new?issue%5Bparent_issue_id%5D=${parentId}`}
    open={() => openNewSubtask(projectId, parentId)}
    {...rest}
  />
);
