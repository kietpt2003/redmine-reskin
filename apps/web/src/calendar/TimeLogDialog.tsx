import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { ApiError, TimeLogForm, TimeLogSave } from '../../../../packages/contracts/src';
import { asApiError, calendar } from '../transport';

const hoursText = (hours: number) =>
  new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 }).format(hours);

export function TimeLogDialog({
  id,
  subject,
  initialDate,
  loggedOn,
  onClose,
  onReload,
  onSaved,
  onExpired,
}: {
  id: number;
  subject: string;
  initialDate: string;
  /** Hours already logged that day, or null when the day is outside the loaded month. */
  loggedOn(date: string): number | null;
  onClose(): void;
  onReload(): void;
  onSaved(result: TimeLogSave, date: string, hours: number): void;
  onExpired(error: ApiError): void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const operation = useRef(false);
  const [form, setForm] = useState<TimeLogForm | null>(null);
  const [date, setDate] = useState(initialDate);
  const [typedHours, setTypedHours] = useState<string | null>(null);
  const [activity, setActivity] = useState('');
  const [comments, setComments] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  // The request may have reached Redmine: sending it again could log the hours twice.
  const [uncertain, setUncertain] = useState(false);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    dialog.current?.showModal();
    return () => dialog.current?.close();
  }, []);
  useEffect(() => {
    let active = true;
    setError('');
    calendar
      .timeLogForm(id)
      .then((result) => {
        if (!active) return;
        setForm(result);
        setActivity(
          result.defaultActivity ??
            (result.activities.length === 1 ? result.activities[0].value : ''),
        );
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

  const logged = loggedOn(date);
  const remaining = logged === null ? 0 : Math.round((8 - logged) * 100) / 100;
  const hours = typedHours ?? (remaining > 0 ? String(remaining) : '');
  const locked = saving || uncertain;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!form || operation.current || uncertain) return;
    operation.current = true;
    setSaving(true);
    setError('');
    const amount = Number(hours);
    try {
      const result = await calendar.logTime(id, {
        spentOn: date,
        hours: amount,
        activityId: Number(activity),
        comments: comments.trim(),
      });
      onSaved(result, date, amount);
    } catch (failure: unknown) {
      const problem = asApiError(failure);
      if (problem.code === 'UPSTREAM_UNAVAILABLE' || problem.code === 'UNEXPECTED_RESPONSE') {
        setUncertain(true);
        setError(
          'Không nhận được xác nhận từ Redmine. Time log có thể đã được ghi; hãy tải lại lịch để kiểm tra trước khi log lại.',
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
      className="issue-editor time-log"
      aria-labelledby="time-log-title"
      onCancel={(event) => {
        event.preventDefault();
        if (operation.current) return;
        if (uncertain) onReload();
        else onClose();
      }}
    >
      <form onSubmit={(event) => void submit(event)}>
        <span className="eyebrow">ISSUE #{id}</span>
        <h2 id="time-log-title">Log time</h2>
        {subject && <p className="muted">{subject}</p>}
        {error && (
          <div className="alert" role="alert">
            {error}{' '}
            {!form && (
              <button
                type="button"
                className="text-button"
                onClick={() => setRevision((v) => v + 1)}
              >
                Thử lại
              </button>
            )}
          </div>
        )}
        {!form && !error && <p role="status">Đang tải danh sách hoạt động…</p>}
        {form && (
          <div className="editor-fields">
            <div className="time-log-row">
              <div>
                <label htmlFor="time-log-date">Ngày</label>
                <input
                  id="time-log-date"
                  type="date"
                  required
                  disabled={locked}
                  value={date}
                  onChange={(event) => setDate(event.target.value)}
                />
              </div>
              <div>
                <label htmlFor="time-log-hours">Số giờ</label>
                <input
                  id="time-log-hours"
                  type="number"
                  min="0.01"
                  max="24"
                  step="any"
                  required
                  disabled={locked}
                  value={hours}
                  onChange={(event) => setTypedHours(event.target.value)}
                />
              </div>
            </div>
            {logged !== null && (
              <p className="time-log-hint">Ngày này đã log {hoursText(logged)} / 8h.</p>
            )}
            <div>
              <label htmlFor="time-log-activity">Hoạt động</label>
              <select
                id="time-log-activity"
                required
                disabled={locked}
                value={activity}
                onChange={(event) => setActivity(event.target.value)}
              >
                <option value="">Chọn hoạt động</option>
                {form.activities.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="time-log-comments">Ghi chú</label>
              <textarea
                id="time-log-comments"
                rows={3}
                maxLength={1024}
                disabled={locked}
                value={comments}
                onChange={(event) => setComments(event.target.value)}
              />
            </div>
          </div>
        )}
        <div className="calendar-toolbar editor-actions">
          {uncertain ? (
            <button type="button" className="button calendar-primary" onClick={onReload}>
              Đóng và tải lại lịch
            </button>
          ) : (
            <>
              <button
                type="button"
                className="button secondary"
                disabled={saving}
                onClick={onClose}
              >
                Hủy
              </button>
              <button type="submit" className="button calendar-primary" disabled={!form || saving}>
                {saving ? 'Đang ghi…' : 'Log time'}
              </button>
            </>
          )}
        </div>
      </form>
    </dialog>
  );
}
