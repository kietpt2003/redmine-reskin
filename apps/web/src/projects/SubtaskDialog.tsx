import { useEffect, useRef, useState, type FormEvent } from 'react';
import type {
  ApiError,
  ExplorerTask,
  IssueField,
  SubtaskForm,
  SubtaskSave,
} from '../../../../packages/contracts/src';
import { IssueFields } from '../calendar/IssueFields';
import { useI18n } from '../i18n';
import { NewSubtaskLink } from '../RedmineLink';
import { asApiError, subtasks } from '../transport';

/** Redmine opens the form on the project's first tracker, which is rarely the subtask one. */
async function loadForm(parentId: number, tracker: number | null): Promise<SubtaskForm> {
  const form = await subtasks.form(parentId, tracker);
  if (tracker !== null) return form;
  const preferred = form.trackers.find((option) => /^sub[\s-]*task$/i.test(option.label));
  return preferred && Number(preferred.value) !== form.trackerId
    ? subtasks.form(parentId, Number(preferred.value))
    : form;
}

export function SubtaskDialog({
  parent,
  onClose,
  onReload,
  onSaved,
  onExpired,
}: {
  parent: Pick<ExplorerTask, 'id' | 'subject' | 'project'>;
  onClose(): void;
  onReload(): void;
  onSaved(result: SubtaskSave): void;
  onExpired(error: ApiError): void;
}) {
  const { m, serverText } = useI18n();
  const dialog = useRef<HTMLDialogElement>(null);
  const operation = useRef(false);
  const [form, setForm] = useState<SubtaskForm | null>(null);
  const [tracker, setTracker] = useState<number | null>(null);
  // Only what the user changed, so it survives a switch to another tracker.
  const [typed, setTyped] = useState<Record<string, string[]>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  // The request may have reached Redmine: sending it again could create a second issue.
  const [uncertain, setUncertain] = useState(false);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    dialog.current?.showModal();
    return () => dialog.current?.close();
  }, []);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    loadForm(parent.id, tracker)
      .then((result) => {
        if (active) setForm(result);
      })
      .catch((failure: unknown) => {
        if (!active) return;
        const problem = asApiError(failure);
        setForm(null);
        setError(problem.message);
        if (problem.code === 'SESSION_EXPIRED') onExpired(problem);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [parent.id, tracker, revision, onExpired]);

  const valueOf = (field: IssueField) => {
    const value = typed[field.key];
    // Another tracker can offer fewer options for the same field.
    const allowed =
      value &&
      (field.kind !== 'select' ||
        value.every((item) => field.options.some((option) => option.value === item)));
    return allowed ? value : field.values;
  };
  const locked = loading || saving || uncertain;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!form?.parentAllowed || locked || operation.current) return;
    operation.current = true;
    setSaving(true);
    setError('');
    try {
      onSaved(
        await subtasks.create(parent.id, {
          trackerId: form.trackerId,
          changes: form.fields
            .map((field) => ({ field, values: valueOf(field) }))
            .filter(({ field, values }) => JSON.stringify(values) !== JSON.stringify(field.values))
            .map(({ field, values }) => ({ key: field.key, values })),
        }),
      );
    } catch (failure: unknown) {
      const problem = asApiError(failure);
      if (problem.code === 'UPSTREAM_UNAVAILABLE' || problem.code === 'UNEXPECTED_RESPONSE') {
        setUncertain(true);
        setError(
          'Không nhận được xác nhận từ Redmine. Subtask có thể đã được tạo; hãy đồng bộ để kiểm tra trước khi tạo lại.',
        );
      } else {
        setError(problem.message);
      }
      if (problem.code === 'SESSION_EXPIRED') onExpired(problem);
    } finally {
      operation.current = false;
      setSaving(false);
    }
  }

  return (
    <dialog
      ref={dialog}
      className="issue-editor"
      aria-labelledby="subtask-title"
      onCancel={(event) => {
        event.preventDefault();
        if (operation.current) return;
        if (uncertain) onReload();
        else onClose();
      }}
    >
      <form onSubmit={(event) => void submit(event)}>
        <div className="calendar-toolbar">
          <div>
            <span className="eyebrow">ISSUE #{parent.id}</span>
            <h2 id="subtask-title">{m.newSubtask}</h2>
          </div>
          <NewSubtaskLink
            projectId={parent.project.id}
            parentId={parent.id}
            className="text-button"
          >
            {m.openInRedmine} ↗
          </NewSubtaskLink>
        </div>
        <p className="muted">{parent.subject}</p>
        {error && (
          <div className="alert" role="alert">
            {serverText(error)}{' '}
            {!form && (
              <button
                type="button"
                className="text-button"
                onClick={() => setRevision((v) => v + 1)}
              >
                {m.retry}
              </button>
            )}
          </div>
        )}
        {loading && <p role="status">{m.loadingSubtask}</p>}
        {form && (
          <>
            <div className="editor-fields">
              <div>
                <label htmlFor="subtask-tracker">Tracker *</label>
                <select
                  id="subtask-tracker"
                  required
                  disabled={locked}
                  value={tracker ?? form.trackerId}
                  onChange={(event) => setTracker(Number(event.target.value))}
                >
                  {form.trackers.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            {form.parentAllowed ? (
              <IssueFields
                fields={form.fields}
                valueOf={valueOf}
                disabled={locked}
                onChange={(key, values) => setTyped((prev) => ({ ...prev, [key]: values }))}
              />
            ) : (
              !loading && (
                <p className="alert" role="alert">
                  {m.parentNotAllowed}
                </p>
              )
            )}
          </>
        )}
        <div className="calendar-toolbar editor-actions">
          {uncertain ? (
            <button type="button" className="button calendar-primary" onClick={onReload}>
              {m.closeAndSync}
            </button>
          ) : (
            <>
              <button
                type="button"
                className="button secondary"
                disabled={saving}
                onClick={onClose}
              >
                {m.cancel}
              </button>
              <button
                type="submit"
                className="button calendar-primary"
                disabled={!form?.parentAllowed || locked}
              >
                {saving ? m.creating : m.createSubtask}
              </button>
            </>
          )}
        </div>
      </form>
    </dialog>
  );
}
