import { useEffect, useRef, useState, type FormEvent } from 'react';
import type {
  ApiError,
  IssueEditor as Editor,
  IssueSave,
} from '../../../../packages/contracts/src';
import { asApiError, calendar } from '../transport';

export type EditMode = 'edit' | 'status' | 'progress';
export function IssueEditor({
  id,
  mode,
  onClose,
  onSaved,
  onExpired,
}: {
  id: number;
  mode: EditMode;
  onClose(): void;
  onSaved(result: IssueSave): void;
  onExpired(error: ApiError): void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [values, setValues] = useState<Record<string, string[]>>({});
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [revision, setRevision] = useState(0);
  const operation = useRef(false);
  useEffect(() => {
    dialog.current?.showModal();
    return () => dialog.current?.close();
  }, []);
  useEffect(() => {
    let active = true;
    setError('');
    setEditor(null);
    calendar
      .editor(id)
      .then((result) => {
        if (!active) return;
        setEditor(result);
        setValues(Object.fromEntries(result.fields.map((field) => [field.key, field.values])));
      })
      .catch((failure: unknown) => {
        if (!active) return;
        const problem = asApiError(failure);
        setError(problem.message);
        if (problem.code === 'SESSION_EXPIRED') onExpired(problem);
      });
    return () => {
      active = false;
    };
  }, [id, revision, onExpired]);

  const fields =
    editor?.fields.filter(
      (f) =>
        mode === 'edit' || f.key === (mode === 'status' ? 'issue[status_id]' : 'issue[done_ratio]'),
    ) ?? [];
  const changes = fields
    .filter((f) => JSON.stringify(f.values) !== JSON.stringify(values[f.key]))
    .map((f) => ({ key: f.key, values: values[f.key] ?? [] }));
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!editor || !changes.length || operation.current) return;
    operation.current = true;
    setSaving(true);
    setError('');
    try {
      onSaved(await calendar.update(id, { lockVersion: editor.lockVersion, changes }));
    } catch (failure: unknown) {
      const problem = asApiError(failure);
      setError(problem.message);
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
      aria-labelledby="editor-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!operation.current) onClose();
      }}
    >
      <form onSubmit={(event) => void submit(event)}>
        <div className="calendar-toolbar">
          <div>
            <span className="eyebrow">ISSUE #{id}</span>
            <h2 id="editor-title">
              {mode === 'edit'
                ? 'Chỉnh sửa issue'
                : mode === 'status'
                  ? 'Cập nhật status'
                  : 'Cập nhật progress'}
            </h2>
          </div>
          <button type="button" className="text-button" disabled={saving} onClick={onClose}>
            Đóng
          </button>
        </div>
        {editor && <p className="muted">{editor.issue.subject}</p>}
        {error && (
          <div className="alert" role="alert">
            {error}{' '}
            <button
              type="button"
              className="text-button"
              disabled={saving}
              onClick={() => setRevision((v) => v + 1)}
            >
              Tải lại dữ liệu mới nhất
            </button>
          </div>
        )}
        {!editor && !error && <p role="status">Đang tải quyền và các trường của issue…</p>}
        {editor && !fields.length && (
          <p role="status">Workflow hiện tại không cho phép sửa trường này.</p>
        )}
        <div className="editor-fields">
          {fields.map((field, index) => {
            const props = {
              id: `issue-field-${index}`,
              disabled: saving,
              required: field.required,
            };
            return (
              <div key={field.key}>
                <label htmlFor={props.id}>
                  {field.label}
                  {field.required ? ' *' : ''}
                </label>
                {field.kind === 'select' ? (
                  <select
                    {...props}
                    multiple={field.multiple}
                    value={field.multiple ? values[field.key] : (values[field.key]?.[0] ?? '')}
                    onChange={(event) =>
                      setValues((prev) => ({
                        ...prev,
                        [field.key]: Array.from(event.target.selectedOptions, (o) => o.value),
                      }))
                    }
                  >
                    {field.options.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                ) : field.kind === 'textarea' ? (
                  <textarea
                    {...props}
                    rows={field.key === 'issue[description]' ? 6 : 3}
                    value={values[field.key]?.[0] ?? ''}
                    onChange={(event) =>
                      setValues((prev) => ({ ...prev, [field.key]: [event.target.value] }))
                    }
                  />
                ) : (
                  <input
                    {...props}
                    type={field.kind}
                    step={field.kind === 'number' ? 'any' : undefined}
                    value={values[field.key]?.[0] ?? ''}
                    onChange={(event) =>
                      setValues((prev) => ({ ...prev, [field.key]: [event.target.value] }))
                    }
                  />
                )}
              </div>
            );
          })}
        </div>
        <div className="calendar-toolbar editor-actions">
          <button type="button" className="button secondary" disabled={saving} onClick={onClose}>
            Hủy
          </button>
          <button
            className="button calendar-primary"
            disabled={!editor || !changes.length || saving}
            type="submit"
          >
            {saving ? 'Đang lưu…' : 'Lưu thay đổi'}
          </button>
        </div>
      </form>
    </dialog>
  );
}
